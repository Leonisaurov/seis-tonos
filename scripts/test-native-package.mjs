import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootPackage = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const tarball = path.join(root, "dist", `seis-tonos-native-lua-${rootPackage.version}.tgz`);
assert.ok(fs.existsSync(tarball), "falta el tarball; ejecuta npm run native:package");

const contents = execFileSync("tar", ["-tzf", tarball], { encoding: "utf8" }).split("\n");
for (const name of [
  "package/README.md",
  "package/LICENSE",
  "package/native/lua-input.mjs",
  "package/scripts/lua-wasm-node.mjs",
  "package/scripts/lua-wasm.mjs",
  "package/public/native-lua/lua-worker-client.mjs",
  "package/public/native-lua/lua-worker.mjs",
  "package/public/native-lua/lua-web.wasm",
  "package/public/native-lua/lua-node.wasm",
  "package/public/native-lua/LUA_LICENSE.txt",
  "package/public/native-lua/EMSCRIPTEN_LICENSE.txt",
  "package/public/native-lua/MUSL_COPYRIGHT.txt",
  "package/public/native-lua/LLVM_COMPILER_RT_LICENSE.txt",
]) {
  assert.ok(contents.includes(name), `falta ${name} en el tarball`);
}

fs.mkdirSync(path.join(root, "test-results"), { recursive: true });
const tempDir = fs.mkdtempSync(path.join(root, "test-results", "native-package-"));
try {
  fs.writeFileSync(path.join(tempDir, "package.json"), JSON.stringify({ private: true }));
  execFileSync("npm", [
    "install",
    "--prefix",
    tempDir,
    "--workspaces=false",
    "--offline",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
    "--no-save",
    tarball,
  ], {
    cwd: tempDir,
    stdio: "pipe",
  });
  const installed = path.join(tempDir, "node_modules", "seis-tonos-native-lua");
  const probe = path.join(tempDir, "probe.mjs");
  fs.writeFileSync(probe, [
    'import { runWasmLua } from "seis-tonos-native-lua/node";',
    'import { runNativeLua } from "seis-tonos-native-lua/browser";',
    'if (typeof runNativeLua !== "function") throw new Error("browser export missing");',
    'const result = await runWasmLua("print(6*7)");',
    'if (!result.ok || result.output !== "42\\n") throw new Error(JSON.stringify(result));',
    'process.stdout.write(result.output);',
  ].join("\n"));
  const imported = spawnSync(process.execPath, [probe], {
    cwd: tempDir,
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.stdout, "42\n");

  const cli = spawnSync(process.execPath, [
    path.join(installed, "scripts", "lua-wasm.mjs"),
    "--eval",
    "print(7*6)",
  ], { cwd: tempDir, encoding: "utf8", timeout: 15_000 });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stdout, "42\n");

  const command = spawnSync(path.join(tempDir, "node_modules", ".bin", "lua-wasm"), ["--eval", "print(6*7)"], {
    cwd: tempDir,
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.equal(command.status, 0, command.stderr);
  assert.equal(command.stdout, "42\n");
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}

console.log("Paquete Lua/WASM: manifiesto, assets, licencias, exports Node/browser y CLI pasan desde tarball extraído");