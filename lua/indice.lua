--[[
  El índice del sitio.

  La página empezó siendo seis tonos del cantonés y un guqin tocable metido al
  final, y eso se notaba: el instrumento era un apéndice del idioma. Aquí se
  separan las dos cosas y queda una portada que dice qué hay, en qué orden verlas
  y qué falta por escribir.

  Tres archivos planos, sin subcarpetas: el audio se referencia con rutas
  relativas (`audio/x.wav`) y GitHub Pages sirve todo bajo `/seis-tonos/`.
]]

local page = dofile("page.lua")
local data = dofile("data.lua")
local chart = dofile("chart.lua")

local indice = {}
local esc = page.esc

-- Lo que se oye nada más entrar: los seis tonos en fila, con su contorno chico.
function indice.muestra()
  local filas = {}
  for _, t in ipairs(data.tones) do
    filas[#filas + 1] = string.format([[
<div class="fila-sonido">
  <span class="num" style="color:%s">%d</span>
  <span class="txt"><b>%s</b> · %s <span style="color:var(--muted)">— %s</span></span>
  %s
  <audio controls preload="none" src="audio/tone-%d.wav" aria-label="Oír el tono %d"></audio>
</div>]],
      "var(--p" .. t.start .. ")", t.tone, esc(t.name), esc(t.jyut), esc(t.word),
      chart.spark(t), t.tone, t.tone)
  end
  return table.concat({
    '<section class="wrap section" id="muestra">',
    '<div class="section-head">',
    '<h2>Empieza por el oído</h2>',
    '<p>La misma sílaba, seis palabras distintas. Si esto te interesa entero, hay una página para ello.</p>',
    '</div>',
    '<div class="panel">',
    table.concat(filas, "\n"),
    '<p class="listen-note">Seis audios de 2,2 segundos, generados por Lua en el build. El gráfico de cada fila es el contorno: de dónde sale la voz y dónde se para.</p>',
    '</div>',
    '</section>',
  }, "\n")
end

function indice.hero()
  return table.concat({
    '<section class="wrap hero" id="inicio">',
    '<p class="eyebrow">Cultura china · empezando por lo que se oye</p>',
    '<h1 class="hero-title">Una sílaba, seis palabras.<br>Un instrumento, tres mil años.</h1>',
    '<p class="hero-lede">Este sitio va de dos cosas que se entienden mejor con el oído que con la vista: los tonos del cantonés y el <span class="hanzi">古琴</span>, la cítara de siete cuerdas. Está escrito entero en Lua, no tiene servidor, y se puede copiar y servir en cualquier sitio.</p>',
    '<p class="hero-lede"><a href="cantones.html">Empezar por los seis tonos →</a></p>',
    '</section>',
  }, "\n")
end

function indice.tarjetas()
  return table.concat({
    '<section class="wrap section">',
    '<div class="section-head">',
    '<h2>Qué hay aquí</h2>',
    '<p>De momento, dos páginas. Cada una se basta sola: se puede leer sin haber visto la otra.</p>',
    '</div>',
    '<div class="tarjetas">',
    '<a class="tarjeta" href="cantones.html">',
    '<span class="kicker">Idioma · jyutping</span>',
    '<h3>Los seis tonos del cantonés</h3>',
    '<p>Los contornos dibujados, el audio de cada uno, tres familias, una práctica de oído y una sílaba que significa seis cosas. Con la nota de cuál se confunde con cuál y por qué.</p>',
    '</a>',
    '<a class="tarjeta" href="guqin.html">',
    '<span class="kicker">Instrumento · 古琴</span>',
    '<h3>El guqin, tocable</h3>',
    '<p>Siete cuerdas que suenan al pulsarlas sin JavaScript, la afinación, las dos manos, cómo se lee una partitura de <span class="hanzi">減字</span> y quién lo tocó durante tres mil años.</p>',
    '</a>',
    '</div>',
    '</section>',
  }, "\n")
end

function indice.camino()
  return table.concat({
    '<section class="wrap section">',
    '<div class="section-head">',
    '<h2>Por dónde empezar</h2>',
    '<p>Si vienes del idioma, el instrumento te sirve: los contornos de esta página están tocados con él. Si vienes del instrumento, el idioma te sirve: las cinco alturas de la escala pentatónica son las mismas en los dos sitios.</p>',
    '</div>',
    '<div class="prosa">',
    '<p>Una ruta que funciona: oír los seis tonos en fila, cantar encima las cinco alturas, pasar a la práctica de oído y, si todavía te queda curiosidad, sentarte ante el guqin y tocar la primera pieza de la partitura. Todo eso cabe en media hora.</p>',
    '</div>',
    '</section>',
  }, "\n")
end

function indice.faltas()
  local cosas = {
    { "漢字", "hànzì", "Los caracteres por dentro: radicales, cuántos hay de verdad, y por qué «aprenderse 3.000» es una frase mal contada." },
    { "平仄", "píngzè", "El tono como material del verso: el pareado, el 近體詩, y por qué el cantonés conserva cosas que el mandarino ya no se oye a sí mismo." },
    { "文言", "wényán", "El chino clásico escrito: veinte caracteres que son un párrafo." },
    { "茶", "chá", "El té, pero por la parte que se puede comprobar: seis clases, qué les pasa con el agua." },
    { "易", "yì", "El 周易 y su vocabulario, sin prometer adivinación." },
  }
  local filas = {}
  for _, c in ipairs(cosas) do
    filas[#filas + 1] = string.format(
      '<li><span class="cuando hanzi">%s</span><span><b>%s</b> — %s</span></li>',
      esc(c[1]), esc(c[2]), esc(c[3]))
  end
  return table.concat({
    '<section class="wrap section">',
    '<div class="section-head">',
    '<h2>Lo que falta</h2>',
    '<p>No hay prisa y no hay calendario. Esto es lo que quiero escribir después, en el orden en que me apetece.</p>',
    '</div>',
    '<ul class="crono">',
    table.concat(filas, "\n"),
    '</ul>',
    '<p class="nota">Mientras una de estas páginas no exista, no sale en el menú. Un índice que promete cosas que no están miente dos veces: una al lector y otra al archivo que todavía no se escribió.</p>',
    '</section>',
  }, "\n")
end

function indice.hecho()
  return table.concat({
    '<section class="wrap section">',
    '<div class="section-head">',
    '<h2>Cómo está hecho</h2>',
    '<p>Para que se pueda leer entero, copiar y servir en cualquier sitio.</p>',
    '</div>',
    '<div class="prosa">',
    '<p>El HTML de estas tres páginas lo escribe un <strong>intérprete Lua</strong> que corre en el build: hay un Lua 5.4 completo (trece librerías, corrutinas, saltos con etiqueta y variables con cierre automático) ejecutando el contenido, y lo que sale son archivos estáticos. No hay generador de sitios ni servidor: <span class="hanzi">site/</span> se puede tirar a cualquier alojamiento.</p>',
    '<p>La página funciona <strong>sin JavaScript</strong>. El guqin suena porque cada punto es un enlace que carga su WAV en un reproductor que crea el propio navegador dentro de un marco oculto; la partitura sigue a quien pulsa porque eso lo hace CSS. Hay un paso más — los programas de la página se escriben en Lua y se <strong>traducen a JavaScript</strong> —: el sitio publicado los sirve para el barrido, la partitura y el juego, y compilado sin ellos (<span class="hanzi">SEIS_TONOS_STATIC=1</span>) sale la misma página byte a byte salvo los seis sitios que preguntan por el paquete, y eso lo comprueba la batería de pruebas.</p>',
    '<p>El audio (67 archivos, 8,7 MiB) se sintetiza en el build con cuerdas de Karplus-Strong a 22 050 Hz, no se genera al pedir la página. Todo está en <a href="https://github.com/Leonisaurov/seis-tonos">GitHub</a> bajo licencia MIT.</p>',
    '</div>',
    '</section>',
  }, "\n")
end

function indice.render()
  return page.doc({
    activa = "inicio",
    pagina = "index.html",
    titulo = "Seis tonos — cultura china, empezando por el cantonés y el guqin",
    imagen = "og.png",
    imagenAlt =
      "Seis líneas que suben, bajan o se mantienen: los contornos de los tonos del cantonés, con el título «Seis tonos».",
    descripcion =
      "Dos páginas hechas: los seis tonos del cantonés, con sus contornos y su audio, y el guqin tocable con su afinación, sus dos manos y su historia. Todo escrito en Lua, sin servidor.",
    cuerpo = table.concat({
      indice.hero(),
      indice.tarjetas(),
      indice.muestra(),
      indice.camino(),
      indice.hecho(),
      indice.faltas(),
    }, "\n"),
  })
end

return indice
