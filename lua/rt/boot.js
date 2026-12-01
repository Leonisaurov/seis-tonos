/**
 * Arranque de la página en el navegador.
 *
 * Crea el mundo de valores (`LuaHost`), instala el puente de DOM y ejecuta los
 * programas de `client/*.lua` ya traducidos a JavaScript por
 * `scripts/build-client.mjs`. Un programa que falla no arrastra a los demás:
 * el error se anota en `window.__lua` y se escribe en la consola, y la página
 * sigue valiendo lo que valía sin JavaScript.
 */

import { LuaHost } from "./luaHost.js?v=75ecaf6b5b";
import { installDom } from "./domLib.js?v=75ecaf6b5b";
import { fromBytes } from "./lexer.js?v=75ecaf6b5b";
                                               

                          
               
                                                  
 

                           
              
                     
                 
                                              
                
 

export function boot(programs           )           {
  const t0 = performance.now();
  const H = new LuaHost();
  H.currentSource = "página";
  try {
    installDom(H);
  } catch (err) {
    console.error("[lua] no se pudo instalar el puente de DOM:", err);
  }

  const errors                                      = [];
  for (const program of programs) {
    try {
      H.beginRun(4000);
      program.main(H, []);
    } catch (err) {
      const message = (err         )?.message ?? String(err);
      errors.push({ name: program.name, message });
      console.error(`[lua] el programa «${program.name}» falló: ${message}`);
    }
    // En la página no hay terminal: lo que Lua imprime va a la consola.
    if (H.out.length) {
      console.log(fromBytes(H.out.join("")));
      H.out = [];
    }
  }

  const info           = {
    ok: errors.length === 0,
    programs: programs.map((p) => p.name),
    millis: Math.round(performance.now() - t0),
    errors,
    host: H,
  };
  (globalThis                                  ).__lua = info;
  console.info(
    `[lua] ${programs.length} programa(s) de Lua traducido(s) a JS en ${info.millis} ms` +
      (errors.length ? `, ${errors.length} con error` : ""),
  );
  return info;
}
