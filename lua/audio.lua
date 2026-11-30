--[[
  Sintetiza el audio de cada tono y lo entrega como data URI WAV.
  Todo se calcula aquí, en Lua: el navegador solo tiene que reproducirlo.
]]

local audio = {}

local RATE = 8000
local SECONDS = 0.78
local SAMPLES = math.floor(RATE * SECONDS)

-- Cinco alturas de la voz, en hercios, de grave a agudo.
local LEVELS = { 104, 131, 160, 194, 228 }

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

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

local function samples(start_level, finish_level)
  local from = LEVELS[start_level] or LEVELS[3]
  local to = LEVELS[finish_level] or LEVELS[3]
  local body = {}
  local phase = 0
  local attack = RATE * 0.05
  local release = RATE * 0.16

  for i = 0, SAMPLES - 1 do
    local t = i / SAMPLES

    -- Deslizamiento exponencial: suena natural para subir y bajar.
    local pitch = from * (to / from) ^ t
    pitch = pitch * (1 + 0.014 * math.sin(t * SECONDS * math.pi * 2 * 5.2))

    phase = phase + pitch / RATE
    local wave = math.sin(phase * math.pi * 2)

    local envelope = 1
    if i < attack then envelope = i / attack end
    if i > SAMPLES - release then
      envelope = (SAMPLES - i) / release
    end
    -- Un poco de segundo armónico da cuerpo a la voz.
    wave = (wave + 0.22 * math.sin(phase * math.pi * 4)) / 1.22

    local value = 128 + math.floor(wave * envelope * 108)
    if value < 0 then value = 0 end
    if value > 255 then value = 255 end
    body[#body + 1] = string.char(value)
  end

  return table.concat(body)
end

local cache = {}

-- Los bytes del WAV, listos para guardar tal cual.
function audio.wav(tone)
  local data = samples(tone.start, tone.finish)
  local header = "RIFF"
    .. le32(36 + #data)
    .. "WAVE"
    .. "fmt " .. le32(16) .. le16(1) .. le16(1)
    .. le32(RATE) .. le32(RATE) .. le16(1) .. le16(8)
    .. "data" .. le32(#data)
  return header .. data
end

-- Devuelve un data URI listo para el atributo src de un audio.
function audio.uri(tone)
  local key = tone.tone .. "-" .. tone.start .. "-" .. tone.finish
  if cache[key] then return cache[key] end
  local uri = "data:audio/wav;base64," .. base64(audio.wav(tone))
  cache[key] = uri
  return uri
end

return audio
