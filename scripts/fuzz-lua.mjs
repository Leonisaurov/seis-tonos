import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { concatena, cadena, FAMILIAS, genera } from "./fuzz-lua-gen.mjs";

const root = path.resolve(import.meta.dirname, "..");
const script = fileURLToPath(import.meta.url);
const MAX_SOURCE = 4096;
const MAX_OUTPUT = 8192;
const MAX_BATCH_OUTPUT = 1_000_000;
const MAX_STEPS = 200_000;
const MAX_MILLIS = 2000;
const TOTAL_MILLIS = 60_000;

function exigirLímiteDeConcatenación() {
  const large = cadena("x".repeat(33));
  assert.throws(() => concatena(large, large), /64 bytes/);
}

function proceso(comando, args, input, timeout, env = process.env, maxBuffer = MAX_OUTPUT, maxStdout = MAX_OUTPUT) {
  const result = spawnSync(comando, args, {
    cwd: root,
    encoding: "utf8",
    input,
    maxBuffer,
    timeout,
    env,
  });
  if (result.error) throw new Error(`${result.error.message}${result.stderr ? `: ${result.stderr}` : ""}`);
  if (result.status !== 0) {
    throw new Error(`salida ${result.status}${result.stderr ? `: ${result.stderr.trim()}` : ""}`);
  }
  if (Buffer.byteLength(result.stdout, "utf8") > maxStdout) throw new Error(`stdout excedió ${maxStdout} bytes`);
  return result.stdout;
}

async function worker(engine) {
  const sources = JSON.parse(fs.readFileSync(0, "utf8"));
  if (!new Set(["walk", "emit"]).has(engine)) throw new Error(`motor desconocido: ${engine}`);
  if (!Array.isArray(sources)) throw new Error("el worker esperaba una lista de fuentes");

  const [{ fromBytes }, { Interpreter }, { LuaHost }, { transpile }] = await Promise.all([
    import("../src/lexer.ts"),
    import("../src/interpServer.ts"),
    import("../src/luaHost.ts"),
    import("../src/emit.ts"),
  ]);
  const outputs = [];
  for (let index = 0; index < sources.length; index++) {
    const source = sources[index];
    if (typeof source !== "string" || Buffer.byteLength(source, "utf8") > MAX_SOURCE) {
      throw new Error(`fuente inválida o >4 KiB en caso ${index}`);
    }
    try {
      const host = engine === "walk" ? new Interpreter() : new LuaHost();
      host.maxSteps = MAX_STEPS;
      host.maxMillis = MAX_MILLIS;
      let outputBytes = 0;
      const writeOutput = host.writeOutput.bind(host);
      host.writeOutput = (text, stream) => {
        outputBytes += Buffer.byteLength(text, "latin1");
        if (outputBytes > MAX_OUTPUT) throw new Error("salida Lua excedió 8 KiB");
        writeOutput(text, stream);
      };

      if (engine === "walk") {
        host.loadChunk(source, `=(fuzz-lua-${index})`);
      } else {
        const js = transpile(source, { chunkName: `fuzz-lua-${index}`, dynamicCompile: true })
          .replace("export function main(", "function main(");
        const main = vm.compileFunction(`${js}\nreturn main;`, [], { filename: `fuzz-lua-${index}` })();
        host.currentSource = `=(fuzz-lua-${index})`;
        main(host, []);
      }

      const output = fromBytes(host.out.join(""));
      if (Buffer.byteLength(output, "utf8") > MAX_OUTPUT) throw new Error("salida >8 KiB");
      outputs.push(output);
    } catch (error) {
      throw new Error(`caso ${index}\n${source}\n${error?.message ?? String(error)}`);
    }
  }
  process.stdout.write(JSON.stringify(outputs));
}

function argumentos(argv) {
  const values = new Map();
  for (const arg of argv) {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (!match) throw new Error(`opción no válida: ${arg}`);
    values.set(match[1], match[2]);
  }
  return values;
}

function ejecutarFuzz(opciones) {
  exigirLímiteDeConcatenación();
  const seedText = opciones.get("seed") ?? "0x5E1570A5";
  const seed = Number(seedText);
  const count = Number(opciones.get("count") ?? 100);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) throw new Error(`semilla inválida: ${seedText}`);
  if (!Number.isInteger(count) || count < FAMILIAS.length * 5 || count > 10_000) {
    throw new Error(`count debe estar entre ${FAMILIAS.length * 5} y 10000`);
  }

  const luaCandidates = [
    process.env.LUA_BIN,
    "/usr/bin/lua5.4",
    path.join(os.homedir(), ".cache/lua/lua-5.4.7/src/lua"),
  ].filter(Boolean);
  const lua = luaCandidates.find((candidate) => fs.existsSync(candidate));
  if (!lua) throw new Error("falta Lua 5.4; define LUA_BIN=/usr/bin/lua5.4");
  const version = spawnSync(lua, ["-v"], { encoding: "utf8", timeout: 1000, maxBuffer: 1024 });
  const versionText = `${version.stdout ?? ""}${version.stderr ?? ""}`;
  if (version.status !== 0 || !/Lua 5\.4(?:\.|\s)/.test(versionText)) {
    throw new Error(`${lua} no es un binario Lua 5.4: ${versionText.trim()}`);
  }

  const deadline = Date.now() + TOTAL_MILLIS;
  const familyCounts = Object.fromEntries(FAMILIAS.map((family) => [family, 0]));
  const cases = [];
  const run = (command, args, source, timeout = MAX_MILLIS, maxBuffer = MAX_OUTPUT) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("se agotaron los 60 s del corpus");
    return proceso(
      command,
      args,
      source,
      Math.min(timeout, remaining),
      { ...process.env, LUA_INIT: "" },
      maxBuffer,
      maxBuffer,
    );
  };

  for (let index = 0; index < count; index++) {
    const { family, source } = genera(seed, index);
    familyCounts[family]++;
    if (Buffer.byteLength(source, "utf8") > MAX_SOURCE) throw new Error(`fuente >4 KiB en caso ${index}`);
    if ((source.match(/\bprint\s*\(/g) ?? []).length !== 1) {
      throw new Error(`el caso ${index} no tiene exactamente un print final`);
    }

    cases.push({ family, source });
  }

  const expected = [];
  for (let index = 0; index < cases.length; index++) {
    const { source, family } = cases[index];
    try {
      expected.push(run(lua, ["-"], source));
    } catch (error) {
      throw new Error(`fuzz Lua falló: seed=${seed} index=${index} family=${family}\n${source}\n${error.message}`);
    }
  }

  const workers = {};
  for (const engine of ["walk", "emit"]) {
    try {
      const result = run(
        process.execPath,
        [script, `--worker=${engine}`],
        JSON.stringify(cases.map(({ source }) => source)),
        TOTAL_MILLIS,
        MAX_BATCH_OUTPUT,
      );
      const outputs = JSON.parse(result);
      if (!Array.isArray(outputs) || outputs.length !== count || outputs.some((out) => typeof out !== "string")) {
        throw new Error(`respuesta de worker ${engine} mal formada`);
      }
      workers[engine] = outputs;
    } catch (error) {
      throw new Error(`worker ${engine} falló: seed=${seed}\n${error.message}`);
    }
  }

  for (let index = 0; index < cases.length; index++) {
    const { source, family } = cases[index];
    const walk = workers.walk[index];
    const emitted = workers.emit[index];
    if (walk !== expected[index] || emitted !== expected[index]) {
      throw new Error(
        `fuzz Lua falló: seed=${seed} index=${index} family=${family}\n${source}\n` +
          `Lua 5.4: ${JSON.stringify(expected[index])}\nwalk-AST: ${JSON.stringify(walk)}\nemisor: ${JSON.stringify(emitted)}`,
      );
    }
  }

  for (const family of FAMILIAS) {
    if (familyCounts[family] < 5) throw new Error(`cobertura insuficiente en ${family}: ${familyCounts[family]}`);
  }
  console.log(
    `Fuzz Lua 5.4: ${count} programas, semilla 0x${seed.toString(16).padStart(8, "0")}; ` +
      FAMILIAS.map((family) => `${family}=${familyCounts[family]}`).join(", ") + "; tres motores idénticos",
  );
}

const workerOption = process.argv.find((arg) => arg.startsWith("--worker="));
try {
  if (workerOption) {
    await worker(workerOption.slice("--worker=".length));
  } else {
    ejecutarFuzz(argumentos(process.argv.slice(2)));
  }
} catch (error) {
  process.stderr.write(`${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
}