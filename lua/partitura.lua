--[[
  La partitura del guqin.

  Tres piezas cortas para tocar con las cuerdas al aire. Cada nota es un botón
  como los del instrumento, con su WAV en `data-nota`: pulsarla en la partitura
  suena igual que pulsar la cuerda, y sin los programas de la página queda
  `disabled` (se lee, no suena).

  El "sígueme" es puro CSS:
  · el botón que se pulsa conserva el foco (`:focus`) y por eso brilla,
    tanto si se pulsa en la partitura como en el guqin;
  · la nota siguiente late: en la partitura es la hermana inmediata del
    botón con foco (`.sn:focus + .sn`), y cuando quien toca es el guqin
    son repeticiones que genera Lua nota por nota
    (`body:has(.qs-S:focus) .o-k + .sn`);
  · la cola que aún no toca se atenúa con `.sn:focus ~ .sn`;
  · en el instrumento late el punto exacto donde va la siguiente nota, para
    que la mano sepa dónde ir sin leer;
  · al terminar la pieza, el punto final (`fin`) se enciende.
]]

local qin = dofile("qin.lua")
local client = dofile("client.lua")

local partitura = {}

-- El color de cada cuerda según su altura dentro de la escala de la página:
-- la2..la3 son los cinco niveles --p1..--p5; sol2 va con el grave y re3 se
-- mezcla entre do y mi, que es donde cae.
local COLORS = {
  "var(--p1)",                                    -- 1 sol2
  "var(--p1)",                                    -- 2 la2
  "var(--p2)",                                    -- 3 do3
  "color-mix(in srgb, var(--p2) 55%, var(--p3))", -- 4 re3, entre do y mi
  "var(--p3)",                                    -- 5 mi3
  "var(--p4)",                                    -- 6 sol3
  "var(--p5)",                                    -- 7 la3
}

--[[
  Las piezas. Cada nota es una cuerda al aire (`s`) y el punto donde mejor
  suena en esa frase (`p`; 4, el centro, si no se dice). El punto no cambia
  la altura, cambia el color del sonido: cerca del puente brilla y corto,
  hacia el centro redondo y largo.
]]
partitura.pieces = {
  {
    id = "escalera",
    name = "La escalera",
    text = "Nueve notas de ida y vuelta por la misma escalera del gráfico de arriba. Empieza por la izquierda; el centro de cada cuerda suena redondo y largo.",
    notes = {
      { s = 2 }, { s = 3 }, { s = 5 }, { s = 6 },
      { s = 7, p = 5 },
      { s = 6 }, { s = 5 },
      { s = 3, p = 3 },
      { s = 2, p = 2 },
    },
  },
  {
    id = "niebla",
    name = "Niebla en el río",
    text = "Catorce notas que se mecen. Aquí entra la cuerda más grave, sol2: en el centro suena larga y honda, como el fondo del río.",
    notes = {
      { s = 2 }, { s = 3 }, { s = 5 }, { s = 6 },
      { s = 5, p = 3 }, { s = 3, p = 3 }, { s = 2, p = 3 }, { s = 1, p = 3 },
      { s = 2 }, { s = 3 }, { s = 5 },
      { s = 3, p = 3 }, { s = 2, p = 2 }, { s = 1, p = 2 },
    },
  },
  {
    id = "ronda",
    name = "Ronda del grillo",
    text = "Dieciséis notas con más salto y más brillo: las notas altas van junto al puente, cortas y claras, como un grillo al anochecer.",
    notes = {
      { s = 7, p = 6 }, { s = 6, p = 5 }, { s = 5, p = 5 }, { s = 6, p = 4 },
      { s = 7, p = 5 }, { s = 7, p = 6 }, { s = 6, p = 4 }, { s = 5, p = 4 },
      { s = 3, p = 3 }, { s = 5, p = 4 }, { s = 6, p = 4 }, { s = 7, p = 5 },
      { s = 6, p = 4 }, { s = 5, p = 3 }, { s = 3, p = 3 }, { s = 2, p = 2 },
    },
  },
}

local function esc(s)
  local out = tostring(s)
  out = string.gsub(out, "&", "&amp;")
  out = string.gsub(out, "<", "&lt;")
  out = string.gsub(out, ">", "&gt;")
  out = string.gsub(out, '"', "&quot;")
  return out
end

-- ---------- el HTML ----------

--[[
  El mando de reproducción sólo se dibuja si los programas de la página están
  servidos: sin ellos el botón sería un adorno mudo. Ver `lua/client.lua`.
]]
local function mando(piece)
  if not client.enabled() then return "" end
  return string.format(
    ' <button type="button" class="pplay" data-pieza="%s" data-nombre="%s" aria-label="Reproducir %s de principio a fin">Sonar</button>',
    esc(piece.id), esc(piece.name), esc(piece.name))
end

function partitura.render()
  local out = { '<div class="partitura">' }

  -- El selector: un radio por pieza, como las respuestas de la práctica.
  -- Elegir pieza es entrar en modo práctica: solo se ve la elegida.
  out[#out + 1] = '<div class="ptabs" role="radiogroup" aria-label="Elegir pieza para practicar">'
  for i, piece in ipairs(partitura.pieces) do
    out[#out + 1] = string.format(
      '<label class="ptab"><input type="radio" name="pieza" value="%d"%s>' ..
      '<span>%s</span></label>',
      i, i == 1 and ' checked' or "", esc(piece.name))
  end
  out[#out + 1] = '</div>'

  for i, piece in ipairs(partitura.pieces) do
    local chips = {}
    for k, note in ipairs(piece.notes) do
      local s = note.s
      local p = note.p or 4
      local info = qin.strings[s]
      local marks = {}
      for j = 1, qin.spots do
        marks[#marks + 1] = string.format('<i%s></i>', j == p and ' class="on"' or "")
      end
      chips[#chips + 1] = string.format(
        '<button type="button" class="sn n%d o%d" style="--c:%s" data-nota="audio/qin-%d-%d.wav"%s aria-label="Nota %s, cuerda %d, punto %d de %d">' ..
        '<i class="sn-bar" aria-hidden="true"></i>' ..
        '<span class="sn-name">%s</span>' ..
        '<span class="sn-pts" aria-hidden="true">%s</span></button>',
        s, k, COLORS[s], s, p, client.enabled() and "" or " disabled",
        esc(info.name), s, p, qin.spots, esc(info.name), table.concat(marks, ""))
    end
    -- El punto final: se enciende cuando la última nota suena.
    chips[#chips + 1] = '<span class="fin" aria-hidden="true"></span>'

    out[#out + 1] = string.format(
      '<div class="piece-block piece-%s">' ..
      '<div class="piece-head"><h4>%s</h4><p>%s</p>%s</div>' ..
      '<div class="score" role="group" aria-label="Partitura: %s">%s</div>' ..
      '</div>',
      esc(piece.id), esc(piece.name), esc(piece.text), mando(piece),
      esc(piece.name), table.concat(chips, ""))
  end

  out[#out + 1] = '</div>'
  return table.concat(out, "\n")
end

-- ---------- el CSS ----------

--[[
  El estilo de una nota sonada, compartido por el `:focus` de la partitura y
  por las reglas que genera Lua para el guqin.
]]
local PLAYED = 'transform:translateY(-3px);border-color:var(--c);' ..
  'box-shadow:0 0 0 2px var(--c),0 10px 18px -12px var(--c);'

local function cssPlayed(sel)
  return sel .. " {" .. PLAYED .. "}"
end

-- El punto del guqin donde toca la siguiente nota, latiendo.
local function cssHint(sel)
  return sel .. " { background:var(--qin-dot-hot);" ..
    "animation:qinHint 1.3s ease-in-out infinite; }"
end

function partitura.css()
  local css = {}

  css[#css + 1] = [==[
/* ---------- partitura ---------- */

.partitura { margin-top: 16px; display: grid; gap: 10px; }

/* El selector de piezas: igual que las respuestas de la práctica. Elegir
   pieza es entrar en modo práctica: solo se ve la elegida. */
.ptabs { display: flex; gap: 8px; flex-wrap: wrap; }
.ptab {
  position: relative;
  cursor: pointer;
  border: 1px solid var(--rule-strong);
  background: var(--surface);
  border-radius: 6px;
  padding: 8px 16px;
  font-size: 15px;
  font-family: var(--display);
  font-weight: 500;
  letter-spacing: -.01em;
  transition: background 130ms ease, border-color 130ms ease, color 130ms ease;
}
.ptab:hover { border-color: var(--ink-2); }
.ptab input {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  cursor: pointer;
}
.ptab:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.ptab:has(input:checked) {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--paper);
}

/* Tocar no es leer: nada de selección de texto en el instrumento ni en las
   fichas, que arrastrar el dedo o el ratón no subraye el párrafo de al lado. */
.qin, .qin-keys, .qin-hit, .qin-dot,
.score, .sn, .fin, .ptab {
  user-select: none;
  -webkit-user-select: none;
}

/* Las zonas del guqin y las notas son botones dentro de un dibujo: sin esto,
   presionar y arrastrar de una cuerda a otra selecciona texto o abre el menú
   contextual en móvil en vez de dejar tocar. */
.qin-hit, .sn {
  -webkit-user-drag: none;
  -webkit-touch-callout: none;
}

.piece-block {
  display: none;
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: 10px;
  box-shadow: var(--shadow);
  padding: 14px 14px 10px;
  /* Item de un grid: sin esto el bloque crece hasta el ancho de la tira de
     notas y el desplazamiento horizontal no llega nunca. */
  min-width: 0;
}
/* La pieza elegida se ve: una regla por pieza la genera Lua. */
.piece-head { display: flex; align-items: baseline; gap: 6px 14px; flex-wrap: wrap; }
.piece-head h4 {
  font-family: var(--display);
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -.01em;
}
.piece-head p { margin: 0; font-size: 13px; color: var(--muted); max-width: 58ch; }

.score {
  display: flex;
  align-items: stretch;
  gap: 5px;
  margin-top: 10px;
  padding: 6px 4px 8px;
  overflow-x: auto;
  scrollbar-width: thin;
  scroll-padding-left: 6px;
}

/* Cada nota: una ficha con su color, su nombre y el punto donde suena mejor. */
.sn {
  flex: 0 0 auto;
  display: grid;
  justify-items: center;
  gap: 4px;
  min-width: 46px;
  padding: 8px 9px 7px;
  border: 1px solid var(--rule);
  border-radius: 8px;
  background: var(--paper);
  color: var(--ink);
  /* Es un <button>: mismo reset que las zonas del guqin. */
  appearance: none;
  font: inherit;
  cursor: pointer;
  text-decoration: none;
  scroll-snap-align: start;
  -webkit-tap-highlight-color: transparent;
  transition: transform .16s ease, box-shadow .22s ease,
    border-color .22s ease, opacity .3s ease;
}
.sn-bar { width: 100%; height: 3px; border-radius: 2px; background: var(--c); }
.sn-name {
  font-family: var(--display);
  font-size: 14px;
  font-weight: 500;
  line-height: 1;
  letter-spacing: -.01em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.sn-pts { display: flex; gap: 2px; }
.sn-pts i { width: 5px; height: 5px; border-radius: 1.5px; background: var(--rule-strong); }
.sn-pts i.on { background: var(--c); }

.sn:disabled, .qin-hit:disabled { cursor: default; }

.sn:hover { border-color: var(--rule-strong); }
.sn:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

/* La cola que aún no toca: atenuada hasta que llegue su turno. */
.sn:focus ~ .sn { opacity: .35; }

/* La nota que suena: se levanta y brilla con su color. */
.sn:focus, .sn:active {
  animation: snPop .32s ease-out;
}
@keyframes snPop {
  0% { transform: translateY(0) scale(.94); }
  60% { transform: translateY(-4px) scale(1.05); }
  100% { transform: translateY(-3px) scale(1); }
}
.sn:focus {
  transform: translateY(-3px);
  border-color: var(--c);
  box-shadow: 0 0 0 2px var(--c), 0 10px 18px -12px var(--c);
}

/* La siguiente late para decirte por dónde vas. Va después del apagado, así
   que gana: la nota que sigue nunca se ve apagada. Y dentro de la ficha,
   la marca del punto a pulsar parpadea: ese es el movimiento que toca. */
.sn:focus + .sn {
  opacity: 1;
  animation: snNext 1.3s ease-in-out infinite;
}
.sn:focus + .sn .sn-pts i.on {
  animation: snMark 1.3s ease-in-out infinite;
}
@keyframes snNext {
  0%, 100% { border-color: var(--rule-strong); box-shadow: 0 0 0 0 transparent; }
  50% { border-color: var(--c); box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 40%, transparent); }
}
@keyframes snMark {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.9); opacity: .55; }
}
.sn-pts i.on { transition: none; }

/* El punto final: se enciende al completar la pieza. */
.fin {
  flex: 0 0 auto;
  align-self: center;
  width: 9px;
  height: 9px;
  margin: 0 6px;
  border-radius: 50%;
  background: var(--rule-strong);
  transition: transform .3s ease, background .3s ease, box-shadow .3s ease;
}
.sn:focus + .fin {
  background: var(--p5);
  transform: scale(1.7);
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--p5) 35%, transparent);
}


/* El guqin ilumina la cuerda que suena. */
.qin:has(.qin-hit.qs1:is(:hover, :focus)) .qstr.qs1,
.qin:has(.qin-hit.qs2:is(:hover, :focus)) .qstr.qs2,
.qin:has(.qin-hit.qs3:is(:hover, :focus)) .qstr.qs3,
.qin:has(.qin-hit.qs4:is(:hover, :focus)) .qstr.qs4,
.qin:has(.qin-hit.qs5:is(:hover, :focus)) .qstr.qs5,
.qin:has(.qin-hit.qs6:is(:hover, :focus)) .qstr.qs6,
.qin:has(.qin-hit.qs7:is(:hover, :focus)) .qstr.qs7 {
  filter: brightness(1.45) drop-shadow(0 0 2.5px var(--qin-glow));
}

/* El punto del guqin que acabas de pulsar se queda encendido, y al pulsar
   lanza una onda. */
.qin-hit:focus .qin-dot {
  background: var(--qin-dot-hot);
  box-shadow: 0 0 0 7px var(--qin-glow);
  transform: scale(1.22);
}
.qin-hit:focus { animation: qinRipple .45s ease-out; }
@keyframes qinRipple {
  0% { box-shadow: 0 0 0 0 var(--qin-glow); }
  100% { box-shadow: 0 0 0 14px transparent; }
}
@keyframes qinHint {
  0%, 100% { box-shadow: 0 0 0 0 var(--qin-glow); transform: scale(1); }
  50% { box-shadow: 0 0 0 8px var(--qin-glow); transform: scale(1.25); }
}
]==]

  -- Notas que aparecen en alguna pieza: al pulsar su cuerda en el guqin
  -- brillan todas sus notas en las partituras, y tocar la nota en la
  -- partitura señala su punto en el instrumento.
  local seen = {}
  for _, piece in ipairs(partitura.pieces) do
    for _, note in ipairs(piece.notes) do
      local s = note.s
      if not seen[s] then
        seen[s] = true
        css[#css + 1] = cssPlayed(string.format(
          "body:has(.qs%d:focus) .sn.n%d", s, s))
        css[#css + 1] = cssHint(string.format(
          "body:has(.sn.n%d:focus) .qin-hit.qs%d .qin-dot", s, s))
      end
    end
  end

  -- Por cada nota de cada pieza: al pulsar su cuerda en el guqin, late la
  -- nota que sigue en esa posición (el guqin no sabe qué repetición tocas,
  -- así que cada repetición empuja a su siguiente).
  for _, piece in ipairs(partitura.pieces) do
    local byNote = {}
    for k, note in ipairs(piece.notes) do
      byNote[note.s] = byNote[note.s] or {}
      byNote[note.s][#byNote[note.s] + 1] = k
    end
    local pid = esc(piece.id)
    for s, occs in pairs(byNote) do
      local sel = {}
      local mark = {}
      for _, k in ipairs(occs) do
        sel[#sel + 1] = string.format(
          "body:has(.qs%d:focus) .piece-%s .o%d + .sn", s, pid, k)
        mark[#mark + 1] = string.format(
          "body:has(.qs%d:focus) .piece-%s .o%d + .sn .sn-pts i.on", s, pid, k)
      end
      css[#css + 1] = table.concat(sel, ",") ..
        " { opacity:1; animation:snNext 1.3s ease-in-out infinite; }"
      css[#css + 1] = table.concat(mark, ",") ..
        " { animation:snMark 1.3s ease-in-out infinite; }"
    end
  end

  -- Pares de notas seguidas: al sonar la primera, el punto de la siguiente
  -- late en el instrumento. Desde el guqin (una sola regla por par) y desde
  -- la partitura (por repetición, que sabe la posición exacta).
  local pairsDone = {}
  for _, piece in ipairs(partitura.pieces) do
    for k, note in ipairs(piece.notes) do
      local nxt = piece.notes[k + 1]
      if nxt then
        local p2 = nxt.p or 4
        local key = note.s .. ">" .. nxt.s .. ":" .. p2
        if not pairsDone[key] then
          pairsDone[key] = true
          css[#css + 1] = cssHint(string.format(
            "body:has(.qs%d:focus) .qin-hit.qs%d.qp%d .qin-dot",
            note.s, nxt.s, p2))
        end
        css[#css + 1] = cssHint(string.format(
          "body:has(.sn.o%d:focus) .qin-hit.qs%d.qp%d .qin-dot",
          k, nxt.s, p2))
      end
    end
  end

  -- El selector: la pieza elegida se ve, su primera nota invita y en el
  -- instrumento late el punto de esa primera nota. Un radio por pieza, el
  -- primero marcado de fábrica.
  for i, piece in ipairs(partitura.pieces) do
    local pid = esc(piece.id)
    -- El espacio inicial importa: estas reglas se concatenan detrás de
    -- body:not(...) y sin él .partitura quedaría pegada como clase de body.
    local radio = string.format(
      " .partitura:has(input[value='%d']:checked) .piece-%s", i, pid)
    css[#css + 1] = radio .. " { display: block; }"
    -- Solo el foco de notas silencia la invitación: si lo silenciara
    -- cualquier foco, elegir pieza dejaría el radio con foco y la primera
    -- nota no saludaría nunca.
    css[#css + 1] = string.format(
      "body:not(:has(.sn:focus)):not(:has(.qin-hit:focus))%s .score .o1" ..
      " { animation:snNext 2.2s ease-in-out infinite; }", radio)
    local first = piece.notes[1]
    -- La guía del instrumento cuelga del body: el guqin no está dentro de
    -- .partitura, y un ancestro equivocado no pega nunca.
    css[#css + 1] = cssHint(string.format(
      "body:not(:has(.sn:focus)):not(:has(.qin-hit:focus)):" ..
      "has(input[value='%d']:checked) .qin-hit.qs%d.qp%d .qin-dot",
      i, first.s, first.p or 4))
  end

  return table.concat(css, "\n")
end

return partitura
