/**
 * Traduce los programas de `client/*.lua` a JavaScript y deja en `public/lua/`
 * **un solo archivo** con lo que necesita la página para ejecutarlos: el JS
 * generado, el host (`Interpreter` y la librería estándar) y el arranque,
 * enlazados por `scripts/bundle.mjs`.
 *
 * Antes el paquete era un árbol de módulos ESM (`page.js` + `rt/*.js` +
 * `app/*.js`) y el navegador resolvía los `import` a pedazos: 18 peticiones para
 * arrancar. Ahora es un script clásico con una IIFE por módulo en orden de
 * dependencias, servido en una petición. Los cuerpos se recortan y los bindings
 * privados se compactan sin tocar propiedades ni exports; Terser optimiza el
 * bundle final preservando los nombres observables y el manifiesto de módulos.
 *
 * Los programas de la página siguen llegando traducidos; `parser.ts` e
 * `interp.ts` también se incluyen para compilar e interpretar los chunks que
 * recibe `load` en ejecución. `emit.ts` sigue siendo sólo de build/servidor.
 *
 * Uso: node scripts/build-client.mjs
 * Escribe además `lua/runtime.lua`, que es cómo la página se entera de que
 * existe el paquete, cómo se llama (con su hash para el caché) y cuánto pesa.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import vm from "node:vm";
import { gzipSync } from "node:zlib";
import { stripTypeScriptTypes } from "node:module";
import { minify as minifyJs } from "terser";
import { transpile, EmitError } from "../src/emit.ts";
import { tokenizeJs } from "../src/jsLexer.ts";
import { bundle, BundleError, compactManifest, header } from "./bundle.mjs";

const root = path.resolve(import.meta.dirname, "..");
const clientDir = path.join(root, "client");
const outDir = path.join(root, "public", "lua");
const ENTRY = "page.js";

const ENTRIES = ["boot.ts", "domLib.ts", "luaHost.ts"];
const FORBIDDEN = ["worker", "emit", "emitYield", "interpServer"];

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
  if (FORBIDDEN.includes(stem)) die(`el navegador no debería recibir ${file} (código exclusivo del servidor)`);
  const code = strip(file);
  modules.set(`rt/${stem}.js`, rewrite(code));
  for (const m of code.matchAll(/from\s+"\.\/([A-Za-z0-9_.-]+)\.ts"/g)) {
    if (fs.existsSync(path.join(root, "src", `${m[1]}.ts`))) queue.push(`${m[1]}.ts`);
  }
}
for (const id of modules.keys()) {
  const stem = id.split("/").pop().replace(/\.js$/, "");
  if (FORBIDDEN.includes(stem)) die(`el navegador no debería recibir ${id} (código exclusivo del servidor)`);
}

// -------------------------------------------------------- los programas Lua

const programs = [];
if (fs.existsSync(clientDir)) {
  for (const name of fs.readdirSync(clientDir).filter((f) => f.endsWith(".lua")).sort()) {
    const source = fs.readFileSync(path.join(clientDir, name), "utf8");
    let js;
    try {
      js = transpile(source, { chunkName: name, debugFrames: false, dynamicCompile: true });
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

  const poda = bundle({
    modules: {
      "base.js": "export const usado = 1;\nexport const muerto = 2;",
      "medio.js": 'export { usado, muerto } from "./base.js";',
      "page.js": 'import { usado } from "./medio.js"; if (usado !== 1) throw new Error("mal");',
    },
    entry: "page.js",
  });
  const objetoExportado = (id) => {
    const start = poda.code.indexOf(`const mod_${id} = (function () {`);
    const end = poda.code.indexOf("})();", start);
    if (start < 0 || end < 0) die(`el smoke de poda no encontró ${id}.js`);
    return poda.code.slice(poda.code.lastIndexOf("return {", end), end);
  };
  for (const id of ["base", "medio"]) {
    const exports = objetoExportado(id);
    if (!/\busado\b/.test(exports) || /\bmuerto\b/.test(exports)) {
      die(`el módulo ${id}.js no limita su objeto a los exports importados`);
    }
  }

  const argumentos = bundle({
    modules: {
      "izquierda.js": "export const args = arguments;",
      "derecha.js": "export const args = arguments;",
      "page.js": 'import { args as izquierda } from "./izquierda.js";\nimport { args as derecha } from "./derecha.js";\nglobalThis.__argsDistintos = izquierda !== derecha;',
    },
    entry: "page.js",
  });
  const contexto = {};
  vm.runInNewContext(argumentos.code, contexto, { timeout: 1000 });
  if (contexto.__argsDistintos !== true) die("los módulos comparten el objeto arguments del wrapper exterior");

  const efectos = bundle({
    modules: {
      "effect.js": 'globalThis.__inicios = (globalThis.__inicios || 0) + 1;\nexport const esteIndefinido = this === undefined;\nexport const sinUsar = 7;',
      "page.js": 'import { esteIndefinido } from "./effect.js";\nglobalThis.__thisDeModulo = esteIndefinido;',
    },
    entry: "page.js",
  });
  const contextoEfectos = {};
  vm.runInNewContext(efectos.code, contextoEfectos, { timeout: 1000 });
  if (contextoEfectos.__inicios !== 1 || contextoEfectos.__thisDeModulo !== true) {
    die("el enlace cambió los efectos o el `this` de nivel módulo");
  }
  return casos.length;
}

const negaciones = comprobarQueSeNiega();

/** Cabecera del archivo: de dónde sale esto y por qué es un solo archivo. */
function banner(modulos) {
  return `/* Seis tonos · ${modulos} módulos */`;
}

let enlazado;
let sinRecortar = 0;
let renombrarLocales;
let minificarEnlazado;
try {
  // El recorte se pasa al enlazado como `recorta` para que lo aplique **cuerpo a
  // cuerpo y después de analizar cada módulo**: las cabeceras (`/* rt/lexer.js */`) son
  // lo que `check-lua.mjs` cuenta para probar que hay un
  // bloque por módulo anunciado, y el minificador borra comentarios — recortando
  // el bundle ya enlazado la comprobación se quedaba a ciegas. Y recortar los
  // cuerpos *antes* de enlazar tampoco vale: `bundle.mjs` lee los `import` con su
  // forma original y con el texto pegado dice «no entiende el final de
  // import {LuaHost}from...». Los dos fallos salieron al hacer esto minificado por
  // defecto, y ambos fallan ruidosamente: así debe ser.
  const minificador = await import("./minify.mjs");
  const { minificar } = minificador;
  renombrarLocales = minificador.renombrarLocales;
  minificarEnlazado = minificador.minificarEnlazado;
  if (!minificar("const value = enabled ? .85 : 0;").includes("? .85")) {
    die("el minificador fusionó el condicional con un decimal que empieza por punto");
  }
  const comparaVM = (codigo, propiedad, esperado, fallo) => {
    const original = {};
    const recortado = {};
    vm.runInNewContext(codigo, original, { timeout: 1000 });
    vm.runInNewContext(minificar(codigo), recortado, { timeout: 1000 });
    if (
      JSON.stringify(original[propiedad]) !== JSON.stringify(esperado) ||
      JSON.stringify(recortado[propiedad]) !== JSON.stringify(esperado)
    ) die(fallo);
  };
  for (const [indice, terminador] of ["\u2028", "\u2029"].entries()) {
    const propiedad = `__continuacionUnicode${indice}`;
    const codigo = [
      'const valor="a',
      "\\",
      terminador,
      `b"; globalThis.${propiedad}=valor;`,
    ].join("");
    comparaVM(codigo, propiedad, "ab", `el minificador conservó ${JSON.stringify(terminador)} dentro de una continuación escapada`);
  }
  for (const terminador of ["\n", "\r", "\u2028", "\u2029"]) {
    let rechazoDeSeparadorCrudo = false;
    try {
      minificar(`const valor="a${terminador}b";`);
    } catch (error) {
      rechazoDeSeparadorCrudo = /cadena sin cerrar/.test(error?.message ?? String(error));
    }
    if (!rechazoDeSeparadorCrudo) die(`el lexer aceptó ${JSON.stringify(terminador)} sin escape dentro de una cadena`);
  }
  const separadorUnicode = String.fromCharCode(0x2028);
  const nombresSeparados = tokenizeJs(`foo${separadorUnicode}bar`).filter((token) => token.k !== "eof");
  if (nombresSeparados.map((token) => token.raw).join("|") !== "foo|bar") {
    die("el lexer absorbió U+2028 dentro de un identificador");
  }
  for (const terminador of ["\n", "\r", "\u2028", "\u2029"]) {
    for (const escapado of [false, true]) {
      const regex = `/a${escapado ? "\\" : ""}${terminador}b/`;
      let rechazo = false;
      try {
        tokenizeJs(regex);
      } catch (error) {
        rechazo = error?.name === "JsSyntaxError";
      }
      if (!rechazo) die(`el lexer aceptó terminador ${JSON.stringify(terminador)} en regex${escapado ? " escapada" : ""}`);
    }
  }
  comparaVM(
    "globalThis.async=10; async\nfunction f(){return 1;} globalThis.__asi=[f.constructor.name,f() instanceof Promise];",
    "__asi",
    ["Function", false],
    "el minificador alteró ASI entre async y function",
  );
  comparaVM(
    "(()=>{function unaFuncionLocalConNombreMuyLargo(n){if(n===0)return 0;return n+unaFuncionLocalConNombreMuyLargo(n-1)} globalThis.__funcionLocalMangleada=unaFuncionLocalConNombreMuyLargo(4)})()",
    "__funcionLocalMangleada",
    10,
    "el minificador cambió la resolución recursiva de una declaración de función local",
  );
  comparaVM(
    "(()=>{class UnaClaseLocalConNombreMuyLargo{constructor(){this.valor=42} valorDeInstancia(){return this.valor}} const instancia=new UnaClaseLocalConNombreMuyLargo(); globalThis.__claseLocalMangleada=[instancia instanceof UnaClaseLocalConNombreMuyLargo,instancia.valorDeInstancia()]})()",
    "__claseLocalMangleada",
    [true, 42],
    "el minificador cambió la identidad de una declaración de clase local",
  );
  const bundleConExports = bundle({
    modules: new Map([
      ["rt/luaHost.js", [
        "export function FuncionExportadaConNombreLargo() {}",
        "class ClaseInternaConNombreLargo {}",
        "export { ClaseInternaConNombreLargo as ClaseExportadaConNombreLargo };",
      ].join("\n")],
      ["page.js", [
        'import { FuncionExportadaConNombreLargo, ClaseExportadaConNombreLargo } from "./rt/luaHost.js";',
        "globalThis.__nombresExportados = [FuncionExportadaConNombreLargo.name, ClaseExportadaConNombreLargo.name];",
      ].join("\n")],
    ]),
    entry: "page.js",
    banner: banner(2),
    recorta: (cuerpo) => minificar(cuerpo),
  });
  const bundleExportado = minificarEnlazado(
    renombrarLocales(bundleConExports.code),
    bundleConExports.order.map((id) => ({ original: header(id) })),
    compactManifest(bundleConExports.order),
  );
  const contextoExportado = {};
  vm.runInNewContext(bundleExportado, contextoExportado, { timeout: 1000 });
  if (JSON.stringify(contextoExportado.__nombresExportados) !== JSON.stringify([
    "FuncionExportadaConNombreLargo",
    "ClaseInternaConNombreLargo",
  ])) {
    die("el minificador cambió el nombre observable de una función o clase exportada");
  }
  comparaVM(
    "globalThis.async=10; const f=async\nx=>x; globalThis.__asyncFlecha=typeof f;",
    "__asyncFlecha",
    "number",
    "el minificador alteró ASI entre async y una flecha",
  );
  comparaVM(
    "function* g(){yield\n1;} globalThis.__yield=Array.from(g(),String).join(',');",
    "__yield",
    "undefined",
    "el minificador alteró el valor cedido tras yield con salto de línea",
  );
  comparaVM(
    "globalThis.a=1\nglobalThis.b=2; globalThis.__sentencias=[a,b];",
    "__sentencias",
    [1, 2],
    "el minificador fusionó sentencias de expresión separadas por salto",
  );
  comparaVM(
    "globalThis.a=1/*\n*/globalThis.b=2; globalThis.__sentenciasComentario=[a,b];",
    "__sentenciasComentario",
    [1, 2],
    "el minificador fusionó sentencias separadas por comentario multilínea",
  );
  comparaVM(
    "globalThis.async=10; async/*\n*/function f(){return 1;} globalThis.__comentario=f.constructor.name;",
    "__comentario",
    "Function",
    "el lexer perdió el ASI dentro de un comentario multilínea",
  );
  comparaVM(
    "function* g(){yield/*\n*/1;} globalThis.__yieldComentario=Array.from(g(),String).join(',');",
    "__yieldComentario",
    "undefined",
    "el lexer perdió el ASI de yield dentro de un comentario multilínea",
  );
  comparaVM(
    "globalThis.a=1// comentario\u2028globalThis.b=2; globalThis.__separador=[a,b];",
    "__separador",
    [1, 2],
    "el lexer no terminó comentario de línea en U+2028",
  );
  const recorta = process.env.SEIS_TONOS_MINIFY === "0"
    ? null
    : (cuerpo, id) => {
      try {
        return minificar(cuerpo);
      } catch (error) {
        throw new Error(`${id}: ${error?.message ?? String(error)}`);
      }
    };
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
const { order } = enlazado;
let { code } = enlazado;
for (const id of order) {
  if (code.split(header(id)).length !== 2) die(`el bundle no lleva exactamente una cabecera para ${id}`);
}
if (process.env.SEIS_TONOS_MINIFY !== "0") {
  code = renombrarLocales(code);
  code = minificarEnlazado(
    code,
    order.map((id) => ({ original: header(id) })),
    compactManifest(order),
  );
} else {
  code = `${compactManifest(order)}\n${code}`;
}
let codigoAntesTerser = null;
if (process.env.SEIS_TONOS_MINIFY !== "0") {
  const manifiesto = compactManifest(order);
  if (!code.startsWith(manifiesto)) die("el bundle perdió el manifiesto antes de Terser");
  codigoAntesTerser = code;
  const opcionesTerser = {
    compress: { keep_fnames: true, keep_classnames: true, toplevel: false },
    mangle: { keep_fnames: true, keep_classnames: true, toplevel: false },
    format: { comments: false },
  };
  try {
    const resultado = await minifyJs(code.slice(manifiesto.length), opcionesTerser);
    if (!resultado.code) die("Terser no produjo código para el bundle");
    code = `${manifiesto}${resultado.code}`;
    const sonda = await minifyJs(
      "function NombreFuncionVisible(){} class NombreClaseVisible{} globalThis.__nombres=[NombreFuncionVisible.name,NombreClaseVisible.name]; globalThis.NombreFuncionVisible=NombreFuncionVisible",
      opcionesTerser,
    );
    if (!sonda.code) die("Terser no produjo la sonda de nombres");
    const nombres = {};
    new vm.Script(sonda.code, { filename: "terser-names" }).runInNewContext(nombres);
    if (nombres.__nombres?.join("|") !== "NombreFuncionVisible|NombreClaseVisible") {
      die("Terser cambió nombres observables de función o clase");
    }
  } catch (error) {
    die(`Terser no pudo minificar el bundle: ${error?.message ?? String(error)}`);
  }
}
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
if (code.split(compactManifest(order)).length !== 2) die("el bundle no conserva el manifiesto ordenado de módulos");
if (process.env.SEIS_TONOS_MINIFY === "0") {
  let ultimaCabecera = -1;
  for (const id of order) {
    const marca = header(id);
    const posicion = code.indexOf(marca);
    if (code.split(marca).length !== 2 || posicion <= ultimaCabecera) {
      die(`el bundle no conserva una cabecera única y ordenada para ${id}`);
    }
    ultimaCabecera = posicion;
  }
} else if (order.some((id) => code.includes(header(id)))) {
  die("la compactación dejó cabeceras completas en el bundle");
}
if (/^[ \t]*(?:import|export)\s/m.test(code)) {
  die("el bundle todavía tiene sentencias import/export en alguna línea");
}

// Prueba de humo: ejecutarlo en un mundo sin DOM y verificar que el host híbrido
// compila chunks dinámicos sin eval ni Function. El resto del comportamiento lo
// cubren scripts/test-dom.mjs y scripts/check-client.mjs.
{
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    performance: { now: () => 0 },
    queueMicrotask,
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
  if (codigoAntesTerser) {
    const sandboxAntes = {
      console: { log() {}, info() {}, warn() {}, error() {} },
      performance: { now: () => 0 },
      queueMicrotask,
    };
    sandboxAntes.globalThis = sandboxAntes;
    try {
      vm.createContext(sandboxAntes);
      new vm.Script(codigoAntesTerser, { filename: "bundle-before-terser" })
        .runInContext(sandboxAntes, { timeout: 10_000 });
    } catch (err) {
      die(`el bundle previo a Terser falla al evaluarse: ${err.message}`);
    }
    const infoAntes = sandboxAntes.__lua;
    if (!infoAntes || infoAntes.programs.join(",") !== info.programs.join(",")) {
      die("Terser cambió el arranque o los programas registrados");
    }
    const smoke = `
      local env = { base = 40 }
      local f = assert(load("return base + 2", "=browser-load", "t", env))
      assert(f() == 42 and env.base == 40)
      local file = assert(io.open("dynamic.lua", "w"))
      file:write("return 42")
      file:close()
      assert(loadfile("dynamic.lua")() == 42 and dofile("dynamic.lua") == 42)
      local module = assert(io.open("module.lua", "w"))
      module:write("return {value=42}")
      module:close()
      package.path = "?.lua"
      assert(require("module").value == 42)
      return "ok"
    `;
    const ejecutar = (runtime) => {
      const resultado = runtime.host.loadChunk(smoke, "=(terser-equivalence)");
      return JSON.stringify({
        resultado,
        output: runtime.host.out,
        errors: runtime.errors.map((error) => [error.name, error.message]),
      });
    };
    if (ejecutar(infoAntes) !== ejecutar(info)) {
      die("Terser cambió la ejecución del host o la carga Lua dinámica");
    }
  }
  try {
    const result = info.host.loadChunk(`
      local env = { base = 40 }
      local f = assert(load("return base + 2", "=browser-load", "t", env))
      assert(f() == 42 and env.base == 40)
      local file = assert(io.open("dynamic.lua", "w"))
      file:write("return 42")
      file:close()
      local g = assert(loadfile("dynamic.lua"))
      assert(g() == 42 and dofile("dynamic.lua") == 42)
      local module = assert(io.open("module.lua", "w"))
      module:write("return {value=42}")
      module:close()
      assert(require("module").value == 42)
      return "ok"
    `, "=(browser-smoke)");
    if (result[0] !== "ok") die("el host del navegador no ejecutó la carga dinámica");

    const [syncCallback] = info.host.loadChunk(
      `return function() return "task.await" end`,
      "=(browser-sync-callback)",
    );
    if (syncCallback.taskable || info.host.dispatchCallback(syncCallback, []) !== null) {
      die("un callback síncrono del navegador se clasificó como tarea");
    }
    let resolveFuture;
    info.host.globals.rawset("browserFuture", info.host.createFuture(new Promise((resolve) => {
      resolveFuture = resolve;
    })));
    const [awaitCallback] = info.host.loadChunk(
      `return function() return task.await(browserFuture) end`,
      "=(browser-await-callback)",
    );
    const handle = info.host.dispatchCallback(awaitCallback, []);
    if (!handle || !info.host.isTaskHandle(handle)) die("task.await no programó el callback dinámico");
    resolveFuture([42n]);
    await new Promise((resolve) => setImmediate(resolve));
    if (info.host.taskStatus(handle)[0] !== "completed" || info.host.taskResult(handle)[0] !== 42n) {
      die("el callback task.await no se reanudó correctamente");
    }

    const compiled = transpile(
      'local f = assert(load("return 42", "=compiled-client")); assert(f() == 42)',
      { chunkName: "compiled-client.lua", dynamicCompile: true },
    ).replace("export function main(", "function main(");
    const main = vm.compileFunction(`${compiled}\nreturn main;`, [], { filename: "compiled-client.lua" })();
    info.host.beginRun();
    main(info.host, []);
  } catch (err) {
    die(`la carga dinámica del navegador falló: ${err.message}`);
  }
  const pintaDeEnlace = /is not defined|before initialization|Cannot access|SyntaxError|ReferenceError|is not a function/;
  const malo = info.errors.find((e) => pintaDeEnlace.test(e.message));
  if (malo) die(`el bundle falla al enlazar: ${malo.name}: ${malo.message}`);
}

/** Medición reproducible del bundle comprimido, también usada por `check-lua`. */
function pesoGzip(buf) {
  return { bytes: gzipSync(buf, { level: 9 }).length, quien: "node:zlib nivel 9" };
}

// --------------------------------------------------------------- escribirlo

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const destino = path.join(outDir, "page.js");
/**
 * El paquete sale **recortado** por defecto: `scripts/minify.mjs` usa su lexer y
 * el binder de TypeScript, no reemplazos de texto. Conserva propiedades y
 * compacta las cabeceras por ID después de comprobar las originales.
 *
 * `SEIS_TONOS_MINIFY=0` lo devuelve legible, que es lo que quieres cuando tienes
 * que leer lo que se mandó al navegador. En los dos casos es UN archivo: se
 * recortan los cuerpos antes de enlazar, y después se compacta el bundle entero
 * conservando una marca única por módulo que comprueba `check-lua`.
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
    (sinRecortar ? ` · bundle optimizado desde ${sinRecortar} (-${(100 * (1 - bytes / sinRecortar)).toFixed(1)}%)` : " · sin recortar (SEIS_TONOS_MINIFY=0)"),
);
console.log(`  peticiones del paquete: ${requestsAntes} → ${peticiones} (${requestsAntes - peticiones} evitadas)`);
console.log(`  hash ${digest} (va en lua/page.js?v=${digest})`);
console.log("  lua/runtime.lua escrito (recuerda: node scripts/build-site.mjs --js)");
