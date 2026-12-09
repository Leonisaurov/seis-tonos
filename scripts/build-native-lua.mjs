import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const cache = path.join(root, "node_modules", ".cache", "seis-tonos-native-lua-5.4.9");
const archive = path.join(cache, "lua-5.4.9.tar.gz");
const source = path.join(cache, "lua-5.4.9");
const output = path.join(cache, "output");
const publicOutput = path.join(root, "public", "native-lua");
const luaSha256 = "2335b6c582a52654f94612bf10d2f4672805d05329aa6568b1d8cd9e5c6fb8e6";
const debug = process.argv.includes("--debug");
const emscriptenImage =
  "emscripten/emsdk:4.0.10@sha256:90b757eb11fa9a0e3ce4d2d9f76d932a56018e4accc37b5a28b2783751e60eb7";

function checksum(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

async function sourceDirectory() {
  fs.mkdirSync(cache, { recursive: true });
  if (!fs.existsSync(archive)) {
    const response = await fetch("https://www.lua.org/ftp/lua-5.4.9.tar.gz");
    if (!response.ok) throw new Error(`descarga de Lua falló: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (checksum(bytes) !== luaSha256) throw new Error("el SHA-256 de Lua 5.4.9 no coincide");
    fs.writeFileSync(archive, bytes);
  }
  if (checksum(fs.readFileSync(archive)) !== luaSha256) {
    throw new Error("el archivo Lua 5.4.9 en caché no coincide con su SHA-256 oficial");
  }
  if (!fs.existsSync(path.join(source, "src", "lua.h"))) {
    fs.mkdirSync(source, { recursive: true });
    execFileSync("tar", ["-xzf", archive, "-C", cache], { stdio: "inherit" });
  }
  return source;
}

function docker(...command) {
  execFileSync(
    "docker",
    [
      "run",
      "--rm",
      "--pull=missing",
      "--cpus=2",
      "--memory=2g",
      "-v",
      `${root}:/work`,
      "-v",
      `${source}:/lua:ro`,
      "-w",
      "/work",
      emscriptenImage,
      ...command,
    ],
    { stdio: "inherit" },
  );
}

async function main() {
  await sourceDirectory();
  const wasmOutput = "/work/node_modules/.cache/seis-tonos-native-lua-5.4.9/output";
  const owner = `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`;
  if (fs.existsSync(output)) {
    docker("chown", "-R", owner, wasmOutput);
    fs.rmSync(output, { recursive: true, force: true });
  }
  fs.mkdirSync(output, { recursive: true });
  const optimization = debug ? "-O0 -g" : "-O3 -flto";
  const linkOptimization = debug ? "-O0 -g -sASSERTIONS=1" : "-O3 -flto --closure=1";
  const preJs = debug ? "" : "--pre-js /work/native/emscripten-release-pre.js";
  const linkModule = (environment, name) => [
    `emcc "$object_dir"/*.o ${linkOptimization} -sSTRICT -sEXPORT_ES6 -sENVIRONMENT=${environment}`,
    "-sINCOMING_MODULE_JS_API=locateFile -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=268435456",
    "-sSTACK_SIZE=1048576 -sMAIN_MODULE=1 -sEXPORTED_RUNTIME_METHODS=ccall",
    `${preJs} --no-entry -o ${wasmOutput}/${name}.mjs`,
  ].join(" ");

  docker(
    "sh",
    "-eu",
    "-c",
    [
      `object_dir='${wasmOutput}/objects'`,
      'mkdir -p "$object_dir"',
      'for file in /lua/src/*.c; do',
      '  case "$file" in */lua.c|*/luac.c) continue ;; esac',
      '  object="$object_dir/$(basename "${file%.c}").o"',
      `  emcc -c "$file" -I/lua/src -DLUA_USE_LINUX ${optimization} -fPIC -Wall -Wextra -Werror -o "$object"`,
      'done',
      `emcc -c /work/native/lua-main.c -I/lua/src ${optimization} -fPIC -Wall -Wextra -Werror -o "$object_dir/lua-main.o"`,
      linkModule("web,worker", "lua-web"),
      linkModule("node", "lua-node"),
      `cp /emsdk/upstream/emscripten/LICENSE '${wasmOutput}/EMSCRIPTEN_LICENSE.txt'`,
      `cp /emsdk/upstream/emscripten/system/lib/libc/musl/COPYRIGHT '${wasmOutput}/MUSL_COPYRIGHT.txt'`,
      `cp /emsdk/upstream/emscripten/system/lib/compiler-rt/LICENSE.TXT '${wasmOutput}/LLVM_COMPILER_RT_LICENSE.txt'`,
    ].join("\n"),
  );
  docker(
    "emcc",
    "-c",
    "/work/native/modules/demo.c",
    "-I/lua/src",
    ...optimization.split(" "),
    "-fPIC",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-o",
    `${wasmOutput}/demo.o`,
  );
  docker(
    "emcc",
    `${wasmOutput}/demo.o`,
    "-shared",
    ...optimization.split(" "),
    "-sSTRICT",
    "-sSIDE_MODULE=1",
    "-o",
    `${wasmOutput}/demo.so`,
  );
  docker("chown", "-R", owner, wasmOutput);

  for (const name of [
    "lua-web.mjs",
    "lua-web.wasm",
    "lua-node.mjs",
    "lua-node.wasm",
    "demo.so",
    "EMSCRIPTEN_LICENSE.txt",
    "MUSL_COPYRIGHT.txt",
    "LLVM_COMPILER_RT_LICENSE.txt",
  ]) {
    const file = path.join(output, name);
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) {
      throw new Error(`Emscripten no generó ${name}`);
    }
  }
  fs.mkdirSync(publicOutput, { recursive: true });
  for (const name of ["lua.mjs", "lua.wasm"]) {
    fs.rmSync(path.join(publicOutput, name), { force: true });
  }
  for (const name of [
    "lua-web.mjs",
    "lua-web.wasm",
    "lua-node.mjs",
    "lua-node.wasm",
    "demo.so",
    "EMSCRIPTEN_LICENSE.txt",
    "MUSL_COPYRIGHT.txt",
    "LLVM_COMPILER_RT_LICENSE.txt",
  ]) {
    fs.copyFileSync(path.join(output, name), path.join(publicOutput, name));
  }
  fs.copyFileSync(path.join(root, "native", "LUA_LICENSE.txt"), path.join(publicOutput, "LUA_LICENSE.txt"));
  for (const name of [
    "lua-input.mjs",
    "lua-worker.mjs",
    "lua-worker-client.mjs",
    "demo.html",
    "demo.css",
    "demo.js",
  ]) {
    fs.copyFileSync(path.join(root, "native", name), path.join(publicOutput, name));
  }
  console.log(
    `Lua 5.4.9/WASM ${debug ? "debug" : "release"} listo: ${["lua-web.mjs", "lua-web.wasm", "lua-node.mjs", "lua-node.wasm", "demo.so", "lua-input.mjs", "lua-worker.mjs", "lua-worker-client.mjs", "demo.html", "demo.css", "demo.js", "LUA_LICENSE.txt", "EMSCRIPTEN_LICENSE.txt", "MUSL_COPYRIGHT.txt", "LLVM_COMPILER_RT_LICENSE.txt"]
      .map((name) => `${name} ${fs.statSync(path.join(publicOutput, name)).size} B`)
      .join(" · ")}`,
  );
}

main().catch((error) => {
  console.error(`✗ build nativo Lua/WASM: ${error.message}`);
  process.exitCode = 1;
});