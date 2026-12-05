--[[
  El juego de las notas que caen (`guqin.html`).

  Mover dieciséis elementos por cuadro sería escribir dieciséis estilos cada vez.
  Aquí no: cada nota lleva su instante de golpe en `--t` (lo escribe Lua en el
  build) y el programa escribe **un** número por cuadro en la caja, `--reloj`.
  La posición la calcula CSS con una resta, así que el juego cuesta una escritura
  de estilo por cuadro y poco más.

  Dos modos sobre el mismo tablero:

  - **Práctica** (el de siempre): cuenta aciertos, fallos, racha y guarda el
    mejor tanto. No se pierde, y la nota fallada se oye igual: está para
    aprenderse la melodía.
  - **Concierto** (el de verdad): tres vidas, puntuación que crece con el combo y
    bonus por acertar en el centro del instante. A la tercera nota perdida, se
    acabó, y queda el récord de esa pieza en `store`.

  Sin este archivo la página sigue siendo la partitura de siempre — el tablero se
  ve como una fila de notas y cada una suena al pulsarla.
]]

local CAIDA = 1500 -- ms que tarda una nota en recorrer el tablero
local TOLERANCIA = 240 -- ± ms para contar el golpe como acierto
local LIMPIO = 90 -- ± ms para el golpe «en el centro», que vale más
local CLAVE = "qin.ritmo.mejor"
local CLAVE_RECORD = "qin.ritmo.record"

--[[
  Puntos del modo concierto: base por nota, más un bonus por el centro del
  instante, todo multiplicado por el combo. Los números importan menos que su
  forma: acertar seguido paga más que acertar de uno en uno, y acertar en el
  centro paga el doble. Así una partida limpia vale bastante más que una partida
  a trompicones, que es lo que hace querer repetirla.
]]
local PUNTOS_NOTA = 100
local PUNTOS_CENTRO = 100

local caja, cronometro, notas = nil, nil, {}
local reloj, aciertos, fallos, racha, mejor = 0, 0, 0, 0, 0
-- Estado del modo concierto: puntos de la partida, récord de la pieza, vidas que
-- quedan y en qué modo se está jugando (`vidasMax` = 0 es práctica).
local puntos, record, vidas, vidasMax = 0, 0, 0, 0
-- `perdida` es «se acabaron las vidas» y `completa` es «llegó al final de la
-- pieza». Son dos cosas distintas de «el jugador pulsó Parar», y el aviso las
-- cuenta por separado: decir «pieza entera» a quien paró a la mitad es mentirle.
local concierto, perdida, completa = false, false, false
local piezaId = "escalera"
-- Marca del `pointerdown` en una nota: su `click` no debe navegar el `<iframe>`.
local golpe_en_nota = false
-- Los números del marcador se buscan una vez al enlazar la página y se guardan
-- envueltos: buscarlos cada cuadro costaba consultas dentro del bucle del juego.
local okEl, missEl, rachaEl, mejorEl = nil, nil, nil, nil
local puntosEl, multEl, crechaEl, vidasEl, recordEl = nil, nil, nil, nil, nil
-- `pendiente` es el índice de la primera nota que no ha pasado la línea. La pista
-- viene ordenada por tiempo, así que contar los fallos es avanzar un dedo por la
-- lista una vez por nota, no repasarla entera en cada cuadro.
local pendiente = 1
local vivo = false

--[[
  La partitura y el juego comparten página y oído. Si el juego ya está en marcha,
  pulsar una nota de la partitura lo para: el que empieza manda. Se mira la caja
  porque el estado del juego vive aquí al lado, no en `partitura.lua`; la clase
  `.juego` es la fuente única de «hay partida».
]]
local function pararPartitura()
  if dom.query(".pplay.playing") ~= nil then
    -- El primer mando con `data-nombre` es el que está sonando; `parar()` del
    -- otro programa recorre todos y se encarga de los demás.
    for _, boton in ipairs(dom.all(".pplay")) do
      if boton:hasClass("playing") then
        boton:click()
        break
      end
    end
  end
end

local terminar -- asignada abajo: `fallar`, `golpear` y `cuadro` la llaman

local function texto(n) return tostring(math.floor(n)) end

local function cuenta() return #notas end

--[[
  El multiplicador del combo. `n` es cuántas notas lleva la racha CONTANDO la que
  se va a sumar: la primera vale ×1, la segunda ×2, la cuarta ×3 y la octava ×4.
  Tope, porque si no una racha larga acabaría valiendo más que la pieza entera.
]]
local function multiplicador(n)
  if n >= 8 then return 4 end
  if n >= 4 then return 3 end
  if n >= 2 then return 2 end
  return 1
end

local function marcar(el, clase, ms)
  if el == nil then return end
  el:addClass(clase)
  timer.after(ms, function() if el ~= nil then el:removeClass(clase) end end)
end

local function vidasTexto()
  local llenas = {}
  for i = 1, vidasMax do
    llenas[#llenas + 1] = i <= vidas and "♥" or "♡"
  end
  return table.concat(llenas, "")
end

--[[
  El marcador se pinta de una vez, con los elementos ya buscados. Antes se
  buscaban los cuatro números con `dom.query` en cada `pintar()`, y `pintar` se
  llama al menos una vez por nota y otra por fallo: eran consultas al DOM dentro
  del bucle del juego.
]]
local function pintar()
  if caja == nil then return end
  if okEl ~= nil then okEl.text = texto(aciertos) end
  if missEl ~= nil then missEl.text = texto(fallos) end
  if rachaEl ~= nil then rachaEl.text = texto(racha) end
  if mejorEl ~= nil then mejorEl.text = mejor > 0 and texto(mejor) or "—" end
  if not concierto then return end
  if puntosEl ~= nil then puntosEl.text = texto(puntos) end
  if crechaEl ~= nil then crechaEl.text = texto(racha) end
  if multEl ~= nil then
    -- Lo que va a valer la PRÓXIMA nota, que es lo que el jugador necesita saber
    -- antes de pulsar, no lo que valió la última.
    local m = multiplicador(racha + 1)
    multEl.text = "×" .. texto(m)
    if m > 1 then multEl:addClass("activo") else multEl:removeClass("activo") end
  end
  if vidasEl ~= nil then vidasEl.text = vidasTexto() end
  if recordEl ~= nil then recordEl.text = record > 0 and texto(record) or "—" end
end

--[[
  Un resumen para el lector de pantalla. El marcador tiene nueve cifras y leerlas
  todas en cada golpe es peor que no leer ninguna, así que se anuncia sólo lo que
  cambia: el último resultado y el estado. Va al `role="status"` que ya existe
  (`.rsilencio`), así que no hay un segundo nodo vivo.
]]
local function anunciar(cambio)
  local a = dom.query(".rsilencio")
  if a == nil then return end
  local estado
  if concierto then
    estado = texto(vidas) .. " de " .. texto(vidasMax) .. " vidas, " .. texto(puntos) .. " puntos"
  else
    estado = "racha " .. texto(racha)
  end
  a.text = cambio .. " · aciertos " .. texto(aciertos) .. ", fallos " .. texto(fallos) .. ", " .. estado
end

local function numero(clave)
  local v = tonumber(store.get(clave))
  if v ~= nil and v > 0 then return math.floor(v) end
  return 0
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

-- Una vida menos y, si era la última, el final. Está aparte porque lo gastan las
-- dos formas de fallar (dejar pasar la nota y pulsar en vacío) y tiene que contar
-- igual en las dos.
local function quitarVida()
  if not concierto or vidas <= 0 then return end
  vidas = vidas - 1
  if vidas <= 0 then
    perdida = true
    terminar()
  end
end

--[[
  La nota que se pasa sin tocar. En práctica sólo cuenta; en concierto cuesta una
  vida, y con la última se acaba la partida.
]]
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
  sound.play(n.url)
  fallos = fallos + 1
  racha = 0
  quitarVida()
  if vivo then anunciar("Nota perdida") end
end

--[[
  Puntos de un acierto. `centro` es haber caído dentro de ±`LIMPIO` ms del
  instante exacto: dobla la nota. El combo multiplica, y se aplica ANTES de sumar
  la racha nueva, porque la primera nota de una racha vale ×1 y la segunda ×2,
  como en cualquier juego de este tipo.
]]
local function sumar(centro)
  local base = PUNTOS_NOTA + (centro and PUNTOS_CENTRO or 0)
  puntos = puntos + base * multiplicador(racha + 1)
end

local function acertar(n, limpio)
  n.hecha = true
  marcar(n.el, "rgolpe", 260)
  -- La racha larga no da puntos extra: da un ataque más suave, que es lo que hace
  -- un intérprete cuando ya está dentro de la pieza. El volumen va en la MISMA
  -- llamada que reproduce: `sound.volume` es global y actúa sobre el reproductor
  -- que ya suena, así que llamarlo después suavizaba la nota siguiente en vez de
  -- ésta.
  sound.play(n.url, limpio and 0.85 or 1)
  if concierto then sumar(limpio) end
  aciertos = aciertos + 1
  racha = racha + 1
  if not concierto and aciertos > mejor then
    mejor = aciertos
    store.set(CLAVE, texto(mejor))
  end
  anunciar(limpio and "En el centro" or "Acierto")
end

-- Una pulsación de la cuerda `c`, venga de una tecla o de un dedo. Está aparte
-- porque en un móvil no hay teclas `1`–`7`: la calle tocada es la tecla.
local function golpear(c)
  if not vivo then return end
  local objetivo = buscar(c)
  if objetivo ~= nil then
    local delta = objetivo.t - reloj
    local centro = delta < LIMPIO and delta > -LIMPIO
    acertar(objetivo, centro)
  else
    -- Pulsación en vacío: suena igual (hay que oír lo que se pulsa) pero no suma;
    -- sólo corta la racha y cuenta como fallo. En concierto también cuesta una
    -- vida: pulsar de más es tan caro como no pulsar.
    sound.play("audio/qin-" .. tostring(c) .. "-4.wav")
    fallos = fallos + 1
    racha = 0
    quitarVida()
    if not vivo then return end
    anunciar("Pulsación en vacío")
  end
  pintar()
end

local function aviso(textoNuevo)
  local a = dom.query(".rsilencio")
  if a ~= nil then a.text = textoNuevo end
end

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
      -- La última vida se fue en esta nota: `terminar` ya paró el juego y el
      -- fotograma no puede seguir tocando el marcador de una partida muerta.
      if not vivo then return end
      hablo = hablo + 1
    end
    pendiente = pendiente + 1
  end
  -- La cuenta se pinta aquí y no en cada tecla: si nadie pulsa nada, el marcador
  -- tiene que bajar solo, que es lo que le pasa a una nota que se pasó.
  if hablo > 0 then pintar() end
  if #notas > 0 and reloj > notas[#notas].t + TOLERANCIA + 500 then
    completa = true
    terminar()
  end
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
  if concierto then
    if perdida then
      -- `fallos` es cuántas notas se perdieron, no el número de nota: decir «en
      -- la nota 3» cuando son tres fallos en cualquier sitio se lee mal.
      aviso("Sin vidas tras " .. texto(fallos) .. " fallos, con " .. texto(puntos) .. " puntos.")
    elseif total > 0 and completa then
      aviso("Pieza entera con " .. texto(vidas) .. " de " .. texto(vidasMax) .. " vidas: " .. texto(puntos) .. " puntos.")
    else
      aviso("Paraste a mitad con " .. texto(puntos) .. " puntos.")
    end
    if puntos > record then
      record = puntos
      store.set(CLAVE_RECORD .. "." .. piezaId, texto(record))
    end
  elseif total > 0 and not completa then
    aviso("Paraste a mitad con " .. texto(aciertos) .. " de " .. texto(total) .. " notas.")
  elseif total > 0 then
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
  perdida, completa = false, false
  pintar()
end

-- La pista elegida y sus notas. El orden lo decide el `--t` del build, no aquí.
local function leerNotas(nueva)
  notas = {}
  -- El dedo que recorre la lista vuelve al principio: sin esto, rejugar la MISMA
  -- pieza dejaba `pendiente` al final de la lista anterior y la segunda partida
  -- no contaba ni un fallo (se quedaba en «0 de 9» con las tres vidas intactas).
  pendiente = 1
  local celdas = nueva:all(".rn")
  for i = 1, #celdas do
    local el = celdas[i]
    local t = tonumber(el:attr("data-t"))
    local c = tonumber(el:attr("data-c"))
    if t ~= nil and c ~= nil then
      -- El WAV lo decide el build en el `href` (su punto depende de la pieza).
      local url = el:attr("href")
      notas[#notas + 1] = {
        el = el, t = math.floor(t), c = math.floor(c), hecha = false,
        url = type(url) == "string" and url or ("audio/qin-" .. tostring(c) .. "-4.wav"),
      }
    end
  end
  table.sort(notas, function(a, b) return a.t < b.t end)
  return #notas > 0
end

-- Lee la pieza elegida del DOM.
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
  -- La marca de «ésta es la que se juega» se mueve aquí, no en CSS: el programa
  -- ya tiene que leer la pista para colocar las notas.
  local anteriores = dom.all(".rpista.enjuego")
  for i = 1, #anteriores do
    if anteriores[i] ~= nueva then anteriores[i]:removeClass("enjuego") end
  end
  nueva:addClass("enjuego")
  -- El récord es de la PIEZA, no del juego: una pieza de nueve notas y otra de
  -- dieciséis no se pueden comparar con el mismo número.
  local id = nueva:attr("data-pieza")
  if id ~= nil and id ~= "" then piezaId = id end
  record = numero(CLAVE_RECORD .. "." .. piezaId)
  return leerNotas(nueva)
end

--[[
  Qué modo está marcado. Igual que con la pieza: `:checked` sigue al usuario y el
  `value` del radio es la posición. Las vidas del modo las escribe el build en
  `data-vidas` del radio (0 = práctica), así que el programa no repite la tabla.
]]
local function modoElegido()
  local radios = dom.all("input[name=modo]")
  local marcada = dom.query("input[name=modo]:checked")
  local indice = 1
  if marcada ~= nil then
    for i = 1, #radios do
      if radios[i] == marcada then indice = i end
    end
  end
  local radio = radios[indice] or radios[1]
  local v = radio ~= nil and tonumber(radio:attr("data-vidas")) or 0
  return v ~= nil and math.floor(v) or 0
end

local function reiniciar()
  aciertos, fallos, racha, puntos = 0, 0, 0, 0
  perdida, completa = false, false
  vidasMax = modoElegido()
  concierto = vidasMax > 0
  vidas = vidasMax
  -- En práctica `vidasMax` es 0 y esto es la cadena vacía: el marcador de vidas
  -- no se queda con los corazones muertos del modo anterior (el CSS ya lo esconde,
  -- pero un texto que no se ve y dice «♡♡♡» es una trampa para quien lo lea).
  if vidasEl ~= nil then vidasEl.text = vidasTexto() end
  pintar()
end

local function empezar()
  pararPartitura()
  if not elegir() then return end
  reiniciar()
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
  okEl = dom.query(".rv-ok")
  missEl = dom.query(".rv-miss")
  rachaEl = dom.query(".rv-racha")
  mejorEl = dom.query(".rv-mejor")
  puntosEl = dom.query(".rv-puntos")
  multEl = dom.query(".rv-mult")
  crechaEl = dom.query(".rv-crecha")
  vidasEl = dom.query(".rv-vidas")
  recordEl = dom.query(".rv-record")
  mejor = numero(CLAVE)
  elegir()
  reiniciar()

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

  local modos = dom.all("input[name=modo]")
  for i = 1, #modos do
    modos[i]:on("change", function()
      -- Cambiar de modo a mitad no se permite: la partida se para y el marcador
      -- vuelve a cero. Los números de un modo no se mezclan con los del otro.
      if vivo then terminar() end
      -- Cambiar de modo rehace la lista de notas: una nota que se acertó en
      -- práctica sigue marcada como hecha, y en concierto tiene que volver a
      -- contar. `elegir` también reinicia `pendiente`.
      elegir()
      reiniciar()
      aviso("")
    end)
  end

  win.on("keydown", function(ev)
    local k = ev.key
    if k == nil then return end
    -- No se roba la tecla a un campo de texto. Pero un RADIO o una casilla no
    -- escriben: después de elegir el modo con el ratón el foco se queda en el
    -- radio, y con la guarda vieja (`tag == "input"`, sin mirar el tipo) las
    -- teclas 1–7 dejaban de sonar hasta pulsar en otro sitio. Se mira el tipo.
    local destino = ev.target
    if destino ~= nil then
      if destino.tag == "textarea" then return end
      if destino.tag == "input" then
        local tipo = destino:attr("type")
        if tipo ~= "radio" and tipo ~= "checkbox" and tipo ~= "button" then return end
      end
    end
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
    -- La nota que cae es un enlace a su `<iframe>`: un toque lo navegaría y sonaría
    -- dos veces. `pointerup` llega antes que `click`, así que la guarda vive en el
    -- `click` de abajo y aquí sólo se deja la marca.
    local destino = ev.target
    if destino ~= nil and destino:closest(".rn") ~= nil then golpe_en_nota = true end
    golpear(n)
    ev:prevent()
  end)

  -- El clic de un toque en una nota no debe navegar su marco (sonaría dos veces).
  dom.on(dom.body(), "click", function(ev)
    if not golpe_en_nota then return end
    golpe_en_nota = false
    local destino = ev.target
    if destino ~= nil and destino:closest(".rn") ~= nil then ev:prevent() end
  end)

  dom.on(dom.body(), "pointercancel", function() golpe_en_nota = false end)

  -- La pestaña oculta para la partida: un temporizador seguiría sonando en otra
  -- aplicación, y eso no se hace.
  win.on("visibilitychange", function()
    if dom.hidden() and vivo then terminar() end
  end)
end)
