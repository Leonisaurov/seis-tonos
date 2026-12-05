#!/usr/bin/env node
/**
 * Publicar `site/` en la rama `gh-pages`.
 *
 * La página ya no necesita ningún servidor propio: se genera con Lua, los
 * programas de la página vienen traducidos a JavaScript y el resultado son
 * archivos estáticos. Este script los empuja a `gh-pages`, que es lo que sirve
 * https://leonisaurov.github.io/seis-tonos/.
 *
 *   node scripts/publish-pages.mjs            # con el Lua traducido a JS
 *   node scripts/publish-pages.mjs --static   # la variante sin JavaScript
 *   node scripts/publish-pages.mjs --no-build # publica lo que ya hay en site/
 *
 * Usa un worktree en `.gh-pages/` (ignorado) para no tocar el árbol de trabajo.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const site = path.join(raiz, "site");
const trabajo = path.join(raiz, ".gh-pages");
const rama = "gh-pages";

const argumentos = process.argv.slice(2);
const conJs = !argumentos.includes("--static");
const sinBuild = argumentos.includes("--no-build");

function git(...args) {
  return execFileSync("git", args, { cwd: raiz, encoding: "utf8" }).trim();
}

function correr(...args) {
  execFileSync(args[0], args.slice(1), { cwd: raiz, stdio: "inherit" });
}

if (!sinBuild) {
  // El paquete traducido tiene que existir si la página lleva JavaScript.
  if (conJs) correr("node", "scripts/build-client.mjs");
  correr("node", "scripts/build-site.mjs", ...(conJs ? ["--js"] : []));
}

if (!fs.existsSync(path.join(site, "index.html"))) {
  console.error("no hay site/index.html; publica con build, no con --no-build");
  process.exit(1);
}
const scripts = (fs.readFileSync(path.join(site, "index.html"), "utf8").match(/<script/gi) || []).length;
if (conJs && scripts !== 1) {
  console.error(`site/index.html lleva ${scripts} etiquetas <script>, se esperaba 1`);
  process.exit(1);
}
if (!conJs && scripts !== 0) {
  console.error(`la variante estática no puede llevar <script> (${scripts})`);
  process.exit(1);
}

// El reparto puede quedar perfecto y sonar a silencio: los WAV son lo único de la
// página que no se ve. Se exige que public/audio esté entero copiado en site/audio
// (los pierde un `build-audio` a medias o un árbol recién clonado).
const audioPublico = path.join(raiz, "public", "audio");
const audioSitio = path.join(site, "audio");
const listados = fs.existsSync(audioPublico)
  ? fs.readdirSync(audioPublico).filter((f) => f.endsWith(".wav"))
  : [];
const copiados = fs.existsSync(audioSitio)
  ? fs.readdirSync(audioSitio).filter((f) => f.endsWith(".wav"))
  : [];
if (listados.length < 60) {
  console.error(
    `public/audio tiene ${listados.length} WAV; se esperaban los 67 del build ` +
      "(regenera con `node scripts/build-audio.mjs`)",
  );
  process.exit(1);
}
if (copiados.length !== listados.length) {
  console.error(
    `site/audio tiene ${copiados.length} WAV y public/audio ${listados.length}: ` +
      "el build no los copió todos, la página publicada sonaría a silencio (404)",
  );
  process.exit(1);
}
if (!fs.existsSync(path.join(site, "og.png"))) {
  console.error("falta site/og.png: el enlace compartido saldría sin imagen");
  process.exit(1);
}
// Cada página tiene su tarjeta social y su `og:image` la referencia: si falta una,
// ese enlace se comparte sin imagen.
for (const nombre of ["og-tonos.png", "og-guqin.png"]) {
  if (!fs.existsSync(path.join(site, nombre))) {
    console.error(`falta site/${nombre}: esa página se compartiría sin imagen`);
    process.exit(1);
  }
}

const origen = git("rev-parse", "--short", "HEAD");
const fecha = new Date().toISOString().slice(0, 10);

// ------------------------------------------------------------- el worktree

fs.rmSync(trabajo, { recursive: true, force: true });
try {
  git("fetch", "origin", rama);
} catch {
  console.log("(no se pudo traer gh-pages: se crea desde cero)");
}

let existe = true;
try {
  git("rev-parse", "--verify", `refs/remotes/origin/${rama}`);
} catch {
  existe = false;
}

if (existe) {
  git("worktree", "add", "-B", rama, trabajo, `refs/remotes/origin/${rama}`);
} else {
  // `--orphan` pide la rama por posición, no con -B.
  try {
    git("branch", "-D", rama);
  } catch {
    /* no existía */
  }
  git("worktree", "add", "--orphan", rama, trabajo);
}

// ------------------------------------------------ copiar site/ sobre la rama

function limpiar(dir) {
  for (const entrada of fs.readdirSync(dir)) {
    if (entrada === ".git") continue;
    fs.rmSync(path.join(dir, entrada), { recursive: true, force: true });
  }
}

function copiar(desde, hasta) {
  fs.mkdirSync(hasta, { recursive: true });
  for (const entrada of fs.readdirSync(desde)) {
    const a = path.join(desde, entrada);
    const b = path.join(hasta, entrada);
    if (fs.statSync(a).isDirectory()) copiar(a, b);
    else fs.copyFileSync(a, b);
  }
}

limpiar(trabajo);
copiar(site, trabajo);
git("-C", trabajo, "add", "-A", ".");

const cambio = (() => {
  try {
    git("-C", trabajo, "diff", "--cached", "--quiet");
    console.log("gh-pages ya estaba igual: nada que publicar");
    return false;
  } catch {
    return true;
  }
})();

if (cambio) {
  const n = git("-C", trabajo, "diff", "--cached", "--name-only").split("\n").length;
  git("-C", trabajo, "commit", "-m", `Publicar ${origen} (${fecha}): ${n} archivos`);
  try {
    git("push", "origin", `${rama}:${rama}`);
    console.log(`publicado en gh-pages: ${n} archivos (${conJs ? "con Lua traducido a JS" : "sin JavaScript"})`);
  } catch (err) {
    console.error("el commit está en la rama local gh-pages, pero el push falló:");
    console.error(String(err.stderr ?? err.message).trim());
    console.error("empújalo a mano con  git push origin gh-pages:gh-pages");
    process.exitCode = 1;
  }
}

git("worktree", "remove", "--force", trabajo);
