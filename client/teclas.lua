--[[
  Las cuerdas al aire con el teclado.

  Las teclas 1 a 7 son las siete cuerdas, en el orden de la página (sol2, la2,
  do3, re3, mi3, sol3, la3). Se toca el centro de la cuerda, que es donde suena
  redondo. Con `q` y `w` se baja y se sube al punto vecino, y con la tecla de la
  nota se oye la altura de referencia de la página.

  Es puro añadido: sin JavaScript no suena nada, y este programa tampoco existe.
  Con él, el teclado toca las mismas cuerdas que el dedo o el ratón.
]]

local cuerda = 1
local punto = 4

--[[
  El punto elegido sobrevive a la recarga: es una preferencia de la mano, no un
  dato de la página. `store` es localStorage; si el navegador lo bloquea, `get`
  da nil y `set` no hace nada, así que se sigue tocando igual.
]]
local function guardar()
  store.set("qin.cuerda", tostring(cuerda))
  store.set("qin.punto", tostring(punto))
end

local function recuperar()
  local s = tonumber(store.get("qin.cuerda"))
  if s ~= nil and s >= 1 and s <= 7 then cuerda = math.floor(s) end
  local p = tonumber(store.get("qin.punto"))
  if p ~= nil and p >= 1 and p <= 7 then punto = math.floor(p) end
  local letrero = dom.query(".qin-estado")
  if letrero ~= nil then letrero.text = tostring(cuerda) .. " · " .. tostring(punto) end
end

local function pista(s, p)
  return "audio/qin-" .. tostring(s) .. "-" .. tostring(p) .. ".wav"
end

local function tocar(s, p)
  guardar()
  sound.play(pista(s, p))
  -- Se ve qué suena: la zona correspondiente del instrumento lo marca.
  local hit = dom.query(".qin-hit.qs" .. tostring(s) .. ".qp" .. tostring(p))
  if hit ~= nil then
    hit:addClass("sonando")
    timer.after(320, function() hit:removeClass("sonando") end)
  end
  local letrero = dom.query(".qin-estado")
  if letrero ~= nil then
    letrero.text = tostring(s) .. " · " .. tostring(p)
  end
end

-- Un `input` que escribe (texto, búsqueda, número…) se queda con la tecla. Un
-- radio, una casilla o un botón no escriben: si nos apartáramos de todo `input`,
-- tras elegir una pieza con el ratón el foco queda en el radio y `1`–`7` dejan de
-- sonar hasta pulsar en otro sitio. Es la misma regla que `client/ritmo.lua`.
local function escribe(destino)
  if destino == nil or destino.tag ~= "input" then return false end
  local tipo = destino:attr("type")
  return tipo ~= "radio" and tipo ~= "checkbox" and tipo ~= "button"
end

dom.ready(function()
  -- La portada no tiene guqin: este programa no tiene nada que hacer allí. Sin
  -- esta salida, `1`–`7` sonaban invisibles y el espacio reproducía un WAV y
  -- llamaba `prevent()`, así que la página dejaba de desplazarse.
  if dom.query(".qin") == nil then return end
  recuperar()
  win.on("keydown", function(ev)
    local k = ev.key
    if k == nil or k == "" then return end
    -- Que no se cueza cuando se escribe en un campo.
    local destino = ev.target
    if escribe(destino) then return end
    if destino and destino.tag == "textarea" then return end

    -- Con el juego del tablero en marcha, las teclas `1`–`7` son del juego:
    -- `client/ritmo.lua` las usa para golpear y reproduce él la cuerda. Sin esta
    -- guarda sonaban dos veces (una por cada programa) y además la tecla movía
    -- la cuerda y el punto del guqin, que es lo que el juego no debe tocar.
    if dom.query(".rcaja.juego") ~= nil then return end

    local n = tonumber(k)
    if n ~= nil and n >= 1 and n <= 7 then
      cuerda = math.floor(n)
      tocar(cuerda, punto)
      ev:prevent()
      return
    end
    -- La barra espaciadora suena la cuerda actual, pero no le roba la tecla a
    -- un mando: sobre un botón o un enlace el espacio es «pulsar», no «tocar».
    local mando = destino ~= nil and (
      destino.tag == "button" or destino.tag == "a" or destino.tag == "select"
      or escribe(destino) or destino:closest("button") ~= nil or destino:closest("a") ~= nil)
    if k == "q" or k == "Q" then
      if punto > 1 then punto = punto - 1 end
      tocar(cuerda, punto)
      ev:prevent()
    elseif k == "w" or k == "W" then
      if punto < 7 then punto = punto + 1 end
      tocar(cuerda, punto)
      ev:prevent()
    elseif k == " " and not mando then
      tocar(cuerda, punto)
      ev:prevent()
    end
  end)
end)
