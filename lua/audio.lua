--[[
  Sintetiza todo el audio de la página. Se ejecuta en el servidor: el
  navegador solo recibe archivos WAV ya hechos (scripts/build-audio.mjs).

  Reglas que sigue todo sonido de este archivo, para que no haya cortes:
    · ninguna nota se corta a mitad: todas tienen su propia caída suave;
    · la primera y la última muestra valen exactamente cero;
    · los bucles están medidos en ciclos enteros, así que empalman solos;
    · hay una reverb corta de sala que pega las notas entre sí.

  Familias:
    · los seis contornos, con voz;
    · cinco alturas sostenidas, para repetir en bucle y afinar el oído;
    · las seis palabras fan1…fan6;
    · un guqin que toca esos mismos seis contornos;
    · una pieza de catorce segundos con los seis, pensada para repetirse.
]]

local audio = {}

local RATE = 16000
local LEVELS = { 104, 131, 160, 194, 228 }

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

--[[
  Una tabla de seno con interpolación lineal. Se llama millones de veces, y
  `math.sin` en cada muestra era la mitad del tiempo de generación.
]]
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
  local b = SIN[i + 1]
  if b == nil then b = SIN[0] end
  return a + (b - a) * (f - i)
end

-- ---------------------------------------------------------------- voz

--[[
  La voz no es un acorde de armónicos iguales: es una fuente con forma de
  vocal. Estas tres resonancias son las de una «a» cantada, así que la nota
  suena a voz y no a órgano.
]]
local FORMANTS = {
  { 700, 100, 1.00 },
  { 1150, 130, 0.62 },
  { 2500, 180, 0.26 },
}

local function formantGain(f)
  local g = 0.10
  for i = 1, #FORMANTS do
    local fm, bw, amp = FORMANTS[i][1], FORMANTS[i][2], FORMANTS[i][3]
    local d = (f - fm) / bw
    g = g + amp / (1 + d * d)
  end
  return g
end

-- Un ciclo completo de la vocal, a la altura `f0`, normalizado a 1.
local VOICE_CACHE = {}

local function voiceTable(f0)
  local key = math.floor(f0 + 0.5)
  local cached = VOICE_CACHE[key]
  if cached then return cached end

  local tb = {}
  local peak = 0
  local limit = math.floor(RATE * 0.45 / key)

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
  local b = tb[i + 1]
  if b == nil then b = tb[0] end
  return a + (b - a) * (f - i)
end

-- ------------------------------------------------------------- dinámica

-- Sube desde cero con una rampa de coseno y baja igual, sin esquinas.
local function fadeEdges(x, inSeconds, outSeconds)
  local n = #x
  local fin = math.floor(RATE * (inSeconds or 0.012))
  local fout = math.floor(RATE * (outSeconds or 0.03))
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
    local d = COMBS[c]
    local buf = {}
    for i = 1, d do buf[i] = 0 end
    local idx = 1
    local fb = 0.52 + 0.04 * c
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

-- --------------------------------------------------------- los contornos

--[[
  Un tono cantado: la altura se mueve con una curva suave (no lineal, que
  suena a sirena), el vibrato entra poco a poco y la nota termina con su
  propia caída, nunca a hachazo.
]]
-- Ruido determinista y suave: da aire a la voz sin que suene a siseo.
local noiseSeed = 12345
local function noise()
  noiseSeed = (noiseSeed * 1103515245 + 12345) % 2147483648
  return noiseSeed / 1073741824 - 1
end

local function contour(from, to, seconds, target)
  local n = math.floor(RATE * seconds)
  local out = {}
  local tb = voiceTable(math.sqrt(from * to))
  local phase = 0
  local air = 0

  local attack = math.min(0.06, seconds * 0.12)
  local release = math.min(0.34, seconds * 0.30)
  local relStart = seconds - release

  for i = 0, n - 1 do
    local t = i / RATE
    local u = i / n

    -- Curva de suavizado: arranca y termina sin prisa.
    local smooth = u * u * (3 - 2 * u)

    -- El vibrato aparece cuando la nota ya está asentada.
    local vib = 0.0055 * math.min(1, t / 0.25) * sinp(t * 4.6)
    -- Micro-desafinación: ninguna voz humana mantiene la altura exacta.
    local jitter = 0.0016 * sinp(t * 5.3) + 0.0011 * sinp(t * 7.9)

    local pitch = from * (to / from) ^ smooth * (1 + vib + jitter)
    phase = phase + pitch / RATE

    local env
    if t < attack then
      env = 0.5 - 0.5 * math.cos(math.pi * t / attack)
    elseif t > relStart then
      env = 0.5 + 0.5 * math.cos(math.pi * (t - relStart) / release)
    else
      env = 1
    end

    -- Un soplo de aire al arrancar, muy leve.
    env = env * (1 - 0.14 * math.exp(-t * 26))

    -- Aire: un soplo muy flojo que sigue la envolvente.
    air = air * 0.6 + noise() * 0.4
    out[i + 1] = (voiceAt(tb, phase) + air * 0.035) * env
  end

  room(out, 0.14)
  normalize(out, target or 0.62)
  return fadeEdges(out, 0.01, 0.03)
end

-- --------------------------------------------------- notas sostenidas

--[[
  Una altura fija, para cantar encima. El número de ciclos es entero, así que
  el final del archivo es la muestra anterior al principio: el bucle no tiene
  costura. La muestra extra de cierre vale exactamente lo mismo que la
  primera, y el trémolo también da un número entero de vueltas.
]]
local function drone(hz, seconds, target)
  local n = math.floor(RATE * seconds)
  local cycles = math.floor(hz * seconds + 0.5)
  local step = cycles / n
  local tb = voiceTable(hz)
  local out = {}

  for i = 0, n do
    local trem = 1 + 0.05 * sinp(i / n * 2)
    out[i + 1] = voiceAt(tb, step * i) * trem
  end

  normalize(out, target or 0.5)
  return out
end

-- ---------------------------------------------------------------- guqin

--[[
  Cuerda pulsada: parciales con decaimiento propio y una pizca de
  inarmonicidad, que es lo que separa una cuerda real de un sintetizador.
  El roce de la púa es corto y suave, sin el chasquido del principio.
]]
local function pluck(from, to, seconds, target, slow)
  local n = math.floor(RATE * seconds)
  local out = {}
  local amps = { 1, 0.42, 0.22, 0.12, 0.07, 0.04 }
  local base = { 1.1, 1.7, 2.4, 3.1, 3.9, 4.8 }
  local k = slow or 1
  local decay = {}
  for i = 1, 6 do decay[i] = base[i] * k end
  local stretch = 0.00006
  local phase = {}

  for k = 1, 6 do phase[k] = k * 0.4 end

  local attack = RATE * 0.010
  local release = math.min(0.45, seconds * 0.30)
  local relStart = seconds - release

  for i = 0, n - 1 do
    local t = i / RATE
    local u = i / n
    local f = from * (to / from) ^ (u * u * (3 - 2 * u))

    local env = math.min(1, i / attack)
    -- Roce de púa: corto y flojo, no un chasquido.
    env = env * (1 + 0.18 * math.exp(-t * 48))
    if t > relStart then
      env = env * (0.5 + 0.5 * math.cos(math.pi * (t - relStart) / release))
    end

    local s = 0
    for k = 1, 6 do
      local fk = f * k * math.sqrt(1 + stretch * k * k)
      phase[k] = phase[k] + fk / RATE
      s = s + amps[k] * math.exp(-decay[k] * t) * sinp(phase[k])
    end
    out[i + 1] = s * env
  end

  room(out, 0.20)
  normalize(out, target or 0.6)
  return fadeEdges(out, 0.006, 0.05)
end

-- [[ Mezcla circular: lo que se sale por el final vuelve a entrar por el
-- principio. Así la pieza en bucle no tiene ni un hueco ni un salto. ]]
local function mixWrap(target, note, at)
  local n = #target
  for i = 1, #note do
    local j = (at + i - 1) % n + 1
    target[j] = target[j] + note[i]
  end
end

-- --------------------------------------------------------------- API

-- Los bytes de un tono, listos para guardar tal cual.
function audio.wav(tone)
  return wavBytes(contour(levelHz(tone.start), levelHz(tone.finish), 1.6, 0.66))
end

-- Las seis palabras: algo más cortas y con la voz más seca.
function audio.word(tone)
  return wavBytes(contour(levelHz(tone.start), levelHz(tone.finish), 1.05, 0.66))
end

-- Una altura sostenida, en bucle perfecto.
function audio.sustain(level, seconds)
  return wavBytes(drone(levelHz(level), seconds or 2.4, 0.5))
end

-- Un solo de guqin con el contorno de un tono.
function audio.pluck(tone)
  return wavBytes(pluck(levelHz(tone.start), levelHz(tone.finish), 2.6, 0.58))
end

--[[
  La pieza larga: los seis tonos, uno cada 2,4 s. Cada nota dura 3,6 s, o sea
  que su cola suena por encima de la siguiente y la última entra por el
  principio: el bucle es una frase que respira, no seis archivos pegados.
]]
function audio.piece(tones)
  local slot = 2.4
  local perNote = math.floor(RATE * slot)
  local total = perNote * #tones
  local out = {}
  for i = 1, total do out[i] = 0 end

  -- La nota dura casi el doble que su hueco y decae despacio: cuando entra la
  -- siguiente, la anterior todavía está sonando. Nunca hay un silencio entre
  -- dos notas, que era lo que se oía como corte.
  for index, tone in ipairs(tones) do
    local note = pluck(levelHz(tone.start), levelHz(tone.finish), slot * 1.75, 0.5, 0.34)
    mixWrap(out, note, (index - 1) * perNote)
  end

  normalize(out, 0.6)
  return wavBytes(out)
end

-- Devuelve un data URI (la página usa archivos, pero sigue disponible).
function audio.uri(tone)
  return "data:audio/wav;base64," .. base64(audio.wav(tone))
end

audio.rate = RATE
audio.levels = LEVELS

return audio
