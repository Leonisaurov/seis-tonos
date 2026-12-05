--[[
  Cómo entra JavaScript en la página resultante, y cómo no.

  La premisa del proyecto no cambia: todo lo que se escribe es Lua. Lo que se
  permite es que la *página* lleve JavaScript, siempre que ese JavaScript no lo
  haya escrito nadie a mano, sino `scripts/build-client.mjs` al traducir los
  programas de `client/*.lua` (ver `src/emit.ts`). En el navegador corre JS
  generado a partir de Lua, y el puente de DOM (`src/domLib.ts`) es lo único
  que ese código puede llamar.

  Esta consulta es la llave: las secciones de la página preguntan
  `client.enabled()` antes de ofrecer un mando que sólo funciona con
  JavaScript, y `client.head()` es el único sitio del documento que emite una
  etiqueta `<script>`.

  Se apaga sola en dos casos:
  · si no existe `lua/runtime.lua` (nadie ejecutó el traductor), y
  · si el entorno pide `SEIS_TONOS_STATIC=1`, que es como se exporta a GitHub
    Pages: allí la página vuelve a ser HTML y CSS, sin una línea de JavaScript.
]]

local client = {}

local build = nil
local ok, r = pcall(dofile, "runtime.lua")
if ok and type(r) == "table" and type(r.entry) == "string" then build = r end

--[[
  El paquete traducido, o nil si no hay. `bytes` y `hash` sirven para el pie de
  página y para el caché; el hash cambia solo si cambia lo que se sirve. Es UN
  archivo (`requests = 1`): los módulos que anuncia `lua/runtime.lua` van
  enlazados dentro, así que la página no hace ninguna otra petición de JavaScript.
]]
function client.build()
  return build
end

function client.enabled()
  if build == nil then return false end
  if os.getenv("SEIS_TONOS_STATIC") == "1" then return false end
  return true
end

-- El enlace del mando de reproducción: la única etiqueta `<script>` del documento.
-- Un solo archivo, y con `defer`: antes lo garantizaba `type="module"`, que
-- difiere su ejecución. Como el paquete va enlazado (scripts/bundle.mjs) ya no
-- hace falta ser módulo, pero sí pedir que corra con el documento leído; si no,
-- los programas buscarían elementos que todavía no existen. El `?v=` es el hash
-- del bundle: cachea el paquete entero con una sola consulta.
function client.head()
  if not client.enabled() then return "" end
  return string.format('<script src="%s?v=%s" defer></script>', build.entry, build.hash)
end

--[[
  Estilos que sólo tienen sentido con los programas de Lua en la página: el
  punto que vibra al sonar (lo marca `client/barrido.lua`) y el botón de
  reproducir. Van aquí y no en el CSS base para que la versión estática no
  cargue reglas que nunca se aplican.
]]
function client.css()
  if not client.enabled() then return "" end
  local base = [==[
/* ---------- lo que sólo existe con los programas de Lua en la página ---------- */

/* Cruzar una cuerda con el dedo: la zona que suena vibra. Sin JavaScript esta
   clase no se pone nunca, así que la regla no cuesta nada. */
.qin-hit { touch-action: none; }
.qin-hit.sonando .qin-dot {
  background: var(--qin-dot-hot);
  transform: scale(1.5);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--qin-dot-hot) 30%, transparent);
}
.qin-hit.sonando { transition: none; }

/* El mando de cada pieza, con el mismo aire que los selectores de pieza. */
.pplay {
  border: 1px solid var(--rule-strong);
  background: var(--surface);
  color: var(--ink);
  border-radius: 6px;
  /* El mismo alto que `.rplay`: un mando que se pulsa con el dedo no debería
     medir 28 px. */
  padding: 7px 16px;
  min-height: 32px;
  font: 500 14px/1.2 var(--display);
  letter-spacing: -.01em;
  cursor: pointer;
  transition: background 130ms ease, border-color 130ms ease, color 130ms ease;
}
.pplay:hover { border-color: var(--ink-2); }
.pplay:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.pplay.playing { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.pplay:disabled { opacity: .5; cursor: default; }

/* Si los programas no arrancan, `src/boot.ts` marca el documento y deja un aviso
   que no se puede confundir con el pie. */
.aviso-programas {
  margin: 8px 0 0;
  padding: 8px 12px;
  border-left: 3px solid var(--p5);
  background: color-mix(in srgb, var(--p5) 10%, transparent);
  font-size: 14px;
  color: var(--ink);
}

/* El tablero que cae: sus reglas viven en lua/ritmo.lua (`cssJuego`), al lado de la
   parte quieta, porque son la misma idea partida en dos. Se añaden aquí abajo. */

/* El aviso de las teclas: lo escribe client/teclas.lua al pulsar. */
.qin-tip { margin: 6px 0 0; font-size: 13px; color: var(--muted); }
.qin-estado {
  font: 500 13px/1 ui-monospace, monospace;
  color: var(--ink-2);
  min-width: 3.5em;
}
]==]
  -- El juego: Lua del tablero y Lua del programa, unidas en el mismo punto de
  -- escape. Todo lo de `cssJuego` requiere `client.enabled()`, igual que esto.
  local ritmo = dofile("ritmo.lua")
  return base .. "\n" .. ritmo.cssJuego()
end

--[[
  Lo que hay que contar del paquete: se usa en el pie de página, para que quien
  lea el código fuente vea de dónde sale el JavaScript y cuánto pesa. Es un solo
  archivo: `bytes` es crudo y `gzip` comprimido, que es lo que viaja de verdad.
]]
function client.summary()
  if not client.enabled() then
    return "Sin JavaScript en la página: HTML y CSS generados por Lua."
  end
  local nombres = {}
  for _, name in ipairs(build.programs) do nombres[#nombres + 1] = name end
  return string.format(
    "Los programas de la página también están escritos en Lua (%s) y traducidos a JavaScript " ..
      "por scripts/build-client.mjs: un solo archivo de %s KiB (%s KiB con gzip).",
    table.concat(nombres, ", "),
    string.format("%.1f", build.bytes / 1024),
    string.format("%.1f", (build.gzip or 0) / 1024)
  )
end

return client
