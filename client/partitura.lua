--[[
  Reproducir una pieza entera.

  El botón de cada pieza va enfocando nota por nota, a su tempo. Todo lo demás
  lo hace el CSS que ya estaba: la nota enfocada brilla, la siguiente late, la
  cola sin tocar se atenúa y el punto final se enciende al acabar. El programa
  de Lua sólo mueve el foco y suena el WAV de cada nota, que es el mismo
  archivo que lleva su `data-nota`.

  Sin JavaScript no hay botón (lo decide `lua/client.lua` al generar la página)
  y la partitura se toca a mano, nota a nota, como siempre.
]]

-- Duración de cada nota en la reproducción. Siete centésimas de segundo más
-- larga que un pulso de metrónomo a 84: deja oír el ataque de la cuerda.
local DUR = 700
local aires = 120

local activo = nil

local function Botones()
  return dom.all(".pplay")
end

--[[
  Dos programas en la misma página: si el juego está en marcha, empezar la
  partitura lo para. Antes seguían los dos —el juego moviendo el foco de sus
  notas y sonando, la partitura arrastrando el scroll y robándole las teclas— y
  no había forma de saber qué mandaba. El botón del juego sabe pararse solo; se le
  da el clic que daría una persona.
]]
local function pararJuego()
  local caja = dom.query(".rcaja")
  if caja == nil or not caja:hasClass("juego") then return end
  local boton = dom.query(".rplay")
  if boton ~= nil then boton:click() end
end

local function parar()
  if activo ~= nil then
    timer.clear(activo.tiempo)
    activo = nil
  end
  for _, boton in ipairs(Botones()) do
    boton.text = "Sonar"
    -- El nombre accesible sigue al texto: al parar vuelve a «Reproducir».
    boton:attr("aria-label", "Reproducir " .. tostring(boton:attr("data-nombre")) ..
      " de principio a fin")
    boton:removeClass("playing")
  end
end

local function reproducir(bloque, boton)
  local notas = bloque:all(".sn")
  local total = #notas
  if total == 0 then return end
  local i = 1

  local function paso()
    if activo == nil then return end
    if i > total then
      -- La última nota se queda enfocada: `fin` se enciende solo por CSS.
      parar()
      return
    end
    local nota = notas[i]
    i = i + 1
    nota:focus()
    nota:scroll()
    local pista = nota:attr("data-nota")
    if type(pista) == "string" then sound.play(pista) end
    activo.tiempo = timer.after(DUR, paso)
  end

  parar()
  pararJuego()
  activo = { bloque = bloque, tiempo = 0 }
  boton.text = "Parar"
  -- El nombre accesible sigue al texto: «Parar» mientras suena.
  boton:attr("aria-label", "Parar " .. tostring(boton:attr("data-nombre")))
  boton:addClass("playing")
  -- Un poco de aire antes de la primera nota, como al levantar la mano.
  activo.tiempo = timer.after(aires, paso)
end

dom.ready(function()
  for _, boton in ipairs(Botones()) do
    local id = boton:attr("data-pieza")
    if type(id) ~= "string" then
      boton.disabled = true
    else
      local bloque = dom.query(".piece-" .. id)
      if bloque == nil then
        boton.disabled = true
      else
        boton:on("click", function(ev)
          ev:prevent()
          if activo ~= nil and activo.bloque == bloque then
            parar()
          else
            reproducir(bloque, boton)
          end
        end)
      end
    end
  end
end)

-- Escapa corta la reproducción aunque el foco esté en otra parte.
win.on("keydown", function(ev)
  if ev.key == "Escape" and activo ~= nil then parar() end
end)

--[[
  Si la pestaña se va, la pieza se para. Un temporizador seguiría moviendo el
  foco y sonando WAVs en una página que nadie mira, y en móvil eso gasta batería
  y despierta el audio cuando el usuario ya está en otra app.
]]
win.on("visibilitychange", function()
  if dom.hidden() and activo ~= nil then parar() end
end)
