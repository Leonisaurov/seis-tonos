/**
 * Traduce los programas de `client/*.lua` a JavaScript y deja en `public/lua/`
 * **un solo archivo** con lo que necesita la página para ejecutarlos: el JS
 * generado, el mundo de valores (`LuaHost` y la librería estándar) y el arranque,
 * enlazados por `scripts/bundle.mjs`.
 *
 * Antes el paquete era un árbol de módulos ESM (`page.js` + `rt/*.js` +
 * `app/*.js`) y el navegador resolvía los `import` a pedazos: 18 peticiones para
 * arrancar. Ahora es un script clásico con una IIFE por módulo en orden de
 * dependencias, servido en una petición. Los cuerpos se recortan y los bindings
 * privados se compactan sin tocar propiedades, exports ni cabeceras de módulo.
 *
 * Lo que NO va al navegador a propósito: `parser.ts` (el analizador) y
 * `interp.ts` (el walk-AST). El programa ya viene traducido; si algún día
 * aparecen esos nombres entre los módulos enlazados, el script falla.
 *
 * Uso: node scripts/build-client.mjs
 * Escribe además `lua/runtime.lua`, que es cómo la página se entera de que
 * existe el paquete, cómo se llama (con su hash para el caché) y cuánto pesa.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { stripTypeScriptTypes } from "node:module";
import { transpile, EmitError } from "../src/emit.ts";
import { bundle, BundleError, header } from "./bundle.mjs";

const root = path.resolve(import.meta.dirname, "..");
const clientDir = path.join(root, "client");
const outDir = path.join(root, "public", "lua");
const ENTRY = "page.js";

const ENTRIES = ["boot.ts", "domLib.ts", "luaHost.ts"];
const FORBIDDEN = ["parser", "interp", "worker", "emit"];  // "worker" ya no existe: si vuelve, tampoco viaja

const die = (message) => {
  console.error(`✗ ${message}`);
  process.exit(1);
};
const kiB = (n) => `${(n / 1024).toFixed(1)} KiB`;

/** `./x.ts` → `./x.js` en el texto ya despojado de tipos. */
function rewrite(code) {
  return code.replace(/(\bfrom\s+")(\.\/[A-Za-z0-9_-]+)\.ts(")/g, "$1$2.js$3");
}

function strip(file) {
  const source = fs.readFileSync(path.join(root, "src", file), "utf8");
  return stripTypeScriptTypes(source, { mode: "strip" });
}

// ------------------------------------------------- cierre del mundo de valores

const modules = new Map();
const queue = [...ENTRIES];
const seen = new Set();

while (queue.length) {
  const file = queue.shift();
  if (seen.has(file)) continue;
  seen.add(file);
  const stem = file.replace(/\.ts$/, "");
  if (FORBIDDEN.includes(stem)) die(`el navegador no debería recibir ${file} (analizador o walk-AST)`);
  const code = strip(file);
  modules.set(`rt/${stem}.js`, rewrite(code));
  for (const m of code.matchAll(/from\s+"\.\/([A-Za-z0-9_.-]+)\.ts"/g)) {
    if (fs.existsSync(path.join(root, "src", `${m[1]}.ts`))) queue.push(`${m[1]}.ts`);
  }
}
for (const id of modules.keys()) {
  const stem = id.split("/").pop().replace(/\.js$/, "");
  if (FORBIDDEN.includes(stem)) die(`el navegador no debería recibir ${id} (analizador o walk-AST)`);
}

// -------------------------------------------------------- los programas Lua

const programs = [];
if (fs.existsSync(clientDir)) {
  for (const name of fs.readdirSync(clientDir).filter((f) => f.endsWith(".lua")).sort()) {
    const source = fs.readFileSync(path.join(clientDir, name), "utf8");
    let js;
    try {
      js = transpile(source, { chunkName: name, debugFrames: false });
    } catch (err) {
      if (err instanceof EmitError) {
        die(`${name}: ${err.message}${err.line ? ` (línea ${err.line})` : ""}`);
      }
      throw err;
    }
    const stem = name.replace(/\.lua$/, "");
    modules.set(`app/${stem}.js`, js);
    programs.push(stem);
  }
}

if (!programs.length) die("no hay nada en client/*.lua que traducir");

// -------------------------------------------------------------- el arranque

// El módulo de entrada, tal y como lo enlaza el empaquetador: importa `boot` y
// el `main` de cada programa traducido, y arranca. Si un programa no exporta
// `main`, el enlazado se niega a escribir el bundle.
modules.set(
  ENTRY,
  [
    "/* Generado por scripts/build-client.mjs — no editar a mano. */",
    'import { boot } from "./rt/boot.js";',
    ...programs.map((p, i) => `import { main as p${i} } from "./app/${p}.js";`),
    "boot([",
    ...programs.map((p, i) => `  { name: ${JSON.stringify(p)}, main: p${i} },`),
    "]);",
    "",
  ].join("\n"),
);

// ---------------------------------------------------------------- el bundle

/**
 * Comprobación del propio enlazado: que se niegue. Cinco árboles rotos y uno
 * bueno. Si el enlazado dejara pasar alguno de los rotos, escribiría un bundle
 * roto en silencio y la página perdería sus programas sin decir nada en el
 * documento (en el navegador eso es un error de consola que nadie ve).
 * Sólo cuesta unos milisegundos y es lo que sostiene el "no approxima nada".
 */
function comprobarQueSeNiega() {
  const casos = [
    {
      que: "un import que no resuelve",
      modules: { "a.js": 'import { x } from "./no-esta.js";', "page.js": 'import { a } from "./a.js";' },
      espera: /no hay ese módulo/,
    },
    {
      que: "un nombre que el otro módulo no exporta",
      modules: { "a.js": "export function f() {}", "page.js": 'import { g } from "./a.js";' },
      espera: /no lo exporta/,
    },
    {
      que: "una exportación que no encuentra",
      modules: { "a.js": "const z = 1;\nexport { f };", "page.js": 'import { z } from "./a.js";' },
      espera: /exporta .* y no lo encuentra/,
    },
    {
      que: "una forma que no se traduce (import * as)",
      modules: { "a.js": "export function f() {}", "page.js": 'import * as ns from "./a.js";' },
      espera: /listas nombradas/,
    },
    {
      que: "un círculo entre módulos",
      modules: {
        "a.js": 'import { b } from "./b.js";\nexport const a = b;',
        "b.js": 'import { a } from "./a.js";\nexport const b = a;',
        "page.js": 'import { a } from "./a.js";',
      },
      espera: /circulares/,
    },
  ];
  for (const c of casos) {
    let error = null;
    try {
      bundle({ modules: c.modules, entry: "page.js" });
    } catch (err) {
      if (!(err instanceof BundleError)) die(`el enlazado falló con otra cosa ante ${c.que}: ${err.message}`);
      error = err.message;
    }
    if (!error) die(`el enlazado aceptó enlazar ${c.que}: debería negarse`);
    if (!c.espera.test(error)) die(`el mensaje ante ${c.que} no dice qué pasa: «${error}»`);
    if (!/\.js/.test(error)) die(`el mensaje ante ${c.que} no nombra el módulo culpable: «${error}»`);
  }
  // Y el control positivo: un árbol sano sí se enlaza (reexport incluido).
  const sano = bundle({
    modules: {
      "base.js": "export const uno = 1;\nexport function dos(v) { return v + uno; }",
      "medio.js": 'import { dos } from "./base.js";\nexport { dos } from "./base.js";\nexport function tres() { return dos(1); }',
      "page.js": 'import { tres } from "./medio.js";\nif (tres() !== 2) throw new Error("mal");',
    },
    entry: "page.js",
  });
  if (!sano.code.includes("const mod_medio = ")) die("el enlazado no produjo el módulo esperado");
  return casos.length;
}

const negaciones = comprobarQueSeNiega();

/** Cabecera del archivo: de dónde sale esto y por qué es un solo archivo. */
function banner(modulos) {
  return [
    "/* ===========================================================================",
    "   Seis tonos del cantonés — el paquete JavaScript de la página, en UN archivo.",
    "",
    "   Generado por scripts/build-client.mjs: traduce client/*.lua a JavaScript",
    "   (src/emit.ts) y enlaza aquí los módulos del mundo de valores y del puente de",
    "   DOM (src/*.ts) junto con los programas traducidos. No editar a mano.",
    "",
    `   ${modulos} módulos enlazados, cada uno en su IIFE y en orden de dependencias:`,
    "   un módulo destruye las exportaciones de los que tiene encima y devuelve las",
    "   suyas, así que no queda ni un `import` y hace falta una sola petición. Por",
    "   eso este archivo es un script clásico (<script defer>) y no un módulo; y por",
    "   eso basta el ?v= de la etiqueta para cachear el paquete entero: no se puede",
    "   mezclar un arranque nuevo con un luaHost viejo. Cada bloque va precedido de",
    "   su nombre de archivo y se recorta el cuerpo, no el armazón: por eso el",
    "   recortado sigue diciendo de dónde sale cada parte (SEIS_TONOS_MINIFY=0 lo",
    "   devuelve con la sangría del TypeScript original, para leerlo).",
    "   =========================================================================== */",
  ].join("\n");
}

let enlazado;
let sinRecortar = 0;
let renombrarLocales;
try {
  // El recorte se pasa al enlazado como `recorta` para que lo aplique **cuerpo a
  // cuerpo y después de analizar cada módulo**: las cabeceras (`/* -----
  // rt/lexer.js ----- */`) son lo que `check-lua.mjs` cuenta para probar que hay un
  // bloque por módulo anunciado, y el minificador borra comentarios — recortando
  // el bundle ya enlazado la comprobación se quedaba a ciegas. Y recortar los
  // cuerpos *antes* de enlazar tampoco vale: `bundle.mjs` lee los `import` con su
  // forma original y con el texto pegado dice «no entiende el final de
  // import {LuaHost}from...». Los dos fallos salieron al hacer esto minificado por
  // defecto, y ambos fallan ruidosamente: así debe ser.
  const minificador = await import("./minify.mjs");
  const { minificar } = minificador;
  renombrarLocales = minificador.renombrarLocales;
  const recorta = process.env.SEIS_TONOS_MINIFY === "0" ? null : minificar;
  enlazado = bundle({ modules, entry: ENTRY, banner: banner(modules.size), recorta });
  // Para decir cuánto ahorró el recorte se enlaza una segunda vez sin él. Cuesta un
  // segundo y evita el número inventado: lo que se informa es lo que pesaría el
  // mismo bundle legible.
  if (recorta) {
    try {
      sinRecortar = Buffer.byteLength(bundle({ modules, entry: ENTRY, banner: banner(modules.size) }).code);
    } catch {
      sinRecortar = 0;
    }
  }
} catch (err) {
  if (err instanceof BundleError) die(`el enlazado se niega: ${err.message}`);
  throw err;
}
let { code } = enlazado;
if (process.env.SEIS_TONOS_MINIFY !== "0") code = renombrarLocales(code);
const { order } = enlazado;
if (enlazado.sobrantes.length) {
  die(`el enlazado deja módulos fuera del bundle: ${enlazado.sobrantes.join(", ")} (ninguno los importa)`);
}

// Comprobar ANTES de escribir: el bundle tiene que ser JavaScript clásico. Si
// quedara cualquier resto de ESM, el navegador lo tirarían abajo y la página
// perdería los programas sin decir nada en el documento.
try {
  new vm.Script(code, { filename: path.join(outDir, "page.js") });
} catch (err) {
  die(`el bundle no compila como script clásico: ${err.message}`);
}
for (const id of order) {
  if (!code.includes(header(id))) die(`el bundle no lleva la cabecera de ${id}`);
}
if (/^[ \t]*(?:import|export)\s/m.test(code)) {
  die("el bundle todavía tiene sentencias import/export en alguna línea");
}

// Prueba de humo: ejecutarlo en un mundo sin DOM. Lo que se comprueba es el
// engranado del enlazado (orden, nombres, que `boot` reciba los `main`), no el
// comportamiento: eso lo hacen scripts/test-dom.mjs y scripts/check-client.mjs.
{
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    performance: { now: () => 0 },
  };
  sandbox.globalThis = sandbox;
  let escaparate = null;
  try {
    vm.createContext(sandbox);
    new vm.Script(code, { filename: "bundle" }).runInContext(sandbox, { timeout: 10_000 });
  } catch (err) {
    escaparate = err;
  }
  if (escaparate) die(`el bundle falla al evaluarse: ${escaparate.stack?.split("\n").slice(0, 3).join(" ")}`);
  const info = sandbox.__lua;
  if (!info) die("el bundle no llega a ejecutar boot(): window.__lua no aparece");
  if (info.programs.join(",") !== programs.join(",")) {
    die(`boot recibió otros programas: ${info.programs.join(", ")} (se esperaban ${programs.join(", ")})`);
  }
  const pintaDeEnlace = /is not defined|before initialization|Cannot access|SyntaxError|ReferenceError|is not a function/;
  const malo = info.errors.find((e) => pintaDeEnlace.test(e.message));
  if (malo) die(`el bundle falla al enlazar: ${malo.name}: ${malo.message}`);
}

/**
 * Lo que pesa el bundle comprimido. Se mide con `gzip -9 -n` si el sistema lo
 * tiene (es lo que verá la red en un alojamiento normal); si no, con node:zlib,
 * que da unos centenares de bytes más. El número va en `lua/runtime.lua` y en el
 * pie de la página, así que se dice cómo se obtuvo.
 */
function pesoGzip(buf) {
  const g = spawnSync("gzip", ["-9", "-n", "-c"], { input: buf, maxBuffer: 1 << 24 });
  if (g.status === 0 && g.stdout && g.stdout.length) return { bytes: g.stdout.length, quien: "gzip -9" };
  return { bytes: gzipSync(buf, { level: 9 }).length, quien: "node:zlib nivel 9" };
}

// --------------------------------------------------------------- escribirlo

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const destino = path.join(outDir, "page.js");
/**
 * El paquete sale **recortado** por defecto: `scripts/minify.mjs` usa su lexer y
 * el binder de TypeScript, no reemplazos de texto. Conserva propiedades y
 * cabeceras, y queda bajo el tope de 212 KB (`TOPE_BYTES` en `scripts/check-lua.mjs`).
 *
 * `SEIS_TONOS_MINIFY=0` lo devuelve legible, que es lo que quieres cuando tienes
 * que leer lo que se mandó al navegador. En los dos casos es UN archivo: se
 * recortan los cuerpos antes de enlazar y se renombran sólo bindings privados
 * después, conservando las cabeceras que comprueba `check-lua`.
 */
fs.writeFileSync(destino, code);
const bytes = Buffer.byteLength(code);
const { bytes: gzip, quien: gzipPor } = pesoGzip(Buffer.from(code));
const cuerpo = (prefijo) => order
  .filter((id) => id.startsWith(prefijo))
  .reduce((t, id) => t + Buffer.byteLength(enlazado.modules.get(id).body), 0);
const rtBytes = cuerpo("rt/");
const appBytes = cuerpo("app/");

// El hash manda en el caché: cambia solo si cambia lo servido, y como se sirve
// una cosa, se cachea una cosa.
const digest = crypto.createHash("sha256").update(code).digest("hex").slice(0, 10);

const requestsAntes = modules.size;
const peticiones = 1;

// --------------------------------------------------------- runtime.lua

const runtime = `--[[
  Generado por scripts/build-client.mjs — no editar a mano.
  Lo que hay que saber del paquete JavaScript de la página: qué archivo es, cómo
  se llama (con su hash para el caché) y qué programas de client/*.lua lleva.
  El paquete es UN archivo: los módulos de \`modules\` están enlazados dentro, uno
  detrás de otro y en orden de dependencias, así que la página hace una sola
  petición de JavaScript. Si este archivo no existe, la página se queda como
  estaba: HTML y CSS, sin una línea de JavaScript.
]]
return {
  entry = "lua/page.js",  -- el único archivo JavaScript que se sirve
  hash = "${digest}",  -- cambia solo si cambia el bundle: va en el ?v= de la etiqueta
  bytes = ${bytes},  -- crudo
  gzip = ${gzip},  -- comprimido con ${gzipPor}
  requests = ${peticiones},  -- peticiones del paquete; partido en módulos eran ${requestsAntes}
  programs = {
${programs.map((p) => `    "${p}",`).join("\n")}
  },
  modules = {
${order.map((id) => `    "${id}",`).join("\n")}
  },
}
`;
fs.writeFileSync(path.join(root, "lua", "runtime.lua"), runtime);

// ------------------------------------------------------------- el informe

console.log(`  ${programs.length} programas de Lua traducidos (client/*.lua → app/)`);
console.log(`  enlazado a prueba de árboles rotos: ${negaciones} casos rechazados con nombre de módulo`);
console.log(`  ${order.length} módulos enlazados en un archivo: ${kiB(rtBytes)} de motor + ${kiB(appBytes)} de Lua traducido`);
console.log(
  `  public/lua/page.js ${bytes} bytes (${kiB(bytes)}) · ${gzip} bytes (${kiB(gzip)}) con ${gzipPor}` +
    (sinRecortar ? ` · cuerpos recortados desde ${sinRecortar} (-${(100 * (1 - bytes / sinRecortar)).toFixed(1)}%)` : " · sin recortar (SEIS_TONOS_MINIFY=0)"),
);
console.log(`  peticiones del paquete: ${requestsAntes} → ${peticiones} (${requestsAntes - peticiones} evitadas)`);
console.log(`  hash ${digest} (va en lua/page.js?v=${digest})`);
console.log("  lua/runtime.lua escrito (recuerda: node scripts/build-site.mjs --js)");
