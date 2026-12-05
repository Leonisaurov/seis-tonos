--[[
  El guqin, dibujado y tocable sin una línea de JavaScript.

  Cómo suena: cada punto de la cuerda es un enlace que navega su propio marco
  oculto a un WAV. El navegador reproduce ese WAV con su reproductor nativo, y
  por eso el sonido sale al pulsar, se pueden dejar varias cuerdas sonando y
  volver a pulsar la misma reinicia la nota.

  Hay dos maquetas, porque un instrumento alargado no se toca igual con ratón
  que con el pulgar: `wide` lo tumba en horizontal y `narrow` lo levanta en
  vertical, con las cuerdas de arriba abajo y puntos más grandes.

  La forma sigue a la del instrumento: cabeza algo más estrecha que el hombro,
  hombro ancho a un quinto del largo, cintura suave y cola afinada; las cuerdas
  convergen hacia la cola y las trece incrustaciones de los armónicos caen en
  las fracciones reales de la cuerda (1/8, 1/6, 1/5, 1/4, 1/3, 2/5, 1/2, 3/5,
  2/3, 3/4, 4/5, 5/6, 7/8), no repartidas a ojo.

  La geometría se calcula aquí, en Lua; el SVG solo dibuja y las zonas
  táctiles son HTML encima, porque un iframe no puede vivir dentro de un SVG.
]]

local qin = {}
local client = dofile("client.lua")

-- Las siete cuerdas al aire, de la más grave a la más aguda: la afinación
-- pentatónica del guqin repartida en dos octavas.
qin.strings = {
  { hz = 98, name = "sol2" },
  { hz = 110, name = "la2" },
  { hz = 131, name = "do3" },
  { hz = 147, name = "re3" },
  { hz = 165, name = "mi3" },
  { hz = 196, name = "sol3" },
  { hz = 220, name = "la3" },
}

-- Siete puntos por cuerda: 1 junto a la cejilla (redondo y largo), 7 junto al
-- puente (brillante y corto).
qin.spots = 7

-- Las trece incrustaciones de los armónicos, medidas desde el puente hacia la
-- cejilla, en su fracción real de la cuerda.
local HUI = { 1 / 8, 1 / 6, 1 / 5, 1 / 4, 1 / 3, 2 / 5, 1 / 2,
              3 / 5, 2 / 3, 3 / 4, 4 / 5, 5 / 6, 7 / 8 }

--[[
  El perfil del cuerpo, de la cabeza (0) a la cola (1), como fracción del ancho
  máximo. No es una cuña: sube al hombro, se recoge en la cintura y se afina
  en la cola. Son los puntos que dibuja el borde.
]]
local SHAPE = {
  { 0.00, 0.880 }, { 0.05, 0.952 }, { 0.11, 0.990 }, { 0.18, 1.000 },
  { 0.28, 0.998 }, { 0.38, 0.988 }, { 0.46, 0.968 }, { 0.54, 0.952 },
  { 0.60, 0.946 }, { 0.68, 0.936 }, { 0.78, 0.918 }, { 0.88, 0.898 },
  { 1.00, 0.876 },
}

--[[
  Las dos maquetas. Todas las medidas van en unidades del dibujo:
    w, h        lienzo;
    vertical    si las cuerdas corren de arriba abajo;
    from, to    dónde empieza y acaba la parte que vibra;
    mid         eje central de la caja, en el sentido que cruza las cuerdas;
    half        media anchura máxima de la caja;
    gap0, gap1  separación entre la primera y la última cuerda en cada extremo;
    headPad     lomo de madera antes de la cejilla;
    tailPad     lomo de madera después del puente;
    tip         cuánto se redondea cada punta (nunca saca el cuerpo del lienzo).
]]
local function geom(mode)
  if mode == "narrow" then
    return {
      w = 268, h = 620, vertical = true,
      from = 104, to = 548,
      mid = 134, half = 100,
      gap0 = 172, gap1 = 150,
      headPad = 40, tailPad = 34, tip = 10,
    }
  end
  return {
    w = 1120, h = 280, vertical = false,
    from = 200, to = 1044,
    mid = 140, half = 124,
    gap0 = 228, gap1 = 198,
    headPad = 56, tailPad = 42, tip = 12,
  }
end

local function lerp(a, b, t)
  return a + (b - a) * t
end

-- Media anchura de la caja en la fracción `u` de su largo.
local function halfAt(g, u)
  local prev = SHAPE[1]
  for i = 2, #SHAPE do
    local cur = SHAPE[i]
    if u <= cur[1] then
      local span = cur[1] - prev[1]
      local t = span > 0 and (u - prev[1]) / span or 0
      -- Suavizado: el borde se curva, no hace esquinas.
      t = t * t * (3 - 2 * t)
      return g.half * lerp(prev[2], cur[2], t)
    end
    prev = cur
  end
  return g.half * SHAPE[#SHAPE][2]
end

-- Separación entre la primera y la última cuerda en esa altura.
local function gapAt(g, u)
  return lerp(g.gap0, g.gap1, u)
end

-- Coordenadas de la cuerda `s` en la fracción `u` de su largo.
local function at(g, s, u)
  local across = g.mid - gapAt(g, u) / 2 + gapAt(g, u) * ((s - 1) / (#qin.strings - 1))
  local along = lerp(g.from, g.to, u)
  if g.vertical then
    return { x = across, y = along }
  end
  return { x = along, y = across }
end

-- Fracción de la cuerda donde cae el punto `p`: de 0,1 a 0,9, para que ninguno
-- quede pegado a la cejilla ni al puente.
local function spotU(p)
  local margin = 0.1
  return margin + (1 - 2 * margin) * ((p - 1) / (qin.spots - 1))
end

local function place(g, s, p)
  return at(g, s, spotU(p))
end

-- Las cuerdas graves son más gruesas: así se ve que es un instrumento.
local function widthOf(i)
  return 3.2 - ((i - 1) / (#qin.strings - 1)) * 1.9
end

local function esc(s)
  local out = tostring(s)
  out = string.gsub(out, "&", "&amp;")
  out = string.gsub(out, "<", "&lt;")
  out = string.gsub(out, ">", "&gt;")
  out = string.gsub(out, '"', "&quot;")
  return out
end

local function fmt(n)
  return string.format("%.1f", n)
end

-- ---------- el dibujo ----------

-- Los dos bordes de la caja, muestreados. Se calculan una vez y sirven para la
-- silueta, para el brillo del canto y para saber dónde caen las incrustaciones.
local function edges(g)
  local x0 = g.from - g.headPad
  local x1 = g.to + g.tailPad
  local steps = 56
  local top, bottom = {}, {}

  for i = 0, steps do
    local u = i / steps
    local along = lerp(x0, x1, u)
    local half = halfAt(g, u)
    if g.vertical then
      top[i] = { x = g.mid - half, y = along }
      bottom[i] = { x = g.mid + half, y = along }
    else
      top[i] = { x = along, y = g.mid - half }
      bottom[i] = { x = along, y = g.mid + half }
    end
  end

  return { top = top, bottom = bottom, steps = steps, x0 = x0, x1 = x1 }
end

--[[
  La silueta. Recorre un borde, cierra la punta de la cola con una curva corta
  y vuelve por el otro borde. Un guqin es largo y estrecho, con las puntas
  apenas redondeadas: nada de semicírculos.
]]
local function outline(g)
  local e = edges(g)
  local d = { "M", fmt(e.top[0].x), fmt(e.top[0].y) }
  for i = 1, e.steps do
    d[#d + 1] = "L"
    d[#d + 1] = fmt(e.top[i].x)
    d[#d + 1] = fmt(e.top[i].y)
  end

  local tailMid = g.vertical
    and { x = g.mid, y = e.x1 + g.tip }
    or { x = e.x1 + g.tip, y = g.mid }
  d[#d + 1] = string.format("Q %s %s %s %s",
    fmt(tailMid.x), fmt(tailMid.y),
    fmt(e.bottom[e.steps].x), fmt(e.bottom[e.steps].y))

  for i = e.steps - 1, 0, -1 do
    d[#d + 1] = "L"
    d[#d + 1] = fmt(e.bottom[i].x)
    d[#d + 1] = fmt(e.bottom[i].y)
  end

  local headMid = g.vertical
    and { x = g.mid, y = e.x0 - g.tip }
    or { x = e.x0 - g.tip, y = g.mid }
  d[#d + 1] = string.format("Q %s %s %s %s",
    fmt(headMid.x), fmt(headMid.y),
    fmt(e.top[0].x), fmt(e.top[0].y))
  d[#d + 1] = "Z"

  return table.concat(d, " ")
end

-- El borde de arriba, solo, para dibujar el brillo de la laca.
local function topEdge(g)
  local e = edges(g)
  local d = { "M", fmt(e.top[0].x), fmt(e.top[0].y) }
  for i = 1, e.steps do
    d[#d + 1] = "L"
    d[#d + 1] = fmt(e.top[i].x)
    d[#d + 1] = fmt(e.top[i].y)
  end
  return table.concat(d, " ")
end

-- Un cuadrado girado, para las incrustaciones de nácar.
local function diamond(cx, cy, r)
  return string.format("M %s %s L %s %s L %s %s L %s %s Z",
    fmt(cx), fmt(cy - r), fmt(cx + r), fmt(cy),
    fmt(cx), fmt(cy + r), fmt(cx - r), fmt(cy))
end

-- Grietas de la laca: cortas, transversales, casi invisibles. Es lo que
-- distingue un instrumento viejo de una tabla barnizada.
local function cracks(g, out)
  local seed = 20240611
  local function rnd()
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  end

  for _ = 1, 34 do
    local u = 0.04 + rnd() * 0.92
    local across = (rnd() * 2 - 1) * 0.82
    local half = halfAt(g, u)
    local along = lerp(g.from - g.headPad, g.to + g.tailPad, u)
    local off = g.mid + across * half
    local len = 4 + rnd() * 11
    if g.vertical then
      out[#out + 1] = string.format(
        '<path d="M %s %s q %s %s 0 %s" fill="none" stroke="var(--qin-crack)" stroke-width=".9" opacity=".22" />',
        fmt(off), fmt(along), fmt(1.5 + rnd() * 2), fmt(len / 2), fmt(len))
    else
      out[#out + 1] = string.format(
        '<path d="M %s %s q %s %s %s 0" fill="none" stroke="var(--qin-crack)" stroke-width=".9" opacity=".22" />',
        fmt(along), fmt(off), fmt(len / 2), fmt(1.5 + rnd() * 2), fmt(len))
    end
  end
end

-- El cuerpo: canto, laca, grietas, cejilla, puente y las trece incrustaciones.
local function body(g)
  local tag = g.vertical and "narrow" or "wide"
  local e = edges(g)
  local out = {}
  local shape = outline(g)
  local dx, dy = g.vertical and "9" or "0", g.vertical and "0" or "9"

  -- Sombra: el instrumento flota sobre la página.
  out[#out + 1] = string.format(
    '<path d="%s" fill="#000" opacity=".3" transform="translate(%s,%s)" filter="url(#qinBlur-%s)" />',
    shape, dx, dy, tag)

  -- Canto: el grosor de la madera, asomando por abajo. Es lo que da volumen.
  out[#out + 1] = string.format(
    '<path d="%s" fill="var(--qin-side)" transform="translate(%s,%s)" />',
    shape, g.vertical and "7" or "0", g.vertical and "0" or "7")

  -- La tapa, con su degradado de laca.
  out[#out + 1] = string.format(
    '<path d="%s" fill="url(#qinWood-%s)" stroke="var(--qin-edge)" stroke-width="1.1" />',
    shape, tag)

  -- Brillo de la laca a lo largo del canto de arriba.
  out[#out + 1] = string.format(
    '<path d="%s" fill="none" stroke="var(--qin-sheen)" stroke-width="2.2" opacity=".38" transform="translate(%s,%s)" />',
    topEdge(g), g.vertical and "2" or "0", g.vertical and "0" or "2")

  cracks(g, out)

  -- Cejilla y puente: dos travesaños oscuros que sujetan las cuerdas.
  for _, u in ipairs({ 0, 1 }) do
    local span = gapAt(g, u) + 24
    local p = at(g, 4, u)
    local half = span / 2
    if g.vertical then
      out[#out + 1] = string.format(
        '<rect x="%s" y="%s" width="%s" height="9" rx="3.5" fill="var(--qin-bridge)" />',
        fmt(p.x - half), fmt(p.y - 4.5), fmt(span))
      out[#out + 1] = string.format(
        '<rect x="%s" y="%s" width="%s" height="2.4" rx="1.2" fill="var(--qin-hui)" opacity=".35" />',
        fmt(p.x - half + 3), fmt(p.y - 4), fmt(span - 6))
    else
      out[#out + 1] = string.format(
        '<rect x="%s" y="%s" width="9" height="%s" rx="3.5" fill="var(--qin-bridge)" />',
        fmt(p.x - 4.5), fmt(p.y - half), fmt(span))
      out[#out + 1] = string.format(
        '<rect x="%s" y="%s" width="2.4" height="%s" rx="1.2" fill="var(--qin-hui)" opacity=".35" />',
        fmt(p.x - 4), fmt(p.y - half + 3), fmt(span - 6))
    end
  end

  -- Las dos bocas de sonido: dos ranuras alargadas bajo las cuerdas, en el
  -- centro de la tapa. Son lo que más se reconoce del instrumento.
  for _, hole in ipairs({ { u = 0.26, len = 0.17, wide = 0.30 },
                          { u = 0.70, len = 0.10, wide = 0.22 } }) do
    local along = lerp(e.x0, e.x1, hole.u)
    local half = halfAt(g, hole.u)
    local len = (e.x1 - e.x0) * hole.len
    local wide = half * hole.wide
    if g.vertical then
      out[#out + 1] = string.format(
        '<rect x="%s" y="%s" width="%s" height="%s" rx="%s" fill="var(--qin-hole)" />',
        fmt(g.mid - wide), fmt(along - len / 2), fmt(wide * 2), fmt(len), fmt(wide))
    else
      out[#out + 1] = string.format(
        '<rect x="%s" y="%s" width="%s" height="%s" rx="%s" fill="var(--qin-hole)" />',
        fmt(along - len / 2), fmt(g.mid - wide), fmt(len), fmt(wide * 2), fmt(wide))
    end
  end

  -- Las trece incrustaciones, en su fracción real, entre el borde y la primera
  -- cuerda: ahí es donde las lleva el instrumento.
  for i, f in ipairs(HUI) do
    local u = 1 - f
    local along = lerp(g.from, g.to, u)
    local outer = halfAt(g, u)
    local inner = gapAt(g, u) / 2
    local off = g.mid - (outer + inner) / 2
    local big = i == 7
    local r = big and 4.4 or 2.6
    local op = big and ".95" or ".7"
    if g.vertical then
      out[#out + 1] = string.format(
        '<path d="%s" fill="var(--qin-hui)" opacity="%s" />',
        diamond(off, along, r), op)
    else
      out[#out + 1] = string.format(
        '<path d="%s" fill="var(--qin-hui)" opacity="%s" />',
        diamond(along, off, r), op)
    end
  end

  return table.concat(out, "\n")
end

-- Una cuerda: sombra sobre la madera y el hilo con su brillo.
local function oneString(g, i)
  local a = at(g, i, 0)
  local b = at(g, i, 1)
  return table.concat({
    string.format(
      '<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="#000" stroke-width="%s" opacity=".34" transform="translate(%s,%s)" />',
      fmt(a.x), fmt(a.y), fmt(b.x), fmt(b.y), fmt(widthOf(i) + 2),
      g.vertical and "2.2" or "0", g.vertical and "0" or "2.8"),
    string.format(
      '<line class="qstr qs%d" x1="%s" y1="%s" x2="%s" y2="%s" stroke="url(#qinString-%s)" stroke-width="%s" stroke-linecap="round" />',
      i, fmt(a.x), fmt(a.y), fmt(b.x), fmt(b.y), g.vertical and "narrow" or "wide",
      fmt(widthOf(i))),
  }, "\n")
end

-- Los nombres de las cuerdas, a la izquierda del cuerpo: solo en la maqueta
-- ancha, donde hay sitio.
local function labels(g)
  if g.vertical then return "" end
  local out = {}
  for i, s in ipairs(qin.strings) do
    local p = at(g, i, 0)
    out[#out + 1] = string.format(
      '<text x="%s" y="%s" class="qin-name" text-anchor="end">%s<tspan class="qin-hz"> %d</tspan></text>',
      fmt(g.from - g.headPad - 14), fmt(p.y + 5), esc(s.name), s.hz)
  end
  return table.concat(out, "\n")
end

-- ---------- las zonas táctiles ----------

--[[
  Un enlace por punto, colocado en porcentaje del lienzo para que siga al
  dibujo en cualquier tamaño. El enlace apunta al marco oculto de **su cuerda**:
  una cuerda no puede sonar en dos puntos a la vez ni en el instrumento real, así
  que siete marcos bastan. Los marcos se declaran una sola vez (`qin.frames`), así
  que las dos maquetas comparten los mismos siete sin duplicar nada.
]]
local function keys(g)
  local out = {}
  -- A lo largo, cada punto ocupa 0,8 del hueco con el siguiente; a lo ancho,
  -- todo el hueco entre cuerdas. Así no hay dos zonas que se pisen.
  local along = (g.to - g.from) * 0.8 / (qin.spots - 1)

  for s = 1, #qin.strings do
    for p = 1, qin.spots do
      local pt = place(g, s, p)
      local across = gapAt(g, spotU(p)) / (#qin.strings - 1)
      local dx, dy = along, across
      if g.vertical then
        dx, dy = across, along
      end
      out[#out + 1] = string.format([[
<a class="qin-hit qs%d qp%d" href="audio/qin-%d-%d.wav" target="qin-%d" draggable="false"
   style="left:%.4f%%;top:%.4f%%;width:%.4f%%;height:%.4f%%"
   aria-label="Cuerda %d, %s, punto %d de %d">
  <span class="qin-dot" aria-hidden="true"></span>
</a>]],
        s, p, s, p, s,
        pt.x / g.w * 100, pt.y / g.h * 100, dx / g.w * 100, dy / g.h * 100,
        s, esc(qin.strings[s].name), p, qin.spots)
    end
  end

  return table.concat(out, "\n")
end

--[[
  El instrumento completo. `mode` es "wide" o "narrow".
]]
function qin.svg(mode)
  local g = geom(mode)
  local tag = g.vertical and "narrow" or "wide"
  local parts = {
    string.format(
      '<svg class="qin-svg" viewBox="0 0 %d %d" role="img" aria-label="Guqin de siete cuerdas">', g.w, g.h),
    '<defs>',
    string.format(
      '<linearGradient id="qinWood-%s" x1="0" y1="0" x2="%s" y2="%s">',
      tag, g.vertical and "0.72" or "0.18", g.vertical and "0.28" or "0.82"),
    '<stop offset="0" stop-color="var(--qin-wood-1)" />',
    '<stop offset=".34" stop-color="var(--qin-wood-2)" />',
    '<stop offset=".72" stop-color="var(--qin-wood-3)" />',
    '<stop offset="1" stop-color="var(--qin-wood-4)" />',
    '</linearGradient>',
    string.format(
      '<linearGradient id="qinString-%s" x1="0" y1="0" x2="%s" y2="%s">',
      tag, g.vertical and "0" or "1", g.vertical and "1" or "0"),
    '<stop offset="0" stop-color="var(--qin-str-1)" />',
    '<stop offset=".4" stop-color="var(--qin-str-2)" />',
    '<stop offset="1" stop-color="var(--qin-str-1)" />',
    '</linearGradient>',
    string.format('<filter id="qinBlur-%s" x="-15%%" y="-15%%" width="130%%" height="140%%">', tag),
    '<feGaussianBlur stdDeviation="7" />',
    '</filter>',
    '</defs>',
    body(g),
    labels(g),
  }

  for i = 1, #qin.strings do
    parts[#parts + 1] = oneString(g, i)
  end
  parts[#parts + 1] = '</svg>'

  local out = {
    string.format('<div class="qin qin-%s">', tag),
    table.concat(parts, "\n"),
    '<div class="qin-keys">',
    keys(g),
    '</div>',
  }

  -- El aviso de teclas solo se dibuja si los programas de la página están
  -- servidos: sin ellos nadie escucha el teclado. Ver lua/client.lua.
  if client.enabled() then
    out[#out + 1] =
      '<p class="qin-tip">Teclas 1-7: las siete cuerdas al aire. q y w: bajan y suben el punto.' ..
      ' <b class="qin-estado" aria-live="polite"></b></p>'
  end

  -- En vertical no hay sitio para los nombres dentro del dibujo, así que van
  -- debajo, en el mismo orden en que se ven las cuerdas.
  if g.vertical then
    local chips = {}
    for _, s in ipairs(qin.strings) do
      chips[#chips + 1] = string.format(
        '<span class="qin-chip"><b>%s</b> %d</span>', esc(s.name), s.hz)
    end
    out[#out + 1] = '<div class="qin-legend">' .. table.concat(chips, "") .. '</div>'
  end

  out[#out + 1] = '</div>'
  return table.concat(out, "\n")
end

--[[
  Siete marcos, uno por cuerda: reciben las notas de su cuerda. Están una sola
  vez, fuera del dibujo y sin tamaño visible: son el altavoz del instrumento.

  Eran 49 (uno por punto) y costaban ~9 MiB de memoria y ~220 ms de carga por
  página, medidos en Chromium: 49 contextos de navegación por documento. Un
  marco por cuerda conserva todo lo que el instrumento puede hacer sin
  JavaScript (pulsar puntos distintos y dos cuerdas a la vez) porque una misma
  cuerda no puede sonar en dos puntos simultáneos: al navegar el marco, la nota
  anterior de esa cuerda se corta, que es lo que hace una cuerda de verdad.
]]
function qin.frames()
  local out = { '<div class="qin-frames" aria-hidden="true">' }
  for s = 1, #qin.strings do
    out[#out + 1] = string.format(
      '<iframe name="qin-%d" title="Sonido de la cuerda %d" tabindex="-1"></iframe>',
      s, s)
  end
  out[#out + 1] = '</div>'
  return table.concat(out, "\n")
end

-- Para las pruebas: coordenadas de un punto en unidades del dibujo.
function qin.point(s, p, mode)
  return place(geom(mode or "wide"), s, p)
end

function qin.size(mode)
  local g = geom(mode or "wide")
  return { w = g.w, h = g.h }
end

return qin
