/**
 * Arranque de la página en el navegador.
 *
 * Crea el mundo de valores (`Interpreter`), instala el puente de DOM y ejecuta
 * los programas de `client/*.lua` ya traducidos a JavaScript por
 * `scripts/build-client.mjs`. El intérprete también compila en ejecución los
 * chunks que reciben `load`, `loadfile` y `dofile`. Un programa que falla no
 * arrastra a los demás:
 * el error se anota en `window.__lua` y se escribe en la consola, y la página
 * sigue valiendo lo que valía sin JavaScript.
 */

import { LuaHost } from "./luaHost.ts";
import type { LuaConsole, LuaHostOptions } from "./luaHost.ts";
import { Interpreter } from "./interp.ts";
import { installDom } from "./domLib.ts";
import { fromBytes, toBytes } from "./lexer.ts";
import type { LuaValue } from "./luaValues.ts";

export interface Program {
  name: string;
  main: (H: LuaHost, args: LuaValue[]) => unknown;
}

export interface BootOptions {
  host?: LuaHostOptions;
}

export interface BootInfo {
  ok: boolean;
  programs: string[];
  millis: number;
  errors: { name: string; message: string }[];
  host: LuaHost;
}

export function boot(programs: Program[], options: BootOptions = {}): BootInfo {
  const t0 = performance.now();
  const hostConsole = { ...browserConsole(), ...options.host?.console };
  const H = new Interpreter({ ...options.host, console: hostConsole }, true);
  H.currentSource = "página";
  try {
    installDom(H);
  } catch (err) {
    console.error("[lua] no se pudo instalar el puente de DOM:", err);
  }

  const errors: { name: string; message: string }[] = [];
  for (const program of programs) {
    try {
      H.beginRun(4000);
      program.main(H, []);
    } catch (err) {
      const message = (err as Error)?.message ?? String(err);
      errors.push({ name: program.name, message });
      console.error(`[lua] el programa «${program.name}» falló: ${message}`);
    }
    H.out = [];
  }

  const info: BootInfo = {
    ok: errors.length === 0,
    programs: programs.map((p) => p.name),
    millis: Math.round(performance.now() - t0),
    errors,
    host: H,
  };
  (globalThis as unknown as { __lua: BootInfo }).__lua = info;
  if (errors.length) marcarFallo();
  console.info(
    `[lua] ${programs.length} programa(s) de Lua traducido(s) a JS en ${info.millis} ms` +
      (errors.length ? `, ${errors.length} con error` : ""),
  );
  return info;
}

function browserConsole(): LuaConsole {
  return {
    write(text, stream) {
      const target = stream === "stderr" ? globalThis.console.error : globalThis.console.log;
      target.call(globalThis.console, fromBytes(text));
    },
    readLine(prompt) {
      const ask = (globalThis as typeof globalThis & { prompt?: (message?: string) => string | null }).prompt;
      const line = ask?.(prompt) ?? null;
      return line === null ? null : toBytes(line);
    },
  };
}

/**
 * Un programa que falla no puede dejar mandos que parecen vivos. `client.enabled()`
 * sólo sabe que el paquete existe; si además falla al arrancar, los botones
 * «Sonar»/«Empezar» se quedan en la página sin hacer nada y la única huella es
 * la consola, que nadie abre. Se marca el documento y se deshabilitan los
 * mandos: la versión estática —que sí funciona— es la que se ve.
 */
function marcarFallo(): void {
  const doc = (globalThis as { document?: Document }).document;
  if (!doc?.documentElement) return;
  doc.documentElement.classList.add("sin-programas");
  for (const sel of [".pplay", ".rplay"]) {
    for (const el of doc.querySelectorAll<HTMLButtonElement>(sel)) el.disabled = true;
  }
  const aviso = doc.createElement("p");
  aviso.className = "aviso-programas";
  aviso.setAttribute("role", "status");
  aviso.textContent =
    "Los programas de la página no arrancaron en este navegador; la versión sin JavaScript sigue funcionando.";
  (doc.querySelector("footer") ?? doc.body)?.append(aviso);
}
