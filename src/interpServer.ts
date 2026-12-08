import { analizarCesiones } from "./emitYield.ts";
import { Interpreter as WalkInterpreter } from "./interp.ts";
import { LuaError, fromBytes, toBytes } from "./lexer.ts";
import type { LuaConsole, LuaHostOptions } from "./luaHost.ts";
import type { LuaFunction, LuaValue } from "./luaValues.ts";
import type { Gen } from "./luaHost.ts";

export class Interpreter extends WalkInterpreter {
  constructor(options: LuaHostOptions = {}) {
    super(options);
  }

  override compile(source: string, chunkName = "=(load)", environment: LuaValue = this.globals): LuaFunction {
    const fn = super.compile(source, chunkName, environment);
    if (source.includes("task")) {
      for (const child of analizarCesiones(fn.body ?? []).taskables) this.taskableFunctions.add(child);
    }
    return fn;
  }

  *runChunk(source: string, chunkName = "=(chunk)"): Gen<LuaValue[]> {
    const fn = this.compile(source, chunkName);
    this.beginRun();
    return yield* this.apply(fn, []);
  }

  callGlobal(name: string, args: LuaValue[] = []): string {
    const fn = this.globals.rawget(name);
    if (fn === null) throw new LuaError(`the Lua program never defined ${name}`);
    const result = this.callValue(fn, args);
    return result.length ? this.toStr(result[0]) : "";
  }

  hasGlobal(name: string): boolean {
    return this.globals.rawget(name) !== null;
  }
}

export { LuaError, LuaHost, LuaExit } from "./luaHost.ts";
export { LuaTable, LuaThread, Scope } from "./luaValues.ts";
export type { LuaValue, LuaFunction, ThreadStatus } from "./luaValues.ts";
export type { Gen, LuaConsole } from "./luaHost.ts";

/** Consola síncrona para procesos Node: `print`/`io.write` van a stdout/stderr. */
export function createNodeConsole(): LuaConsole {
  type NodeProcess = {
    stdout: { write(text: string): void };
    stderr: { write(text: string): void };
    getBuiltinModule(name: string): unknown;
  };
  type NodeFs = {
    readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number;
  };
  const proc = (globalThis as typeof globalThis & { process?: NodeProcess }).process;
  if (!proc) throw new LuaError("createNodeConsole requiere Node.js");
  const readSync = (proc.getBuiltinModule("fs") as NodeFs).readSync;
  const buffer = new Uint8Array(1024);
  const decoder = new TextDecoder();
  let pending = "";
  let eof = false;
  return {
    write(text, stream) {
      (stream === "stderr" ? proc.stderr : proc.stdout).write(fromBytes(text));
    },
    readLine(prompt) {
      if (prompt) proc.stderr.write(fromBytes(prompt));
      while (true) {
        const end = pending.indexOf("\n");
        if (end >= 0) {
          const line = pending.slice(0, end).replace(/\r$/, "");
          pending = pending.slice(end + 1);
          return toBytes(line);
        }
        if (eof) {
          if (!pending) return null;
          const line = pending.replace(/\r$/, "");
          pending = "";
          return toBytes(line);
        }
        const length = readSync(0, buffer, 0, buffer.length, null);
        if (length === 0) {
          pending += decoder.decode();
          eof = true;
        } else {
          pending += decoder.decode(buffer.subarray(0, length), { stream: true });
        }
      }
    },
    readAll() {
      while (!eof) {
        const length = readSync(0, buffer, 0, buffer.length, null);
        if (length === 0) {
          pending += decoder.decode();
          eof = true;
        } else {
          pending += decoder.decode(buffer.subarray(0, length), { stream: true });
        }
      }
      const contents = pending;
      pending = "";
      return toBytes(contents);
    },
  };
}