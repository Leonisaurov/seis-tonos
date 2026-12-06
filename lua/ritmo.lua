--[[
  El tablero del juego: siete calles, las notas cayendo, una línea de golpe.

  Es la misma información que `partitura.lua` (las tres piezas), colocada en el
  tiempo en vez de en una fila. Cada nota es un botón con su WAV en `data-nota`;
  con el paquete los botones están activos y sin él quedan `disabled`: el tablero
  se lee como una partitura, no se juega. Lo que mueve la banda es
  `client/ritmo.lua`: el programa escribe
  un número por cuadro en la caja (`--reloj`) y cada nota calcula su sitio con su
  instante (`--t`) por resta. En el HTML no hay ni una coordenada: las posiciones
  viven en CSS.
]]

local partitura = dofile("partitura.lua")
local qin = dofile("qin.lua")
local client = dofile("client.lua")

local ritmo = {}

local COLORS = {
  "var(--p1)", "var(--p1)", "var(--p2)",
  "color-mix(in srgb, var(--p2) 55%, var(--p3))",
  "var(--p3)", "var(--p4)", "var(--p5)",
}

--[[
  Dos maneras de jugar la misma partitura:

  - `practica` no se pierde: cuenta aciertos, fallos, racha y guarda el mejor
    tanto. Está para aprenderse la melodía sin castigo.
  - `concierto` es el juego de verdad: tres vidas, puntuación con multiplicador y
    un récord, y a la tercera nota que se pasa, se acabó. Es lo que hace que una
    partida se pueda **ganar o perder**, que es lo que distingue un juego de una
    demostración.

  Los dos modos son el mismo tablero y las mismas notas; lo que cambia es lo que
  se cuenta y si hay vidas. El modo se elige con un radio del documento (como la
  pieza), así que el HTML es el mismo con y sin JavaScript.
]]
ritmo.modos = {
  { id = "practica", name = "Práctica", nota = "sin perder", vidas = 0 },
  { id = "concierto", name = "Concierto", nota = "tres vidas", vidas = 3 },
}

-- Batido del juego: 620 ms por nota. Es más lento que la partitura a secas
-- porque aquí hay que mover el dedo hasta una tecla.
ritmo.bat = 620
-- El tablero, en píxeles: una nota nace por encima del borde y cruza la línea de
-- golpe cuando su reloj llega a su instante.
ritmo.altura = 300
-- Lo que tarda en caer desde que aparece hasta la línea (va en `--caida`).
ritmo.caida = 1500

function ritmo.piezas()
  local out = {}
  for _, pieza in ipairs(partitura.pieces) do
    local celdas = {}
    for k, nota in ipairs(pieza.notes) do
      -- El punto (`p`) no cambia la altura, cambia el timbre: cerca del puente
      -- brilla y corto, hacia el centro es redondo y largo. El tablero fijaba
      -- `-4` y 20 de las 39 notas perdían el suyo (y su leve afinación); la
      -- partitura sí lo respetaba.
      local p = nota.p or 4
      celdas[#celdas + 1] = string.format(
        '<button type="button" class="rn rn-%d" data-c="%d" data-i="%d" data-t="%d" style="--t:%d;--c:%s" data-nota="audio/qin-%d-%d.wav"%s aria-label="Cuerda %d, nota %d de %d de %s">%d</button>',
        nota.s, nota.s, k, (k - 1) * ritmo.bat, (k - 1) * ritmo.bat, COLORS[nota.s],
        nota.s, p, client.enabled() and "" or " disabled",
        nota.s, k, #pieza.notes,
        qin.strings[nota.s].name, nota.s)
    end
    out[#out + 1] = {
      id = pieza.id, name = pieza.name, texto = pieza.text,
      celdas = table.concat(celdas, ""), n = #pieza.notes,
    }
  end
  return out
end

function ritmo.tablero()
  local piezas = ritmo.piezas()
  local selector = {}
  for i, p in ipairs(piezas) do
    selector[#selector + 1] = string.format(
      '<label class="rtab"><input type="radio" id="ritmo-%d" name="ritmo" value="%d"%s><span>%s</span><small>%d notas</small></label>',
      i, i, i == 1 and " checked" or "", p.name, p.n)
  end

  local modos = {}
  for i, m in ipairs(ritmo.modos) do
    -- `data-vidas` es la única cosa que el programa tiene que saber del modo:
    -- 0 = práctica (no se pierde), 3 = concierto. Así la tabla de modos vive
    -- aquí y `client/ritmo.lua` no la repite.
    modos[#modos + 1] = string.format(
      '<label class="rtab"><input type="radio" id="modo-%s" name="modo" value="%d" data-vidas="%d"%s><span>%s</span><small>%s</small></label>',
      m.id, i, m.vidas, i == 1 and " checked" or "", m.name, m.nota)
  end

  local calles = {}
  for s = 1, 7 do
    calles[#calles + 1] = string.format('<i class="rcalle rc%d" style="--c:%s"><b>%d</b></i>', s, COLORS[s], s)
  end

  local pistas = {}
  for i, p in ipairs(piezas) do
    -- La primera pista nace marcada como la que se juega; `client/ritmo.lua` mueve
    -- la marca cuando se elige otra. Sin JavaScript la marca no se mueve, pero las
    -- reglas de arriba ya muestran la pista elegida con `:has()`.
    pistas[#pistas + 1] = string.format(
      '<div class="rpista rpista-%s%s" data-pieza="%s">%s</div>',
      p.id, i == 1 and " enjuego" or "", p.id, p.celdas)
  end

  return table.concat({
    '<div class="ritmo" id="ritmo">',
    '<div class="rtabs" role="radiogroup" aria-label="Elegir modo de juego">',
    table.concat(modos, ""),
    "</div>",
    '<div class="rtabs" role="radiogroup" aria-label="Elegir pieza para el juego">',
    table.concat(selector, ""),
    "</div>",
    string.format(
      '<div class="rcaja" style="--altura:%d;--caida:%d" role="group" aria-label="Tablero: cada nota cae por su calle; hay que pulsar su tecla 1 a 7 al cruzar la línea">',
      ritmo.altura, ritmo.caida),
    '<div class="rcalles" aria-hidden="true">' .. table.concat(calles, "") .. "</div>",
    table.concat(pistas, "\n"),
    '<div class="rlinea" aria-hidden="true"></div>',
    '<p class="rsilencio" role="status">El tablero espera.</p>',
    "</div>",
    '<div class="rmarco">',
    -- Dos marcadores en el mismo párrafo: el de práctica y el de concierto. El CSS
    -- enseña el del modo elegido, así el HTML no cambia al cambiar de modo y los
    -- dos modos siguen siendo la misma página. `—` es «todavía no hay».
    '<p class="rlectura">',
    '<span class="rm rm-practica"><span class="rk">aciertos</span> <b class="rv rv-ok">0</b></span>',
    '<span class="rm rm-practica"><span class="rk">fallos</span> <b class="rv rv-miss">0</b></span>',
    '<span class="rm rm-practica"><span class="rk">racha</span> <b class="rv rv-racha">0</b></span>',
    '<span class="rm rm-practica"><span class="rk">mejor</span> <b class="rv rv-mejor">—</b></span>',
    '<span class="rm rm-concierto"><span class="rk">puntos</span> <b class="rv rv-puntos">0</b></span>',
    '<span class="rm rm-concierto"><span class="rk">combo</span> <b class="rv rv-mult">×1</b></span>',
    '<span class="rm rm-concierto"><span class="rk">racha</span> <b class="rv rv-crecha">0</b></span>',
    '<span class="rm rm-concierto"><span class="rk">vidas</span> <b class="rv rv-vidas">♥♥♥</b></span>',
    '<span class="rm rm-concierto"><span class="rk">récord</span> <b class="rv rv-record">—</b></span>',
    "</p>",
    (client.enabled() and '<button type="button" class="rplay" aria-label="Empezar o parar la partida">Empezar</button>' or ""),
    "</div>",
    "</div>",
    '<p class="listen-note">Las siete calles son las siete cuerdas, de la más grave (1, sol2) a la más fina (7, la3). La línea está abajo: se pulsa cuando la nota la cruza — su tecla `1`–`7` con teclado, o la calle con el dedo. En <b>Práctica</b> no se pierde y la nota fallada se oye igual que la acertada, porque está para aprenderse la melodía. En <b>Concierto</b> hay tres vidas, la nota vale más si va en racha y acertarla en el centro del instante suma más: a la tercera que se pasa, se acabó.</p>',
  }, "\n")
end

-- ---------- el CSS ----------

--[[
  Lo de siempre: el tablero quieto es la descripción (una fila por pieza, como la
  partitura), y la caída vive toda en `client.css()`. Así el documento sin
  JavaScript no carga reglas que nunca se aplican y los dos modos siguen siendo el
  mismo HTML.
]]
-- Una regla por modo, con el id que de verdad lleva el radio.
local function modoCss()
  local reglas = {}
  for _, m in ipairs(ritmo.modos) do
    reglas[#reglas + 1] = string.format(
      ".ritmo:has(#modo-%s:checked) .rm-%s { display: inline-flex; }", m.id, m.id)
  end
  return table.concat(reglas, " ")
end

function ritmo.css()
  return table.concat({
    ".ritmo { margin-top: 26px; }",
    ".rtabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }",
    ".rtabs + .rtabs { margin-bottom: 16px; }",
    ".rtab { display: inline-flex; align-items: baseline; gap: 7px; border: 1px solid var(--rule-strong); border-radius: 999px; padding: 7px 13px; cursor: pointer; font-size: 14px; }",
    ".rtab input { accent-color: var(--focus); margin: 0; }",
    ".rtab:has(input:checked) { border-color: var(--ink); background: var(--surface); }",
    ".rtab small { color: var(--muted); font-size: 11.5px; }",
    ".rcaja { position: relative; border: 1px solid var(--rule-strong); border-radius: 14px; background: var(--surface); padding: 14px; }",
    ".rcaja .rcalles, .rcaja .rlinea { display: none; }",
    -- Quieto: las pistas se ven como tres filas de fichas, y sólo la elegida.
    ".rpista { display: none; gap: 6px; }",
    -- La pista marcada es la que se ve. Se marca por CLASE y no con
    -- `:first-of-type`: dentro de `.rcaja` hay otros `div` (las calles, la
    -- pista, la línea), así que ninguna `.rpista` era la primera de su tipo y el
    -- tablero quieto salía vacío. La clase la pone el build en la primera y la
    -- mueve `client/ritmo.lua` al cambiar de pieza.
    ".rpista.enjuego { display: flex; flex-wrap: wrap; }",
    -- Las pistas llevan el id de la pieza (`rpista-escalera`), no el número del
    -- selector: así el CSS de aquí y `client/ritmo.lua` (que lee `value`) hablan
    -- del mismo nombre. Antes el CSS pedía `.rpista-1` y no existía.
    ".ritmo:has(#ritmo-2:checked) .rpista-niebla, .ritmo:has(#ritmo-3:checked) .rpista-ronda { display: flex; flex-wrap: wrap; }",
    ".ritmo:has(#ritmo-2:checked) .rpista-escalera, .ritmo:has(#ritmo-3:checked) .rpista-escalera { display: none; }",
    ".ritmo:has(#ritmo-3:checked) .rpista-niebla { display: none; }",
    -- La ficha es texto de verdad (el número de la cuerda), así que el par
    -- color/tinta tiene que llegar a AA. Medido con el blanco encima: la cuerda 4
    -- daba 3,36:1 y la 3 4,00:1. Oscurecer el color un 16 % sube el mínimo a
    -- 4,55:1 sin cambiar de tono. En tema oscuro los `--pN` son pastel y el
    -- problema se invierte: ahí la tinta va oscura y sobra contraste (7,5:1).
    ".rn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 9px; background: color-mix(in srgb, var(--c) 84%, #000); color: #fff; font-size: 12.5px; font-weight: 600; text-decoration: none; appearance: none; border: 0; padding: 0; font-family: inherit; cursor: pointer; }",
    ".rn:disabled { cursor: default; }",
    "@media (prefers-color-scheme: dark) { .rn { background: var(--c); color: #0d100e; } }",
    ".rmarco { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 12px; flex-wrap: wrap; }",
    ".rlectura { margin: 0; font-size: 14px; color: var(--ink-2); display: flex; gap: 16px; flex-wrap: wrap; align-items: baseline; }",
    ".rlectura span { display: inline-flex; gap: 6px; align-items: baseline; }",
    ".rlectura .rk { font-size: 11.5px; letter-spacing: .07em; text-transform: uppercase; color: var(--muted); }",
    ".rlectura b { font-variant-numeric: tabular-nums; }",
    -- Cada modo enseña su marcador y esconde el del otro. Se decide con `:has()` y
    -- el radio, así que es la misma regla con y sin JavaScript: el HTML lleva los
    -- dos marcadores y nunca cambia al elegir.
    -- Ojo con la especificidad: `.rlectura span` (una clase y un tipo) gana a un
    -- `.rm` a secas, y en el navegador se veían LOS DOS marcadores a la vez. Por
    -- eso aquí va la misma pareja y las reglas de modo llevan más.
    ".rlectura .rm { display: none; }",
    -- Las reglas del modo se generan de `ritmo.modos`: el id del radio es el
    -- `id` del modo (`#modo-concierto`), no su número, y escribirlas a mano ya
    -- falló una vez (`#modo-2` no existía y no se veía ningún marcador).
    modoCss(),
    -- Las vidas, en corazón lleno y vacío: el marcador dice cuántas quedan de un
    -- vistazo, sin leer un número.
    ".rv-vidas { letter-spacing: .08em; color: var(--p5); }",
    -- El combo sube de color cuando pasa de ×1: así se ve que la racha ya está
    -- pagando, que es la razón de tener un multiplicador.
    ".rv-mult { color: var(--muted); }",
    ".rv-mult.activo { color: var(--focus); }",
    ".rv-ok { color: var(--p3); } .rv-miss { color: var(--p5); }",
    ".rsilencio { margin: 0; font-size: 13.5px; color: var(--muted); }",
    -- El botón del juego, con el mismo aspecto que el «Sonar» de la partitura
    -- (`.pplay`). Sin esto salía el botón crudo del navegador: 21 px de alto, más
    -- pequeño que un dedo, y sin el estado de partida en curso.
    ".rplay { border: 1px solid var(--rule-strong); background: var(--surface); color: var(--ink); border-radius: 6px; padding: 7px 16px; min-height: 32px; font: 500 14px/1.2 var(--display); letter-spacing: -.01em; cursor: pointer; transition: background 130ms ease, border-color 130ms ease, color 130ms ease; }",
    ".rplay:hover { border-color: var(--ink-2); }",
    ".rplay:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }",
    ".rcaja.juego .rplay { background: var(--ink); border-color: var(--ink); color: var(--paper); }",
  }, "\n")
end

--[[
  Lo que sólo existe con el programa de Lua en la página: la caída. Cada nota se
  coloca con una resta entre su instante y el reloj de la caja; el programa escribe
  un número por cuadro y el navegador hace las dieciséis posiciones.
]]
function ritmo.cssJuego()
  if not client.enabled() then return "" end
  local caida = ritmo.caida
  return table.concat({
    -- Alto del tablero: la caída (`--altura`) más el marcador y el aviso. La
    -- línea va a ras de `--altura`, así que por debajo quedan 78 px limpios.
    ".rcaja.juego { height: calc(var(--altura) * 1px + 78px); padding: 0; overflow: hidden; }",
    ".rcaja.juego .rcalles { display: grid; position: absolute; inset: 0; grid-template-columns: repeat(7, 1fr); }",
    ".rcaja.juego .rcalle { border-right: 1px dashed var(--rule); display: flex; justify-content: center; padding-top: 8px; }",
    ".rcaja.juego .rcalle:last-child { border-right: 0; }",
    ".rcaja.juego .rcalle b { font: 500 11px/1 ui-monospace, monospace; color: var(--muted); }",
    -- La línea de golpe, con su halo.
    -- La línea, por ARRIBA y no por abajo: la nota cruza la línea cuando su
    -- centro llega a `--altura` (28 px de alto, 14 de medio), y con `bottom`
    -- quedaba 15 px más abajo y el golpe se veía tarde. Debajo de la línea
    -- quedan los 78 px del marcador y el aviso.
    ".rcaja.juego .rlinea { display: block; position: absolute; left: 8px; right: 8px; top: calc(var(--altura) * 1px + 14px); border-top: 2px solid var(--ink); }",
    ".rcaja.juego .rlinea::before { content: \"\"; position: absolute; left: 0; right: 0; top: -12px; height: 12px; background: linear-gradient(180deg, transparent, color-mix(in srgb, var(--ink) 12%, transparent)); }",
    ".rcaja.juego .rsilencio { position: absolute; left: 0; right: 0; bottom: 14px; text-align: center; margin: 0; }",
    -- Las tres pistas apiladas en el mismo rectángulo; la que no es la elegida,
    -- fuera. Sin `.juego` siguen siendo una fila de fichas.
    ".rcaja.juego .rpista { display: none; }",
    ".rcaja.juego .rpista.enjuego { display: block; position: absolute; inset: 0; }",
    -- Y la posición: nace arriba del todo cuando el reloj vale t - caída, y pisa la
    -- línea cuando el reloj vale t.
    ".rcaja.juego .rn { position: absolute; width: 12.4%; height: 28px; left: calc((var(--calle) - 1) * (100% / 7) + 0.6%); top: calc((var(--altura) - (var(--t) - var(--reloj, 0)) * var(--altura) / " .. caida .. ") * 1px); }",
    ".rcaja.juego .rn-1 { --calle: 1; } .rcaja.juego .rn-2 { --calle: 2; } .rcaja.juego .rn-3 { --calle: 3; }",
    ".rcaja.juego .rn-4 { --calle: 4; } .rcaja.juego .rn-5 { --calle: 5; } .rcaja.juego .rn-6 { --calle: 6; }",
    ".rcaja.juego .rn-7 { --calle: 7; }",
    ".rcaja.juego .rn.rgolpe { outline: 2px solid var(--ink); outline-offset: 1px; transform: scale(1.16); }",
    ".rcaja.juego .rn.rperdida { opacity: .32; }",
    -- Qué pista está en juego lo dice la clase `.enjuego`, que pone el programa al
    -- elegir. Antes lo decidía también `:has(#ritmo-N:checked)`, con un segundo
    -- criterio que podía no coincidir con el primero (y no coincidía: las clases
    -- llevan el id de la pieza). Una sola fuente: si la pista tiene `.enjuego`,
    -- se ve; si no, no.
  }, "\n")
end


return ritmo
