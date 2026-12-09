import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { creaVfs } from "./lua-vfs.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runner = path.join(root, "scripts/lua.mjs");
const resultados = path.join(root, "test-results");
fs.mkdirSync(resultados, { recursive: true });

function run(...args) {
  return spawnSync(process.execPath, [runner, ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      SEIS_TONOS_RUNNER_ALLOWED: "visible",
      SEIS_TONOS_RUNNER_DENIED: "oculto",
    },
    timeout: 10_000,
  });
}

const envDefault = run(
  "--eval",
  `print(os.getenv("SEIS_TONOS_RUNNER_ALLOWED") == nil, os.getenv("constructor") == nil, os.getenv("toString") == nil, os.getenv("__proto__") == nil, type(process) == "nil")`,
);
assert.equal(envDefault.status, 0, envDefault.stderr);
assert.equal(envDefault.stdout, "true\ttrue\ttrue\ttrue\ttrue\n");

const envAllowed = run(
  "--env=SEIS_TONOS_RUNNER_ALLOWED",
  "--eval",
  `print(os.getenv("SEIS_TONOS_RUNNER_ALLOWED"), os.getenv("SEIS_TONOS_RUNNER_DENIED") == nil, arg[0], arg[1])`,
  "argumento",
);
assert.equal(envAllowed.status, 0, envAllowed.stderr);
assert.equal(envAllowed.stdout, "visible\ttrue\t--eval\targumento\n");

const envInvalid = run("--env=", "--eval", "return 42");
assert.equal(envInvalid.status, 2);
assert.match(envInvalid.stderr, /Clave de entorno no válida/);

const nodeProfile = run(
  "--node",
  "--env=SEIS_TONOS_RUNNER_ALLOWED",
  "--eval",
  `local p=require("node:process"); local path=require("node:path"); local fs=require("node:fs"); local contents=fs.readFileSync("README.md"); local writeOk=pcall(fs.writeFileSync,"../escape.txt","x"); print(process==p,p.env.SEIS_TONOS_RUNNER_ALLOWED,p.env.SEIS_TONOS_RUNNER_DENIED==nil,p.argv[0]~=nil,p.argv[1]=="=(command line)",p.argv[2],path.basename(path.join("scripts","fixtures","dofile.lua")),#contents>0,writeOk==false,fs.existsSync("../package.json")==false)`,
  "argumento",
);
assert.equal(nodeProfile.status, 0, nodeProfile.stderr);
assert.equal(nodeProfile.stdout, "true\tvisible\ttrue\ttrue\ttrue\targumento\tdofile.lua\ttrue\ttrue\ttrue\n");

const nodeExitCode = run("--node", "--eval", "process.exitCode=9");
assert.equal(nodeExitCode.status, 9, nodeExitCode.stderr);

const nodeExit = run("--node", "--eval", `print("antes"); process.exit(7); print("después")`);
assert.equal(nodeExit.status, 7);
assert.equal(nodeExit.stdout, "antes\n");

const args = run("--eval", `print(arg[0],arg[1],arg[2],6*7)`, "prueba", "--env=SEIS_TONOS_RUNNER_ALLOWED");
assert.equal(args.status, 0, args.stderr);
assert.equal(args.stdout, "--eval\tprueba\t--env=SEIS_TONOS_RUNNER_ALLOWED\t42\n");

const file = run("scripts/fixtures/lua-runner.lua", "prueba");
assert.equal(file.status, 0, file.stderr);
assert.equal(file.stdout, "scripts/fixtures/lua-runner.lua\tprueba\t42\n");

const io = run("--eval", `local f=assert(io.open("README.md","r")); print(f:read("*l")~=nil); f:close()`);
assert.equal(io.status, 0, io.stderr);
assert.equal(io.stdout, "true\n");

const preload = run("--eval", `package.preload.x=function() return {valor=42} end; print(require("x").valor)`);
assert.equal(preload.status, 0, preload.stderr);
assert.equal(preload.stdout, "42\n");

const packagePath = run(
  "--eval",
  `package.path="scripts/fixtures/?.lua"; local path=assert(package.searchpath("dofile",package.path)); assert(require("dofile")==42); print(path); local outside=package.searchpath("package","../?.json"); print(outside==nil)`,
);
assert.equal(packagePath.status, 0, packagePath.stderr);
assert.equal(packagePath.stdout, "dofile ejecutado\nscripts/fixtures/dofile.lua\ntrue\n");

const load = run("--eval", `local f=assert(load("return 6*7")); print(f())`);
assert.equal(load.status, 0, load.stderr);
assert.equal(load.stdout, "42\n");

const loadfile = run("--eval", `local env={base=40}; local f=assert(loadfile("scripts/fixtures/loadfile.lua", "t", env)); print(f(2),env.base)`);
assert.equal(loadfile.status, 0, loadfile.stderr);
assert.equal(loadfile.stdout, "42\t40\n");

const dofile = run("--eval", `print(dofile("scripts/fixtures/dofile.lua"))`);
assert.equal(dofile.status, 0, dofile.stderr);
assert.equal(dofile.stdout, "dofile ejecutado\n42\tok\n");

const traversal = run("--eval", `local f=io.open("../package.json","r"); print(f==nil)`);
assert.equal(traversal.status, 0, traversal.stderr);
assert.equal(traversal.stdout, "true\n");

const loadfileTraversal = run("--eval", `local f=loadfile("../package.json"); print(f==nil)`);
assert.equal(loadfileTraversal.status, 0, loadfileTraversal.stderr);
assert.equal(loadfileTraversal.stdout, "true\n");

const dofileTraversal = run("--eval", `dofile("../package.json")`);
assert.equal(dofileTraversal.status, 1);
assert.match(dofileTraversal.stderr, /cannot open \.\.\/package\.json/);

const rootRaceBase = fs.mkdtempSync(path.join(resultados, "lua-vfs-root-race-"));
const rootRace = path.join(rootRaceBase, "cwd");
const rootRaceOriginal = `${rootRace}.original`;
fs.mkdirSync(rootRace);
fs.writeFileSync(path.join(rootRace, "secret.txt"), "original");
const rootRaceFixture = path.join(root, "scripts", "fixtures", "lua-vfs-root-swap.mjs");
const rootRaceSource = `local f=assert(io.open("secret.txt","r")); local value=f:read("*a"); f:close(); local w=assert(io.open("written.txt","w")); w:write("inside"); w:close(); print(value)`;
try {
  const swapped = spawnSync(process.execPath, ["--import", rootRaceFixture, runner, "--eval", rootRaceSource], {
    cwd: rootRace,
    encoding: "utf8",
    timeout: 10_000,
    env: { ...process.env, SEIS_TONOS_TEST_ROOT: rootRace },
  });
  assert.equal(swapped.status, 0, swapped.stderr);
  assert.equal(fs.existsSync(rootRaceOriginal), true, "el preload no sustituyó el CWD");
  assert.equal(swapped.stdout, "original\n");
  assert.equal(fs.readFileSync(path.join(rootRaceOriginal, "written.txt"), "utf8"), "inside");
  assert.equal(fs.readFileSync(path.join(rootRace, "secret.txt"), "utf8"), "replacement");
  assert.equal(fs.existsSync(path.join(rootRace, "written.txt")), false);
} finally {
  fs.rmSync(rootRaceBase, { recursive: true, force: true });
}

const syntax = run("--eval", "local =");
assert.equal(syntax.status, 1);
assert.match(syntax.stderr, /sintaxis/i);

const testRoot = fs.mkdtempSync(path.join(resultados, "lua-vfs-race-"));
const vfsRoot = path.join(testRoot, "cwd");
const outside = path.join(testRoot, "outside");
fs.mkdirSync(path.join(vfsRoot, "dir"), { recursive: true });
fs.mkdirSync(outside);
fs.writeFileSync(path.join(vfsRoot, "dir", "secreto.txt"), "dentro");
fs.writeFileSync(path.join(outside, "secreto.txt"), "fuera");
fs.symlinkSync(outside, path.join(vfsRoot, "enlace-directorio"));
fs.symlinkSync(path.join(outside, "secreto.txt"), path.join(vfsRoot, "enlace-archivo"));
const hardlinkTarget = path.join(outside, "hardlink-target.txt");
fs.writeFileSync(hardlinkTarget, "inode compartido");
fs.linkSync(hardlinkTarget, path.join(vfsRoot, "hardlink.txt"));
let swapped = false;
function swapDirectory() {
  if (swapped) return;
  fs.renameSync(path.join(vfsRoot, "dir"), path.join(vfsRoot, "dir-original"));
  fs.symlinkSync(outside, path.join(vfsRoot, "dir"));
  swapped = true;
}
const racingFs = new Proxy(fs, {
  get(target, property) {
    if (property === "openSync") return (filename, flags, mode) => {
      const fd = target.openSync(filename, flags, mode);
      if (typeof filename === "string" && filename.endsWith(`${path.sep}dir`) &&
          (flags & fs.constants.O_DIRECTORY)) swapDirectory();
      return fd;
    };
    if (property === "realpathSync") return (...args) => {
      const real = target.realpathSync(...args);
      if (typeof args[0] === "string" && path.resolve(args[0]) === path.join(vfsRoot, "dir", "secreto.txt")) {
        swapDirectory();
      }
      return real;
    };
    return Reflect.get(target, property, target);
  },
});
let vfs;
try {
  vfs = creaVfs(vfsRoot, racingFs);
  assert.equal(vfs.readFile("dir/secreto.txt"), "dentro");
  assert.equal(vfs.readFile("dir/secreto.txt"), null);
  assert.equal(vfs.readFile("enlace-directorio/secreto.txt"), null);
  assert.equal(vfs.removeFile("enlace-directorio/secreto.txt"), false);
  assert.equal(vfs.renameFile("enlace-directorio/secreto.txt", "robado.txt"), false);
  assert.throws(() => vfs.writeFile("enlace-directorio/nuevo.txt", "intruso"));
  assert.equal(vfs.readFile("enlace-archivo"), null);
  assert.throws(() => vfs.writeFile("enlace-archivo", "intruso"));
  assert.equal(vfs.renameFile("enlace-archivo", "enlace-movido"), true);
  assert.equal(vfs.readFile("enlace-movido"), null);
  assert.equal(vfs.removeFile("enlace-movido"), true);
  assert.equal(vfs.removeFile("enlace-movido"), false);
  assert.equal(vfs.readFile("hardlink.txt"), "inode compartido");
  vfs.writeFile("hardlink.txt", "inode compartido modificado");
  assert.equal(fs.readFileSync(hardlinkTarget, "utf8"), "inode compartido modificado");
  assert.equal(fs.readFileSync(path.join(outside, "secreto.txt"), "utf8"), "fuera");
  assert.equal(swapped, true);
} finally {
  vfs?.close();
  fs.rmSync(testRoot, { recursive: true, force: true });
}

const faultRoot = fs.mkdtempSync(path.join(resultados, "lua-vfs-fd-fault-"));
fs.mkdirSync(path.join(faultRoot, "fault", "deep"), { recursive: true });
fs.writeFileSync(path.join(faultRoot, "fault", "deep", "secret.txt"), "ok");
const descriptors = [];
let rootDescriptor;
let falloDeCierre = false;
const closeFaultFs = new Proxy(fs, {
  get(target, property) {
    if (property === "openSync") return (...args) => {
      const fd = target.openSync(...args);
      descriptors.push(fd);
      return fd;
    };
    if (property === "closeSync") return (fd) => {
      if (fd !== rootDescriptor && !falloDeCierre) {
        falloDeCierre = true;
        throw new Error("fallo de cierre inyectado");
      }
      return target.closeSync(fd);
    };
    return Reflect.get(target, property, target);
  },
});
let faultVfs;
try {
  faultVfs = creaVfs(faultRoot, closeFaultFs);
  rootDescriptor = descriptors[0];
  assert.equal(faultVfs.readFile("fault/deep/secret.txt"), null);
  assert.equal(falloDeCierre, true);
  assert.deepEqual(
    descriptors.slice(1).map((fd) => fs.existsSync(`/proc/self/fd/${fd}`)),
    [false, false],
  );
} finally {
  faultVfs?.close();
  fs.rmSync(faultRoot, { recursive: true, force: true });
}

const postCloseRoot = fs.mkdtempSync(path.join(resultados, "lua-vfs-post-close-"));
fs.mkdirSync(path.join(postCloseRoot, "parent", "deep"), { recursive: true });
fs.writeFileSync(path.join(postCloseRoot, "parent", "deep", "secret.txt"), "posix close");
const postCloseDescriptors = [];
let postCloseParent;
let falloTrasLiberar = false;
const postCloseFs = new Proxy(fs, {
  get(target, property) {
    if (property === "openSync") return (filename, flags, mode) => {
      const fd = target.openSync(filename, flags, mode);
      postCloseDescriptors.push(fd);
      if ((flags & fs.constants.O_DIRECTORY) !== 0 && postCloseDescriptors.length === 3) {
        postCloseParent = fd;
      }
      return fd;
    };
    if (property === "closeSync") return (fd) => {
      if (fd === postCloseParent && !falloTrasLiberar) {
        target.closeSync(fd);
        falloTrasLiberar = true;
        throw new Error("fallo reportado después del close nativo");
      }
      return target.closeSync(fd);
    };
    return Reflect.get(target, property, target);
  },
});
let postCloseVfs;
try {
  postCloseVfs = creaVfs(postCloseRoot, postCloseFs);
  assert.equal(postCloseVfs.readFile("parent/deep/secret.txt"), "posix close");
  assert.equal(falloTrasLiberar, true);
  assert.deepEqual(
    postCloseDescriptors.map((fd) => fs.existsSync(`/proc/self/fd/${fd}`)),
    [true, false, false, false],
  );
} finally {
  postCloseVfs?.close();
  fs.rmSync(postCloseRoot, { recursive: true, force: true });
}

console.log("21/21 pruebas del ejecutor Lua traducido correctas");