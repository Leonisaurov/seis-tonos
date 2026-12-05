--[[
  El juego de las notas que caen (`guqin.html`).

  Mover dieciséis elementos por cuadro sería escribir dieciséis estilos cada vez.
  Aquí no: cada nota lleva su instante de golpe en `--t` (lo escribe Lua en el
  build) y el programa escribe **un** número por cuadro en la caja, `--reloj`.
  La posición la calcula CSS con una resta, así que el juego cuesta una escritura
  de estilo por cuadro y poco más.

  Lo demás es de libro: ventana de tolerancia, acierto y fallo, racha, y el mejor
  tanto en `store` para que se pueda volver mañana a batirlo. La nota fallada se
  oye igual: esto es para aprenderse la melodía, no para aprobar.

  Sin este archivo la página sigue siendo la partitura de siempre — el tablero se
  ve como una fila de notas y cada una suena al pulsarla.
]]

local CAIDA = 1500 -- ms que tarda una nota en recorrer el tablero
local TOLERANCIA = 240 -- ± ms para contar el golpe como acierto
local CLAVE = "qin.ritmo.mejor"

local caja, cronometro, notas = nil, nil, {}
local reloj, aciertos, fallos, racha, mejor = 0, 0, 0, 0, 0
-- Los cuatro números del marcador se buscan una vez al enlazar la página y se guardan
-- envueltos: buscarlos cada cuadro costaba cuatro consultas por cuadro, y el cuadro
-- corre dieciséis veces por segundo mientras dura la partida.
local ok, miss, rachaEl, mejorEl = nil, nil, nil, nil
-- `pendiente` es el índice de la primera nota que no ha pasado la línea. La pista
-- viene ordenada por tiempo, así que contar los fallos es avanzar un dedo por la
-- lista una vez por nota, no repasarla entera en cada cuadro.
local pendiente = 1
local vivo = false

local function texto(n) return tostring(math.floor(n)) end

local function cuenta() return #notas end

local function marcar(el, clase, ms)
  if el == nil then return end
  el:addClass(clase)
  timer.after(ms, function() if el ~= nil then el:removeClass(clase) end end)
end

local function pintar()
  if caja == nil then return end
  local ok = dom.query(".rv-ok")
  if ok ~= nil then ok.text = texto(aciertos) end
  local miss = dom.query(".rv-miss")
  if miss ~= nil then miss.text = texto(fallos) end
  local r = dom.query(".rv-racha")
  if r ~= nil then r.text = texto(racha) end
  local m = dom.query(".rv-mejor")
  if m ~= nil then m.text = mejor > 0 and texto(mejor) or "—" end
end

local function leerMejor()
  local v = tonumber(store.get(CLAVE))
  if v ~= nil and v > 0 then mejor = math.floor(v) end
end

-- La nota sin golpear de esa cuerda que esté más cerca de la línea. El `goto`
-- está aquí a propósito: es la forma en que Lua salta al final del bloque sin
-- meterse en el ámbito de los locales, y el traductor la tiene que reconocer.
local function buscar(cuerda)
  local elegida, mejorDelta = nil, TOLERANCIA + 1
  for i = 1, #notas do
    local n = notas[i]
    if n.hecha then goto yaestaba end
    if n.c ~= cuerda then goto yaestaba end
    local delta = n.t - reloj
    if delta < 0 then delta = -delta end
    if delta <= TOLERANCIA and delta < mejorDelta then
      elegida, mejorDelta = n, delta
    end
    ::yaestaba::
  end
  return elegida
end

local function fallar(n)
  -- Una nota ya resuelta no se vuelve a contar: `cuadro` pasa por la lista en
  -- orden de tiempo y puede encontrarse con una que se ACERTÓ antes. Sin esta
  -- guarda, acertar la primera y dejar pasar el resto daba 9 fallos sobre 9
  -- notas (el acierto contaba dos veces: una bien y otra al cruzar la línea).
  if n.hecha then return end
  n.hecha = true
  marcar(n.el, "rperdida", 300)
  -- La nota que se pasa suena igual que la acertada: es lo que promete el texto
  -- de la página y lo que hace falta para aprenderse la melodía sin instrumento.
  -- Pulsar en vacío ya sonaba; esto era lo único que se quedaba mudo.
  sound.play("audio/qin-" .. tostring(n.c) .. "-4.wav")
  fallos = fallos + 1
  racha = 0
end

local function acertar(n, limpio)
  n.hecha = true
  marcar(n.el, "rgolpe", 260)
  -- La racha larga no da puntos extra: da un ataque más suave, que es lo que
  -- hace un intérprete cuando ya está dentro de la pieza. El volumen va en la
  -- MISMA llamada que reproduce: `sound.volume` es global y actúa sobre el
  -- reproductor que ya suena, así que llamarlo después suavizaba la nota
  -- siguiente en vez de ésta.
  sound.play("audio/qin-" .. tostring(n.c) .. "-4.wav", limpio and 0.85 or 1)
  aciertos = aciertos + 1
  racha = racha + 1
  if aciertos > mejor then
    mejor = aciertos
    store.set(CLAVE, texto(mejor))
  end
end

-- Una pulsación de la cuerda `c`, venga de una tecla o de un dedo. Está aparte
-- porque en un móvil no hay teclas `1`–`7`: la calle tocada es la tecla.
local function golpear(c)
  if not vivo then return end
  local objetivo = buscar(c)
  if objetivo ~= nil then
    local delta = objetivo.t - reloj
    acertar(objetivo, delta < 90 and delta > -90)
  else
    -- Pulsación en vacío: suena igual (hay que oír lo que se pulsa) pero no suma;
    -- sólo corta la racha y cuenta como fallo.
    sound.play("audio/qin-" .. tostring(c) .. "-4.wav")
    fallos = fallos + 1
    racha = 0
  end
  pintar()
end

local function aviso(textoNuevo)
  local a = dom.query(".rsilencio")
  if a ~= nil then a.text = textoNuevo end
end

local terminar -- asignada abajo: `cuadro` la llama al acabar la última nota

-- Un fotograma. `timer.frame` pasa los milisegundos REALES desde que empezó la
-- partida, así que el reloj no se desvía aunque el navegador pierda cuadros (una
-- pestaña ocupada, un móvil lento). Antes se sumaba 60 fijos con `timer.every`,
-- y lo que se veía era la pieza a 16 fotogramas por segundo: las notas caían a
-- saltos de 12 px. Un Guitar Hero se juega a 60.
local function cuadro(ms)
  local t = tonumber(ms)
  if t ~= nil then reloj = -CAIDA + math.floor(t) end
  if caja ~= nil then caja:style("--reloj", texto(reloj)) end
  -- Lo que se pasó de la línea sin que nadie lo pulsara es un fallo. Se cuenta
  -- al pasar, una vez por nota, porque `hecha` lo impide.
  local hablo = 0 -- cuántas notas se pasaron en este cuadro
  while notas[pendiente] ~= nil and notas[pendiente].t < reloj - TOLERANCIA do
    local n = notas[pendiente]
    -- `fallar` ya ignora las resueltas; el aviso de «se pintó algo» se cuenta
    -- sólo cuando de verdad se sumó un fallo, o el marcador se repintaría de más.
    if not n.hecha then
      fallar(n)
      hablo = hablo + 1
    end
    pendiente = pendiente + 1
  end
  -- La cuenta se pinta aquí y no en cada tecla: si nadie pulsa nada, el marcador
  -- tiene que bajar solo, que es lo que le pasa a una nota que se pasó.
  if hablo > 0 then pintar() end
  if #notas > 0 and reloj > notas[#notas].t + TOLERANCIA + 500 then terminar() end
  return true
end

terminar = function()
  if cronometro ~= nil then
    timer.clear(cronometro)
    cronometro = nil
  end
  vivo = false
  sound.stop()
  local boton = dom.query(".rplay")
  if boton ~= nil then boton.text = "Empezar" end
  if caja ~= nil then caja:removeClass("juego") end
  local total = cuenta()
  if total > 0 then
    local veredicto
    if fallos == 0 then
      veredicto = " entera, sin un solo fallo."
    elseif aciertos * 10 >= total * 7 then
      veredicto = " — ya te la sabes."
    else
      veredicto = " — vuelve a por ella mirando las calles, no la línea."
    end
    aviso(texto(aciertos) .. " de " .. texto(total) .. " notas" .. veredicto)
  end
  pintar()
end

-- Lee la pieza elegida del DOM: el orden lo decide el `--t` del build, no aquí.
local function elegir()
  -- Qué pieza se juega: con un selector, no con la propiedad `checked`. El puente de
  -- DOM expone métodos (`attr`, `all`, `closest`) y unos pocos valores, y `checked` es
  -- una propiedad *viva* del elemento: `attr("checked")` diría siempre la pieza que
  -- vino escrita en el HTML, aunque el usuario haya cambiado. `:checked` sí sigue al
  -- usuario, y es justo lo que mira el CSS de `lua/ritmo.lua` para elegir pista.
  -- Las pistas llevan el ID de la pieza (`rpista-escalera`), no el número: el
  -- `value` del radio es la posición (1..3) y sirve para saber cuál está marcada.
  -- Se cruzan los dos con el ORDEN de los radios y el de las pistas, que es el
  -- mismo del build. Antes se buscaba `.rpista-1` y no existía: elegir caía
  -- siempre en la primera pista y el CSS no mostraba ninguna.
  local radios = dom.all("input[name=ritmo]")
  local marcada = dom.query("input[name=ritmo]:checked")
  local indice = 1
  if marcada ~= nil then
    for i = 1, #radios do
      if radios[i] == marcada then indice = i end
    end
  end
  local pistas = dom.all(".rpista")
  local nueva = pistas[indice] or pistas[1]
  if nueva == nil then return false end
  -- Y que el radio marcado y la pista en juego sean el MISMO índice: si la
  -- página trae otro orden, el CSS de `:has()` y esto se separarían.
  local n = tostring(indice)
  -- La marca de «ésta es la que se juega» se mueve aquí, no en CSS: el programa
  -- ya tiene que leer la pista para colocar las notas.
  local anteriores = dom.all(".rpista.enjuego")
  for i = 1, #anteriores do
    if anteriores[i] ~= nueva then anteriores[i]:removeClass("enjuego") end
  end
  nueva:addClass("enjuego")
  notas = {}
  local celdas = nueva:all(".rn")
  for i = 1, #celdas do
    local el = celdas[i]
    local t = tonumber(el:attr("data-t"))
    local c = tonumber(el:attr("data-c"))
    if t ~= nil and c ~= nil then
      notas[#notas + 1] = { el = el, t = math.floor(t), c = math.floor(c), hecha = false }
    end
  end
  table.sort(notas, function(a, b) return a.t < b.t end)
  return #notas > 0
end

local function empezar()
  if not elegir() then return end
  aciertos, fallos, racha = 0, 0, 0
  reloj = -CAIDA
  if caja ~= nil then caja:addClass("juego") end
  local boton = dom.query(".rplay")
  if boton ~= nil then boton.text = "Parar" end
  vivo = true
  aviso("")
  pintar()
  if caja ~= nil then caja:style("--reloj", texto(reloj)) end
  -- El reloj de la partida es el del fotograma, no un contador de cuadros: si
  -- una pestaña se atasca 200 ms, al volver el reloj está donde debe y no 200 ms
  -- atrás. La tolerancia del golpe se mide contra ese mismo reloj.
  cronometro = timer.frame(cuadro)
end

dom.ready(function()
  caja = dom.query(".rcaja")
  if caja == nil then return end -- la portada y el cantonés no tienen tablero
  ok = dom.query(".rv-ok")
  miss = dom.query(".rv-miss")
  rachaEl = dom.query(".rv-racha")
  mejorEl = dom.query(".rv-mejor")
  leerMejor()
  elegir()
  pintar()

  local boton = dom.query(".rplay")
  if boton ~= nil then
    boton:on("click", function()
      if vivo then terminar() else empezar() end
    end)
  end

  local radios = dom.all("input[name=ritmo]")
  for i = 1, #radios do
    radios[i]:on("change", function()
      if vivo then terminar() end
      elegir()
      if caja ~= nil then caja:style("--reloj", "-99999") end
    end)
  end

  win.on("keydown", function(ev)
    local k = ev.key
    if k == nil then return end
    local destino = ev.target
    if destino ~= nil and (destino.tag == "input" or destino.tag == "textarea") then return end
    local n = tonumber(k)
    if n == nil or n < 1 or n > 7 then return end
    golpear(math.floor(n))
    ev:prevent()
  end)

  -- Y el dedo. En un móvil no hay teclas, y el tablero es lo único que se ve: sin
  -- esto el juego no se podía jugar en el sitio donde se juega. Se toca la calle,
  -- que es la cuerda; con ratón funciona igual y estorba poco, porque las notas
  -- que caen ya son enlaces y el golpe sólo cuenta con la partida en marcha.
  -- Se escucha en el `body` y se mira si el punto cae en una calle, como el
  -- barrido del guqin: `.rcalle` es `pointer-events: none` (`aria-hidden`), así
  -- que el punto real es la caja o una nota.
  local function calleDe(x, y)
    if caja == nil then return nil end
    local c = caja:box()
    if x < c.x or x > c.x + c.w or y < c.y or y > c.y + c.h then return nil end
    local n = math.floor((x - c.x) / (c.w / 7)) + 1
    if n < 1 then n = 1 elseif n > 7 then n = 7 end
    return n
  end

  dom.on(dom.body(), "pointerdown", function(ev)
    if not vivo then return end
    if caja == nil or not caja:hasClass("juego") then return end
    local n = calleDe(ev.x, ev.y)
    if n == nil then return nil end
    golpear(n)
    ev:prevent()
  end)

  -- La pestaña oculta para la partida: un temporizador seguiría sonando en otra
  -- aplicación, y eso no se hace.
  win.on("visibilitychange", function()
    if dom.hidden() and vivo then terminar() end
  end)
end)
