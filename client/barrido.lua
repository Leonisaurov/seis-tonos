--[[
  El barrido del guqin.

  Presionar una cuerda y arrastrar el dedo (o el ratón) cruzando las demás hace
  que suenen todas, una detrás de otra. Es lo que esta página no podía hacer
  con HTML y CSS: el enlace `href` → `<iframe>` dispara al soltar, y un toque
  que empieza en una cuerda y termina en otra no es el clic de nadie.

  Aquí se toca con la pila de `Audio` (el mismo WAV, sin navegar marcos) y se
  anula el clic que vendría detrás, para que la última cuerda no suene dos
  veces. Con el teclado no se pasa por aquí: `Enter` sobre el enlace sigue
  sonando como siempre, y sin JavaScript la página hace exactamente lo de antes.
]]

local tocando = false
local ultima = nil

local function cuerda_en(x, y)
  local punto = dom.point(x, y)
  if punto == nil then return nil end
  return punto:closest(".qin-hit")
end

local function sonar(el)
  local pista = el:attr("href")
  if type(pista) ~= "string" then return end
  sound.play(pista)
  -- La tecla vibra mientras suena; la clase la quita el propio temporizador.
  el:addClass("sonando")
  timer.after(320, function() el:removeClass("sonando") end)
end

dom.on(dom.body(), "pointerdown", function(ev)
  local el = cuerda_en(ev.x, ev.y)
  if el == nil then return end
  tocando = true
  ultima = el
  sonar(el)
  -- Que no se seleccione texto ni se arrastre el enlace.
  ev:prevent()
end)

dom.on(dom.body(), "pointermove", function(ev)
  if not tocando then return end
  local el = cuerda_en(ev.x, ev.y)
  if el == nil or el == ultima then return end
  ultima = el
  sonar(el)
end)

local function soltar()
  tocando = false
  ultima = nil
end

dom.on(dom.body(), "pointerup", soltar)
dom.on(dom.body(), "pointercancel", soltar)
-- No se escucha `pointerleave` en el body: durante un arrastre con ratón el
-- navegador lo dispara también al pasar de una zona a otra, y cortaba el barrido
-- en el primer movimiento. Salir de las cuerdas se detecta solo: `cuerda_en`
-- devuelve nil y no suena nada.
win.on("blur", soltar)

-- El clic que llega después de un barrido no debe repetir la última nota.
dom.on(dom.body(), "click", function(ev)
  if not tocando then return end
  local destino = ev.target
  if destino and destino:closest(".qin-hit") then ev:prevent() end
end)
