#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { transpile } from "../src/emit.ts";
import { fromBytes, toBytes } from "../src/lexer.ts";
import { LuaExit } from "../src/luaExit.ts";
import { bytesToString } from "../src/stdlib.ts";
import { NodeDynamicLuaHost } from "./lua-compiler.mjs";
import { installNodeCompat } from "./lua-node.mjs";
import { creaVfs } from "./lua-vfs.mjs";

function usage() {
  process.stdout.write(
    "Uso: node scripts/lua.mjs [--node] [--env=CLAVE ...] <archivo.lua> [argumentos...]\n" +
      "     node scripts/lua.mjs [--node] [--env=CLAVE ...] --eval <código Lua> [argumentos...]\n",
  );
}

function creaEntrada() {
  let buffer = Buffer.alloc(0);
  let eof = false;

  function leerMas() {
    if (eof) return;
    const bloque = Buffer.allocUnsafe(4096);
    const n = fs.readSync(0, bloque, 0, bloque.length, null);
    if (n === 0) {
      eof = true;
      return;
    }
    buffer = Buffer.concat([buffer, bloque.subarray(0, n)]);
  }

  return {
    readLine(prompt) {
      if (prompt) process.stdout.write(fromBytes(prompt));
      for (;;) {
        const fin = buffer.indexOf(0x0a);
        if (fin >= 0) {
          let linea = buffer.subarray(0, fin);
          buffer = buffer.subarray(fin + 1);
          if (linea.at(-1) === 0x0d) linea = linea.subarray(0, -1);
          return bytesToString(linea);
        }
        if (eof) {
          if (buffer.length === 0) return null;
          const linea = buffer;
          buffer = Buffer.alloc(0);
          return bytesToString(linea);
        }
        leerMas();
      }
    },
    readAll() {
      while (!eof) leerMas();
      if (buffer.length === 0) return null;
      const todo = buffer;
      buffer = Buffer.alloc(0);
      return bytesToString(todo);
    },
  };
}

async function main() {
  const argumentos = process.argv.slice(2);
  const clavesEntorno = new Set();
  let nodeCompat = false;
  while (argumentos[0] === "--node" || argumentos[0] === "--env" || argumentos[0]?.startsWith("--env=")) {
    const opcion = argumentos.shift();
    if (opcion === "--node") {
      nodeCompat = true;
      continue;
    }
    const clave = opcion === "--env" ? "" : opcion.slice(6);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(clave)) {
      process.stderr.write(`Clave de entorno no válida: ${clave || "(vacía)"}\n`);
      process.exitCode = 2;
      return;
    }
    clavesEntorno.add(clave);
  }
  if (argumentos.length === 0 || argumentos[0] === "--help" || argumentos[0] === "-h") {
    usage();
    return;
  }

  let codigo;
  let nombre;
  let argumentosLua;
  if (argumentos[0] === "--eval" || argumentos[0] === "-e") {
    if (argumentos.length < 2) {
      usage();
      process.exitCode = 2;
      return;
    }
    codigo = argumentos[1];
    nombre = "=(command line)";
    argumentosLua = argumentos.slice(2);
  } else {
    const archivo = path.resolve(argumentos[0]);
    try {
      codigo = fs.readFileSync(archivo, "utf8");
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
      return;
    }
    nombre = `@${argumentos[0]}`;
    argumentosLua = argumentos.slice(1);
  }

  const raiz = process.cwd();
  let vfs;
  let processCompat = null;
  try {
    vfs = creaVfs(raiz, fs, ".");
    const js = transpile(codigo, { chunkName: nombre, dynamicCompile: true });
    const url = `data:text/javascript;base64,${Buffer.from(js, "utf8").toString("base64")}`;
    const { main: ejecutar } = await import(url);
    const entrada = creaEntrada();
    const host = new NodeDynamicLuaHost({
      vfs,
      console: {
        write(texto, stream) {
          (stream === "stderr" ? process.stderr : process.stdout).write(fromBytes(texto));
        },
        readLine: entrada.readLine,
        readAll: entrada.readAll,
      },
    });
    for (const clave of clavesEntorno) {
      const valor = process.env[clave];
      if (valor !== undefined) host.env[clave] = valor;
    }
    host.currentSource = nombre;
    const arg = host.newTable();
    arg.rawset(0n, toBytes(argumentos[0]));
    for (let i = 0; i < argumentosLua.length; i++) arg.rawset(BigInt(i + 1), toBytes(argumentosLua[i]));
    host.globals.rawset("arg", arg);
    if (nodeCompat) {
      processCompat = installNodeCompat(host, {
        scriptName: nombre.startsWith("@") ? nombre.slice(1) : nombre,
        args: argumentosLua,
        cwd: raiz,
      });
    }
    host.beginRun();
    await ejecutar(host, argumentosLua.map(toBytes));
    const nodeExitCode = processCompat?.rawget("exitCode");
    if (nodeExitCode !== null && nodeExitCode !== undefined) {
      const code = typeof nodeExitCode === "bigint" ? Number(nodeExitCode) : nodeExitCode;
      if (typeof code !== "number" || !Number.isSafeInteger(code)) {
        throw new TypeError("process.exitCode requiere un entero seguro");
      }
      process.exitCode = code;
    }
  } catch (error) {
    if (error instanceof LuaExit) {
      process.exitCode = error.code;
    } else {
      process.stderr.write(`${error?.message ?? String(error)}\n`);
      process.exitCode = 1;
    }
  } finally {
    vfs?.close();
  }
}

await main();