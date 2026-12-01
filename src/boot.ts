/**
 * Arranque de la página en el navegador.
 *
 * Crea el mundo de valores (`LuaHost`), instala el puente de DOM y ejecuta los
 * programas de `client/*.lua` ya traducidos a JavaScript por
 * `scripts/build-client.mjs`. Un programa que falla no arrastra a los demás:
 * el error se anota en `window.__lua` y se escribe en la consola, y la página
 * sigue valiendo lo que valía sin JavaScript.
 */

import { LuaHost } from "./luaHost.ts";
import { installDom } from "./domLib.ts";
import { fromBytes } from "./lexer.ts";
import type { LuaValue } from "./luaValues.ts";

export interface Program {
  name: string;
  main: (H: LuaHost, args: LuaValue[]) => unknown;
}

export interface BootInfo {
  ok: boolean;
  programs: string[];
  millis: number;
  errors: { name: string; message: string }[];
  host: LuaHost;
}

export function boot(programs: Program[]): BootInfo {
  const t0 = performance.now();
  const H = new LuaHost();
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
    // En la página no hay terminal: lo que Lua imprime va a la consola.
    if (H.out.length) {
      console.log(fromBytes(H.out.join("")));
      H.out = [];
    }
  }

  const info: BootInfo = {
    ok: errors.length === 0,
    programs: programs.map((p) => p.name),
    millis: Math.round(performance.now() - t0),
    errors,
    host: H,
  };
  (globalThis as unknown as { __lua: BootInfo }).__lua = info;
  console.info(
    `[lua] ${programs.length} programa(s) de Lua traducido(s) a JS en ${info.millis} ms` +
      (errors.length ? `, ${errors.length} con error` : ""),
  );
  return info;
}
