import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const packageRoot = path.join(root, "dist", "native-lua-package");
const distributionRoot = path.join(root, "dist");
const publicRuntime = path.join(root, "public", "native-lua");
const skipBuild = process.argv.includes("--skip-build");
const rootPackage = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

if (!skipBuild) {
  execFileSync(process.execPath, [path.join(root, "scripts", "build-native-lua.mjs")], {
    cwd: root,
    stdio: "inherit",
  });
}

const runtimeFiles = [
  "lua-web.mjs",
  "lua-web.wasm",
  "lua-node.mjs",
  "lua-node.wasm",
  "demo.so",
  "lua-input.mjs",
  "lua-worker.mjs",
  "lua-worker-client.mjs",
  "demo.html",
  "demo.css",
  "demo.js",
  "LUA_LICENSE.txt",
  "EMSCRIPTEN_LICENSE.txt",
  "MUSL_COPYRIGHT.txt",
  "LLVM_COMPILER_RT_LICENSE.txt",
];
for (const name of runtimeFiles) {
  const file = path.join(publicRuntime, name);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile() || fs.statSync(file).size === 0) {
    throw new Error(`falta el asset nativo ${name}; ejecuta npm run native:build`);
  }
}

fs.mkdirSync(distributionRoot, { recursive: true });
fs.rmSync(packageRoot, { recursive: true, force: true });
fs.mkdirSync(packageRoot, { recursive: true });
fs.mkdirSync(path.join(packageRoot, "native"), { recursive: true });
fs.mkdirSync(path.join(packageRoot, "scripts"), { recursive: true });
fs.cpSync(publicRuntime, path.join(packageRoot, "public", "native-lua"), { recursive: true });
fs.copyFileSync(path.join(root, "public", "favicon.svg"), path.join(packageRoot, "public", "favicon.svg"));
fs.copyFileSync(path.join(root, "native", "lua-input.mjs"), path.join(packageRoot, "native", "lua-input.mjs"));
fs.copyFileSync(path.join(root, "LICENSE"), path.join(packageRoot, "LICENSE"));
const packageReadme = fs.readFileSync(path.join(root, "native", "PACKAGE_README.md"), "utf8")
  .replaceAll("{{version}}", rootPackage.version);
fs.writeFileSync(path.join(packageRoot, "README.md"), packageReadme);

for (const name of ["lua-wasm-node.mjs", "lua-wasm.mjs", "lua-project-files.mjs"]) {
  fs.copyFileSync(path.join(root, "scripts", name), path.join(packageRoot, "scripts", name));
}

const manifest = {
  name: "seis-tonos-native-lua",
  version: rootPackage.version,
  private: true,
  description: "Lua 5.4.9 WebAssembly runtime for Node.js and browsers",
  type: "module",
  license: "MIT",
  engines: { node: ">=22.18" },
  exports: {
    "./browser": "./public/native-lua/lua-worker-client.mjs",
    "./node": "./scripts/lua-wasm-node.mjs",
  },
  bin: { "lua-wasm": "./scripts/lua-wasm.mjs" },
  files: [
    "LICENSE",
    "README.md",
    "native/lua-input.mjs",
    "scripts/lua-wasm-node.mjs",
    "scripts/lua-wasm.mjs",
    "scripts/lua-project-files.mjs",
    "public/favicon.svg",
    "public/native-lua/",
  ],
};
fs.writeFileSync(path.join(packageRoot, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);

const tarball = `seis-tonos-native-lua-${rootPackage.version}.tgz`;
fs.rmSync(path.join(distributionRoot, tarball), { force: true });
execFileSync("npm", ["pack", packageRoot, "--pack-destination", distributionRoot], {
  cwd: root,
  stdio: "inherit",
});
console.log(`Paquete nativo autocontenido: dist/${tarball}`);