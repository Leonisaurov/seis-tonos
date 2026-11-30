--[[
  El gráfico de los seis tonos y las miniaturas de cada ficha.
  La altura de la voz manda: el color de cada trazo va de la altura
  inicial a la final, así que un tono que sube cambia de color mientras sube.
]]

local data = dofile("data.lua")

local chart = {}

-- Una altura, un color. El 1 es lo más grave; el 5, lo más agudo.
local PITCH = {
  [1] = "var(--p1)",
  [2] = "var(--p2)",
  [3] = "var(--p3)",
  [4] = "var(--p4)",
  [5] = "var(--p5)",
}

local function esc(s)
  local out = tostring(s)
  out = string.gsub(out, "&", "&amp;")
  out = string.gsub(out, "<", "&lt;")
  out = string.gsub(out, ">", "&gt;")
  out = string.gsub(out, '"', "&quot;")
  return out
end

-- Dos geometrías: el gráfico se dibuja a tamaño natural para el ancho
-- en el que se va a mostrar, así el texto no encoge en el móvil.
local BOXES = {
  wide = { w = 860, h = 420, left = 74, right = 24, top = 52, bottom = 78,
           tick = 17, num = 23, syl = 15, cap = 12 },
  narrow = { w = 420, h = 380, left = 44, right = 14, top = 26, bottom = 74,
             tick = 15, num = 19, syl = 13, cap = 11 },
}

local function geo(mode)
  local b = BOXES[mode] or BOXES.wide
  local g = {}
  for k, v in pairs(b) do g[k] = v end
  g.pw = g.w - g.left - g.right
  g.ph = g.h - g.top - g.bottom
  function g.x(index)
    return g.left + g.pw * (index - 0.5) / 6
  end
  function g.y(level)
    return g.top + g.ph * (1 - (level - 1) / 4)
  end
  function g.half()
    return g.pw / 12 - (mode == "narrow" and 5 or 9)
  end
  return g
end

-- Trazo de una altura a otra, con una curva suave.
local function curve(x1, y1, x2, y2)
  if y1 == y2 then
    return string.format("M %.1f %.1f L %.1f %.1f", x1, y1, x2, y2)
  end
  local dx = (x2 - x1) * 0.45
  return string.format(
    "M %.1f %.1f C %.1f %.1f %.1f %.1f %.1f %.1f",
    x1, y1, x1 + dx, y1, x2 - dx, y2, x2, y2)
end

-- ---------- miniatura para la ficha de cada tono ----------

function chart.spark(t)
  local w, h, pad = 104, 52, 10
  local x1, x2 = pad + 4, w - pad - 4
  local function sy(level) return pad + (h - pad * 2) * (1 - (level - 1) / 4) end
  local id = "spark" .. t.tone
  return table.concat({
    string.format('<svg class="spark" viewBox="0 0 %d %d" aria-hidden="true" focusable="false">', w, h),
    '<defs>',
    string.format('<linearGradient id="%s" gradientUnits="userSpaceOnUse" x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f">',
      id, x1, sy(t.start), x2, sy(t.finish)),
    string.format('<stop offset="0" stop-color="%s"/>', PITCH[t.start]),
    string.format('<stop offset="1" stop-color="%s"/>', PITCH[t.finish]),
    '</linearGradient>',
    '</defs>',
    string.format('<line class="spark-base" x1="%d" y1="%.1f" x2="%d" y2="%.1f"/>', pad, sy(1), w - pad, sy(1)),
    string.format('<line class="spark-base" x1="%d" y1="%.1f" x2="%d" y2="%.1f"/>', pad, sy(3), w - pad, sy(3)),
    string.format('<line class="spark-base" x1="%d" y1="%.1f" x2="%d" y2="%.1f"/>', pad, sy(5), w - pad, sy(5)),
    string.format('<path d="%s" stroke="url(#%s)"/>', curve(x1, sy(t.start), x2, sy(t.finish)), id),
    '</svg>',
  }, "")
end

-- ---------- el gráfico grande ----------

-- mode: "wide" para escritorio, "narrow" para el móvil.
function chart.render(mode)
  local g = geo(mode)
  local id = mode

  local parts = {}
  local bottom = g.top + g.ph
  local half = g.half()
  local col = g.pw / 6

  parts[#parts + 1] = string.format(
    '<svg class="chart chart-%s" viewBox="0 0 %d %d" role="img" aria-labelledby="chart-title-%s chart-desc-%s">',
    mode, g.w, g.h, id, id)
  parts[#parts + 1] = string.format(
    '<title id="chart-title-%s">Los seis contornos del cantonés</title>', id)
  parts[#parts + 1] = string.format(
    '<desc id="chart-desc-%s">Cinco alturas de la voz, de la 1 grave a la 5 aguda. Los tonos 1, 3 y 6 se mantienen; el 2 y el 5 suben; el 4 baja.</desc>', id)

  -- degradados, uno por tono, de su altura inicial a la final
  parts[#parts + 1] = '<defs>'
  for _, t in ipairs(data.tones) do
    local cx = g.x(t.tone)
    parts[#parts + 1] = string.format(
      '<linearGradient id="%s%d" gradientUnits="userSpaceOnUse" x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f">',
      id, t.tone, cx - half, g.y(t.start), cx + half, g.y(t.finish))
    parts[#parts + 1] = string.format('<stop offset="0" stop-color="%s"/>', PITCH[t.start])
    parts[#parts + 1] = string.format('<stop offset="1" stop-color="%s"/>', PITCH[t.finish])
    parts[#parts + 1] = '</linearGradient>'
  end
  parts[#parts + 1] = '</defs>'

  -- rejilla y escala
  for level = 1, 5 do
    local y = g.y(level)
    parts[#parts + 1] = string.format(
      '<line class="grid%s" x1="%d" y1="%.1f" x2="%d" y2="%.1f"/>',
      level == 3 and " grid-strong" or "", g.left, y, g.w - g.right, y)
    parts[#parts + 1] = string.format(
      '<text class="tick" x="%d" y="%.1f" text-anchor="middle" fill="%s" style="font-size:%dpx">%d</text>',
      g.left - (mode == "narrow" and 18 or 26), y + g.tick * 0.35, PITCH[level], g.tick, level)
  end

  -- una columna por tono
  for _, t in ipairs(data.tones) do
    local cx = g.x(t.tone)
    parts[#parts + 1] = string.format(
      '<a class="col" href="#tono-%d" aria-label="Tono %d: %s. Ver su ficha.">',
      t.tone, t.tone, esc(t.name))
    parts[#parts + 1] = string.format(
      '<rect class="hit" x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="10"/>',
      cx - col / 2 + 3, g.top - 16, col - 6, g.ph + 32)
    parts[#parts + 1] = string.format(
      '<line class="guide" x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f"/>',
      cx, g.top, cx, bottom)
    parts[#parts + 1] = string.format(
      '<path class="trace" d="%s" stroke="url(#%s%d)"/>',
      curve(cx - half, g.y(t.start), cx + half, g.y(t.finish)), id, t.tone)
    parts[#parts + 1] = string.format(
      '<circle class="end" cx="%.1f" cy="%.1f" r="%.1f" fill="%s"/>',
      cx + half, g.y(t.finish), mode == "narrow" and 3.5 or 4.5, PITCH[t.finish])
    parts[#parts + 1] = string.format(
      '<text class="tnum" x="%.1f" y="%.1f" text-anchor="middle" style="font-size:%dpx">%d</text>',
      cx, bottom + (mode == "narrow" and 28 or 32), g.num, t.tone)
    parts[#parts + 1] = string.format(
      '<text class="tsyl" x="%.1f" y="%.1f" text-anchor="middle" style="font-size:%dpx">%s</text>',
      cx, bottom + (mode == "narrow" and 50 or 58), g.syl, esc(t.jyut))
    parts[#parts + 1] = '</a>'
  end

  parts[#parts + 1] = '</svg>'
  return table.concat(parts, "\n")
end

return chart
