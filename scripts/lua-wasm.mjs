#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import {
  MAX_MODULES,
  MAX_MODULE_BYTES,
  MAX_MODULE_NAME_LENGTH,
  MAX_SOURCE_BYTES,
  MAX_TOTAL_MODULE_BYTES,
  runWasmLua,
} from "./lua-wasm-node.mjs";

function usage() {
  process.stdout.write(
    "Uso: node scripts/lua-wasm.mjs [--timeout=ms] [--c-module=NOMBRE=ARCHIVO.so ...] archivo.lua [argumentos...]\n" +
      "     node scripts/lua-wasm.mjs [opciones] --eval <código Lua> [argumentos...]\n" +
      "     node scripts/lua-wasm.mjs --help\n",
  );
}

function luaString(value) {
  const bytes = Buffer.from(value, "utf8");
  return `"${Array.from(bytes, (byte) => `\\${String(byte).padStart(3, "0")}`).join("")}"`;
}

function addArgs(source, scriptName, args) {
  const fields = [`[0]=${luaString(scriptName)}`];
  for (let index = 0; index < args.length; index++) {
    fields.push(`[${index + 1}]=${luaString(args[index])}`);
  }
  const withoutShebang = source.replace(/^#![^\n]*(?:\n|$)/, "");
  return `arg={${fields.join(",")}}\n${withoutShebang}`;
}

function readBoundedFile(file, maxBytes, description) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new TypeError(`${description} debe ser un archivo regular`);
    if (stat.size > maxBytes) throw new RangeError(`${description} supera ${maxBytes} bytes`);

    const buffer = Buffer.allocUnsafe(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.byteLength) {
      const read = fs.readSync(fd, buffer, offset, buffer.byteLength - offset, null);
      if (read === 0) break;
      offset += read;
    }
    if (offset > maxBytes) throw new RangeError(`${description} supera ${maxBytes} bytes`);
    return Buffer.from(buffer.subarray(0, offset));
  } finally {
    fs.closeSync(fd);
  }
}

async function main() {
  const argumentsList = process.argv.slice(2);
  const modules = [];
  const moduleNames = new Set();
  let totalModuleBytes = 0;
  let timeoutMs = 5000;
  while (argumentsList[0]?.startsWith("--") || argumentsList[0] === "-e") {
    const option = argumentsList.shift();
    if (option === "--help") {
      usage();
      return;
    }
    if (option.startsWith("--timeout=")) {
      const value = option.slice("--timeout=".length);
      if (!/^\d+$/.test(value)) throw new TypeError(`timeout no válido: ${value}`);
      timeoutMs = Number(value);
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
        throw new RangeError("timeout debe estar entre 1 y 30000 ms");
      }
      continue;
    }
    if (option.startsWith("--c-module=")) {
      const spec = option.slice("--c-module=".length);
      const separator = spec.indexOf("=");
      if (separator <= 0 || separator === spec.length - 1) {
        throw new TypeError("--c-module requiere NOMBRE=ARCHIVO.so");
      }
      const name = spec.slice(0, separator);
      if (modules.length >= MAX_MODULES) throw new RangeError(`se admiten como máximo ${MAX_MODULES} módulos C`);
      if (name.length > MAX_MODULE_NAME_LENGTH) {
        throw new RangeError(`el nombre del módulo supera ${MAX_MODULE_NAME_LENGTH} caracteres`);
      }
      if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(name)) {
        throw new TypeError(`nombre de módulo C no válido: ${name}`);
      }
      if (moduleNames.has(name)) throw new TypeError(`módulo C duplicado: ${name}`);
      const file = path.resolve(spec.slice(separator + 1));
      const remaining = MAX_TOTAL_MODULE_BYTES - totalModuleBytes;
      const limit = Math.min(MAX_MODULE_BYTES, remaining);
      const description = remaining < MAX_MODULE_BYTES
        ? `los módulos C superan ${MAX_TOTAL_MODULE_BYTES} bytes en total`
        : `el módulo ${name}`;
      const bytes = readBoundedFile(file, limit, description);
      modules.push({ name, bytes });
      moduleNames.add(name);
      totalModuleBytes += bytes.byteLength;
      continue;
    }
    if (option === "--eval" || option === "-e") {
      if (argumentsList.length === 0) throw new TypeError("--eval requiere código Lua");
      const source = argumentsList.shift();
      if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) {
        throw new RangeError(`el código Lua supera ${MAX_SOURCE_BYTES} bytes`);
      }
      const result = await runWasmLua(addArgs(source, "=(command line)", argumentsList), { modules, timeoutMs });
      process.stdout.write(result.output);
      if (!result.ok) {
        process.stderr.write(`${result.error}\n`);
        process.exitCode = 1;
      }
      return;
    }
    throw new TypeError(`opción desconocida: ${option}`);
  }

  if (argumentsList.length === 0) {
    usage();
    process.exitCode = 2;
    return;
  }
  const file = path.resolve(argumentsList.shift());
  const source = readBoundedFile(file, MAX_SOURCE_BYTES, "el código Lua").toString("utf8");
  const result = await runWasmLua(addArgs(source, file, argumentsList), { modules, timeoutMs });
  process.stdout.write(result.output);
  if (!result.ok) {
    process.stderr.write(`${result.error}\n`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = error.name === "TimeoutError" ? 124 : 1;
});