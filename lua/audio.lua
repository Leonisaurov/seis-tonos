--[[
  Sintetiza todo el audio de la página. Se ejecuta en el servidor: el
  navegador solo recibe archivos WAV ya hechos (scripts/build-audio.mjs).

  Cómo se consigue que no se oiga ningún corte:
    · las notas de cuerda usan una cuerda pulsada de verdad (Karplus-Strong):
      la vibración dura hasta apagarse sola, no se corta con una rampa;
    · la voz termina con una caída larga y natural, no con un fundido corto;
    · las pistas que se repiten están construidas para empalmar: o el número
      de ciclos es entero, o la mezcla es circular (lo que sale por el final
      vuelve a entrar por el principio);
    · hay una reverb de sala corta que une una nota con la siguiente.

  Alturas: las cinco de la escala pentatónica de la menor (A2, C3, E3, G3,
  A3). Cualquier combinación de ellas suena a música.

  Familias:
    · los seis contornos, cantados;
    · las seis palabras fan1…fan6;
    · cinco alturas sostenidas, para repetir en bucle y afinar el oído;
    · seis notas de guqin, una por tono;
    · una melodía de guqin de once segundos con los seis, en bucle.
]]

local audio = {}

local RATE = 22050
-- Pentatónica de la menor: A2, C3, E3, G3, A3.
local LEVELS = { 110, 131, 165, 196, 220 }
local NOTE_NAMES = { "la2", "do3", "mi3", "sol3", "la3" }

-- Las siete cuerdas al aire del guqin, de la más grave a la más aguda. Es la
-- afinación tradicional: cinco notas y la octava de las dos primeras.
local OPEN_STRINGS = { 98, 110, 131, 147, 165, 196, 220 }

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

-- ---------------------------------------------------------------- bytes

local function le32(n)
  local a = n % 256
  local b = math.floor(n / 256) % 256
  local c = math.floor(n / 65536) % 256
  local d = math.floor(n / 16777216) % 256
  return string.char(a, b, c, d)
end

local function le16(n)
  return string.char(n % 256, math.floor(n / 256) % 256)
end

local function base64(bytes)
  local out = {}
  local total = #bytes
  local i = 1
  while i <= total do
    local a = string.byte(bytes, i) or 0
    local b = string.byte(bytes, i + 1)
    local c = string.byte(bytes, i + 2)
    local remaining = total - i + 1

    local n = a * 65536 + (b or 0) * 256 + (c or 0)
    out[#out + 1] = string.sub(B64, math.floor(n / 262144) % 64 + 1, math.floor(n / 262144) % 64 + 1)
    out[#out + 1] = string.sub(B64, math.floor(n / 4096) % 64 + 1, math.floor(n / 4096) % 64 + 1)
    if remaining > 1 then
      out[#out + 1] = string.sub(B64, math.floor(n / 64) % 64 + 1, math.floor(n / 64) % 64 + 1)
    else
      out[#out + 1] = "="
    end
    if remaining > 2 then
      out[#out + 1] = string.sub(B64, n % 64 + 1, n % 64 + 1)
    else
      out[#out + 1] = "="
    end
    i = i + 3
  end
  return table.concat(out)
end

-- Convierte una tabla de muestras en −1..1 a PCM de 16 bits.
local function pcm(samples)
  local out = {}
  for i = 1, #samples do
    local v = math.floor(samples[i] * 32000 + 0.5)
    if v > 32767 then v = 32767 end
    if v < -32768 then v = -32768 end
    if v < 0 then v = v + 65536 end
    out[i] = string.char(v % 256, math.floor(v / 256))
  end
  return table.concat(out)
end

local function wavBytes(samples)
  local data = pcm(samples)
  local header = "RIFF"
    .. le32(36 + #data)
    .. "WAVE"
    .. "fmt " .. le32(16) .. le16(1) .. le16(1)
    .. le32(RATE) .. le32(RATE * 2) .. le16(2) .. le16(16)
    .. "data" .. le32(#data)
  return header .. data
end

-- ------------------------------------------------------------- alturas

local function levelHz(level)
  return LEVELS[level] or LEVELS[3]
end

-- --------------------------------------------------------------- seno

-- Tabla de seno con interpolación: `sinp` se llama millones de veces.
local SIN_N = 2048
local SIN = {}
for i = 0, SIN_N - 1 do
  SIN[i] = math.sin(2 * math.pi * i / SIN_N)
end

-- `cycles` va en ciclos (1.0 = vuelta entera), no en radianes.
local function sinp(cycles)
  local f = (cycles - math.floor(cycles)) * SIN_N
  local i = math.floor(f)
  local a = SIN[i]
  local b = SIN[i % SIN_N]
  return a + (b - a) * (f - i)
end

-- --------------------------------------------------------------- ruido

-- Ruido determinista: el mismo archivo cada vez que se genera.
local seed = 20251130
local function noise()
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 1073741824 - 1
end

-- ------------------------------------------------------------- dinámica

-- Sube desde cero con una rampa de coseno y baja igual, sin esquinas.
local function fadeEdges(x, inSeconds, outSeconds)
  local n = #x
  local fin = math.floor(RATE * (inSeconds or 0.008))
  local fout = math.floor(RATE * (outSeconds or 0.02))
  if fin > 0 then
    for i = 1, math.min(fin, n) do
      x[i] = x[i] * (0.5 - 0.5 * math.cos(math.pi * (i - 1) / fin))
    end
  end
  if fout > 0 then
    for i = 1, math.min(fout, n) do
      x[n - i + 1] = x[n - i + 1] * (0.5 - 0.5 * math.cos(math.pi * (i - 1) / fout))
    end
  end
  if n >= 1 then x[1] = 0 end
  if n >= 2 then x[n] = 0 end
  return x
end

-- Deja el pico en `target` para que todas las pistas suenen al mismo nivel.
local function normalize(x, target)
  local peak = 0
  for i = 1, #x do
    local a = x[i] < 0 and -x[i] or x[i]
    if a > peak then peak = a end
  end
  if peak > 0 then
    local g = target / peak
    for i = 1, #x do x[i] = x[i] * g end
  end
  return x
end

-- --------------------------------------------------------------- cuerpo

--[[
  Un filtro de un polo: quita el filo de agudos y deja la madera del
  instrumento. `hz` es la frecuencia de corte.
]]
local function lowpass(x, hz)
  local a = math.exp(-2 * math.pi * hz / RATE)
  local y = 0
  for i = 1, #x do
    y = x[i] * (1 - a) + y * a
    x[i] = y
  end
  return x
end

--[[
  Quita la componente continua. Sin esto, la resonancia de la caja deja un
  golpe sordo al principio y el altavoz trabaja para nada.
]]
local function dcBlock(x)
  local prevIn, prevOut = 0, 0
  for i = 1, #x do
    local v = x[i] - prevIn + 0.995 * prevOut
    prevIn = x[i]
    prevOut = v
    x[i] = v
  end
  return x
end

-- Un polo resonante: da el hueco de la caja del instrumento.
local function bodyResonance(x, hz, gain)
  local w = 2 * math.pi * hz / RATE
  local r = 0.995
  local a1 = 2 * r * math.cos(w)
  local a2 = -r * r
  local y1, y2 = 0, 0
  for i = 1, #x do
    local y = x[i] + a1 * y1 + a2 * y2
    y2 = y1
    y1 = y
    x[i] = x[i] + y * (gain or 0.5)
  end
  return x
end

-- ---------------------------------------------------------------- sala

--[[
  Cuatro combs con amortiguación: una sala pequeña, no un eco. Es lo que
  evita que cada nota suene a archivo suelto y hace que el bucle tenga cola.
]]
local COMBS = { 1117, 1499, 1801, 2203 }

local function room(x, wet)
  if not wet or wet <= 0 then return x end
  local n = #x
  local acc = {}
  for i = 1, n do acc[i] = 0 end

  for c = 1, #COMBS do
    local d = math.floor(COMBS[c] * RATE / 16000)
    local buf = {}
    for i = 1, d do buf[i] = 0 end
    local idx = 1
    local fb = 0.5 + 0.04 * c
    local lp = 0
    for i = 1, n do
      local y = buf[idx]
      lp = lp * 0.55 + y * 0.45
      buf[idx] = x[i] + lp * fb
      acc[i] = acc[i] + y
      idx = idx + 1
      if idx > d then idx = 1 end
    end
  end

  local g = wet / #COMBS
  for i = 1, n do x[i] = x[i] + acc[i] * g end
  return x
end

-- ------------------------------------------------------ cuerda pulsada

local MAXPERIOD = 512

--[[
  Karplus-Strong: se llena un bucle de retardo con ruido y se devuelve
  filtrado. Es exactamente lo que hace una cuerda al vibrar, así que el
  sonido es de cuerda y no de sintetizador. El retardo es fraccionario,
  de modo que la afinación es exacta y la altura puede deslizarse.
]]
local function stringVoice(from, to, seconds, opts)
  opts = opts or {}
  local n = math.floor(RATE * seconds)
  local out = {}
  local size = MAXPERIOD

  local buf = {}
  for i = 1, size do buf[i] = 0 end

  local period = RATE / from
  local fill = math.floor(period) + 2
  if fill > size - 4 then fill = size - 4 end

  -- Excitación: ruido filtrado, el roce de la púa o de la uña.
  local lp = 0
  local bright = opts.bright or 0.85
  for i = 1, fill do
    lp = lp * (1 - bright) + noise() * bright
    buf[i] = lp
  end

  local w = fill + 1
  local last = 0
  local ring = opts.warmth or 0.002
  local mid = (from + to) * 0.5
  -- Cuánto tarda en caer 60 dB: es el largo de la nota.
  local t60 = (opts.decay or 4.5) * (1 - 0.35 * (opts.pos or 0.5))
  local damp = math.exp(-6.9078 / (mid * t60))
  local slide = opts.slide or 0
  local vib = opts.vib or 0
  local rel = math.min(0.25, seconds * 0.12)
  local relStart = seconds - rel

  -- El timbre se va apagando con la nota: ataque brillante, cola dulce. Es
  -- lo que hace una cuerda de verdad y lo que la separa de un zumbido.
  local aBright = opts.aBright or 0.55
  local aDark = opts.aDark or 0.09
  local filt = 0

  -- Posición de la pulsación: cerca del puente suena más brillante y dura
  -- menos; hacia el centro, más redondo y más largo.
  local pos = opts.pos or 0.5

  for i = 1, n do
    local t = (i - 1) / RATE
    local u = (i - 1) / n
    local sm = u * u * (3 - 2 * u)

    local f = from * (to / from) ^ sm
    if slide > 0 then
      -- El guqin entra deslizando desde un poco más abajo.
      local k = t / 0.07
      if k > 1 then k = 1 end
      f = f * (1 - slide * (1 - k) * (1 - k))
    end
    if vib > 0 then
      local k = t / 0.4
      if k > 1 then k = 1 end
      f = f * (1 + vib * k * sinp(t * 4.6))
    end

    local p = RATE / f
    local rp = w - p
    while rp < 1 do rp = rp + size end
    local i0 = math.floor(rp)
    local fr = rp - i0
    local a = buf[i0]
    local b = buf[i0 % size + 1]
    local s = a + (b - a) * fr

    local y = s * damp
    y = y * (1 - ring) + last * ring
    last = y
    buf[w] = y

    local env = 1
    if t > relStart then
      env = 0.5 + 0.5 * math.cos(math.pi * (t - relStart) / rel)
    end

    local a = (aBright + (aDark - aBright) * u) * (1 - 0.45 * pos) + 0.45 * pos * aBright
    filt = filt + a * (y - filt)
    out[i] = filt * env

    w = w % size + 1
  end

  if opts.body then bodyResonance(out, opts.body, opts.bodyGain or 0.6) end
  dcBlock(out)
  room(out, opts.room or 0.16)
  normalize(out, opts.gain or 0.6)

  -- El ataque empieza en cero exacto y sube en 3 ms. Es imperceptible, y es
  -- lo que permite que una nota que cae en el punto del bucle no lo rompa.
  local rise = math.floor(RATE * 0.003)
  for i = 1, math.min(rise, #out) do
    out[i] = out[i] * (0.5 - 0.5 * math.cos(math.pi * (i - 1) / rise))
  end
  if #out >= 1 then out[1] = 0 end

  if opts.noEdge then return out end
  return fadeEdges(out, 0, 0.03)
end

-- ---------------------------------------------------------------- voz

--[[
  La voz no es un acorde de armónicos iguales: es una fuente con forma de
  vocal. Estas tres resonancias son las de una «a» cantada, así que la nota
  suena a voz y no a órgano.
]]
local FORMANTS = {
  { 700, 110, 1.00 },
  { 1180, 140, 0.55 },
  { 2600, 200, 0.22 },
}

local function formantGain(f)
  local g = 0.08
  for i = 1, #FORMANTS do
    local fm, bw, amp = FORMANTS[i][1], FORMANTS[i][2], FORMANTS[i][3]
    local d = (f - fm) / bw
    g = g + amp / (1 + d * d)
  end
  return g
end

local VOICE_CACHE = {}

local function voiceTable(f0)
  local key = math.floor(f0 + 0.5)
  local cached = VOICE_CACHE[key]
  if cached then return cached end

  local tb = {}
  local peak = 0
  local limit = math.floor(RATE * 0.45 / key)
  if limit < 1 then limit = 1 end

  for i = 0, SIN_N - 1 do
    local p = 2 * math.pi * i / SIN_N
    local s = 0
    for k = 1, limit do
      local amp = formantGain(k * key) / (k ^ 1.15)
      s = s + amp * math.sin(p * k)
    end
    tb[i] = s
    local a = s < 0 and -s or s
    if a > peak then peak = a end
  end

  if peak > 0 then
    for i = 0, SIN_N - 1 do tb[i] = tb[i] / peak end
  end
  VOICE_CACHE[key] = tb
  return tb
end

local function voiceAt(tb, cycles)
  local f = (cycles - math.floor(cycles)) * SIN_N
  local i = math.floor(f)
  local a = tb[i]
  local b = tb[i % SIN_N]
  return a + (b - a) * (f - i)
end

--[[
  Un tono cantado. La altura se mueve con una curva suave, el vibrato entra
  poco a poco y la nota se apaga con una caída larga: nunca hay un corte.
]]
local function contour(from, to, seconds, target)
  local n = math.floor(RATE * seconds)
  local out = {}
  local tb = voiceTable(math.sqrt(from * to))
  local phase = 0
  local air = 0

  local attack = math.min(0.05, seconds * 0.08)
  -- Caída larga y natural: un tercio de la nota.
  local release = math.min(0.85, seconds * 0.38)
  local relStart = seconds - release

  for i = 0, n - 1 do
    local t = i / RATE
    local u = i / n
    local sm = u * u * (3 - 2 * u)

    local vib = 0.0055 * math.min(1, t / 0.25) * sinp(t * 4.6)
    local jitter = 0.0016 * sinp(t * 5.3) + 0.0011 * sinp(t * 7.9)

    local pitch = from * (to / from) ^ sm * (1 + vib + jitter)
    phase = phase + pitch / RATE

    local env
    if t < attack then
      env = 0.5 - 0.5 * math.cos(math.pi * t / attack)
    elseif t > relStart then
      -- Coseno elevado: cae como una voz que se queda sin aire.
      local d = (t - relStart) / release
      env = (1 - d) * (1 - d) * (0.5 + 0.5 * math.cos(math.pi * d))
    else
      env = 1
    end
    env = env * (1 - 0.12 * math.exp(-t * 30))

    air = air * 0.6 + noise() * 0.4
    out[i + 1] = (voiceAt(tb, phase) + air * 0.03) * env
  end

  lowpass(out, 5200)
  dcBlock(out)
  room(out, 0.13)
  normalize(out, target or 0.6)
  return fadeEdges(out, 0.008, 0.02)
end

-- ------------------------------------------------- notas sostenidas

--[[
  Una altura fija, para cantar encima. El número de ciclos es entero y el
  trémolo también da vueltas enteras, así que al repetir el archivo el
  sonido sigue sin ningún salto.
]]
local function drone(hz, seconds, target)
  local n = math.floor(RATE * seconds)
  local cycles = math.floor(hz * seconds + 0.5)
  local step = cycles / n
  local tb = voiceTable(hz)
  local out = {}

  for i = 0, n do
    local trem = 1 + 0.045 * sinp(i / n * 2)
    out[i + 1] = voiceAt(tb, step * i) * trem
  end

  lowpass(out, 5200)
  dcBlock(out)
  normalize(out, target or 0.5)
  return out
end

-- [[ Mezcla circular: lo que se sale por el final vuelve a entrar por el
-- principio. Así la música en bucle no tiene ni un hueco ni un salto. ]]
local function mixWrap(target, note, at)
  local n = #target
  for i = 1, #note do
    local j = (at + i - 1) % n + 1
    target[j] = target[j] + note[i]
  end
end

-- --------------------------------------------------------------- API

-- Un tono cantado, listo para guardar.
function audio.wav(tone)
  return wavBytes(contour(levelHz(tone.start), levelHz(tone.finish), 2.2, 0.62))
end

-- Las seis palabras: la misma voz, algo más corta.
function audio.word(tone)
  return wavBytes(contour(levelHz(tone.start), levelHz(tone.finish), 1.5, 0.62))
end

-- Una altura sostenida, en bucle perfecto.
function audio.sustain(level, seconds)
  return wavBytes(drone(levelHz(level), seconds or 3.2, 0.5))
end

--[[
  Una nota de guqin: cuerda pulsada, con deslizamiento de entrada y un
  vibrato lento, como cuando el dedo se apoya en la cuerda.
]]
function audio.pluck(tone)
  return wavBytes(stringVoice(levelHz(tone.start), levelHz(tone.finish), 3.6, {
    bright = 0.9,
    warmth = 0.10,
    decay = 6.0,
    slide = 0.035,
    vib = 0.004,
    aBright = 0.62,
    aDark = 0.10,
    body = 320,
    bodyGain = 0.42,
    room = 0.22,
    gain = 0.62,
  }))
end

--[[
  Una cuerda del guqin, pulsada en una de las siete posiciones. `string` va
  de 1 (la más grave) a 7 (la más aguda) y `spot` de 1 (junto a la cejilla,
  redondo y largo) a 7 (junto al puente, brillante y corto). Cada
  combinación tiene su propio archivo: el instrumento suena distinto en cada
  punto, como el de verdad.
]]
function audio.string(str, spot)
  local open = OPEN_STRINGS[str] or OPEN_STRINGS[1]
  local spotRatio = (spot or 4) / 8
  -- Cerca del puente hay más armónicos y menos cuerpo; el tono también sube
  -- un poco porque la cuerda se acorta.
  local lift = 1 + 0.012 * (spotRatio - 0.5)
  return wavBytes(stringVoice(open * lift, open * lift, 3.2, {
    bright = 0.95,
    warmth = 0.08,
    decay = 6.5,
    slide = 0,
    vib = 0.0025,
    aBright = 0.30 + 0.62 * spotRatio,
    aDark = 0.06 + 0.10 * spotRatio,
    pos = spotRatio,
    body = 300 + 120 * (1 - spotRatio),
    bodyGain = 0.45,
    room = 0.20,
    gain = 0.60,
  }))
end

--[[
  La melodía: los seis tonos en orden, uno cada 1,9 s, cada uno con su cola
  sonando por encima del siguiente, sobre un bordón de la. La mezcla es
  circular, así que el bucle es la misma frase que respira: no hay corte.
]]
function audio.piece(tones)
  local slot = 1.9
  local perNote = math.floor(RATE * slot)
  local total = perNote * #tones
  local out = {}
  for i = 1, total do out[i] = 0 end

  for index, tone in ipairs(tones) do
    local note = stringVoice(levelHz(tone.start), levelHz(tone.finish), slot * 2.4, {
      bright = 0.9,
      warmth = 0.10,
      decay = 6.0,
      slide = 0.03,
      vib = 0.004,
      aBright = 0.62,
      aDark = 0.10,
      body = 320,
      bodyGain = 0.42,
      room = 0.18,
      gain = 0.52,
      noEdge = true,
    })
    mixWrap(out, note, (index - 1) * perNote)

    -- Un eco una octava abajo, flojo: rellena sin tapar la melodía.
    local ghost = stringVoice(levelHz(tone.start) * 0.5, levelHz(tone.finish) * 0.5, slot * 2.2, {
      bright = 0.5,
      warmth = 0.20,
      decay = 4.0,
      aBright = 0.35,
      aDark = 0.07,
      body = 180,
      bodyGain = 0.4,
      room = 0.1,
      gain = 0.17,
      noEdge = true,
    })
    mixWrap(out, ghost, (index - 1) * perNote)
  end

  -- Bordón de la2: sostiene la armonía y da el pulso lento de la pieza.
  local droneLen = math.floor(RATE * slot * #tones)
  local droneCycles = math.floor(110 * (slot * #tones) + 0.5)
  local bord = {}
  local amps = { 0.60, 0.30, 0.16, 0.10, 0.06, 0.04, 0.025, 0.015 }
  for i = 0, droneLen - 1 do
    local a = droneCycles / droneLen * i
    local s = 0
    for k = 1, #amps do
      s = s + amps[k] * sinp(a * k)
    end
    -- Pulso lento: seis vueltas por bucle, también entero.
    local pulse = 0.72 + 0.28 * sinp(i / droneLen * #tones)
    bord[i + 1] = s * pulse
  end
  normalize(bord, 0.16)
  for i = 1, total do out[i] = out[i] + bord[i] end

  dcBlock(out)
  normalize(out, 0.62)
  return wavBytes(out)
end

-- Devuelve un data URI (la página usa archivos, pero sigue disponible).
function audio.uri(tone)
  return "data:audio/wav;base64," .. base64(audio.wav(tone))
end

audio.rate = RATE
audio.levels = LEVELS
audio.names = NOTE_NAMES
audio.strings = OPEN_STRINGS

return audio
