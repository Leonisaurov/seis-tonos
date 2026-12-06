--[[
  El barrido del guqin.

  Presionar una cuerda y arrastrar el dedo (o el ratón) cruzando las demás hace
  que suenen todas, una detrás de otra. Es lo que esta página no puede hacer con
  HTML y CSS solos: un toque que empieza en una cuerda y termina en otra no es
  el clic de nadie.

  Se toca con la pila de `Audio` (`sound.play`). En el puntero la nota suena en
  `pointerdown`, para que el barrido sea continuo; el `click` que llega después
  se ignora. En el teclado no hay `pointerdown`: el `Enter` de un botón enfocado
  emite un `click` y se suena ahí. Un solo camino, sin marcos que navegar.
]]

local tocando = false
local ultima = nil
-- La zona cuya nota sonó ya en el `pointerdown`: su `click` no debe repetirla.
-- Se guarda el elemento, no un booleano, porque tras un barrido el clic puede
-- caer en otro sitio (o no llegar): con una marca suelta, el `Enter` siguiente
-- se habría comido.
local sono_el_dedo = nil

local function cuerda_en(x, y)
  local punto = dom.point(x, y)
  if punto == nil then return nil end
  return punto:closest(".qin-hit")
end

local function sonar(el)
  local pista = el:attr("data-nota")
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
  sono_el_dedo = el
  ultima = el
  sonar(el)
  -- Que no se seleccione texto ni se arrastre nada.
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
-- Si el gesto se cancela no habrá clic: la marca no debe quedarse encendida y
-- tragarse el clic de la próxima vez.
dom.on(dom.body(), "pointercancel", function()
  soltar()
  sono_el_dedo = nil
end)
-- No se escucha `pointerleave` en el body: durante un arrastre con ratón el
-- navegador lo dispara también al pasar de una zona a otra, y cortaba el barrido
-- en el primer movimiento. Salir de las cuerdas se detecta solo: `cuerda_en`
-- devuelve nil y no suena nada.
win.on("blur", function()
  soltar()
  sono_el_dedo = nil
end)

-- El `click` es el camino del teclado (`Enter`/`Espacio` sobre el botón) y el
-- cierre del toque. `pointerup` ya dejó `tocando` a false, así que se mira la
-- marca del `pointerdown`, no `tocando`.
dom.on(dom.body(), "click", function(ev)
  local destino = ev.target
  local el = destino ~= nil and destino:closest(".qin-hit") or nil
  local ya_sono = el ~= nil and el == sono_el_dedo
  sono_el_dedo = nil
  if el == nil or ya_sono then return end
  sonar(el)
end)
