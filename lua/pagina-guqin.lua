--[[
  La página del guqin.

  Antes el instrumento era un apéndice al final de la página de tonos: se podía
  pulsar y poco más. Aquí tiene página propia y está pensada para enseñar, en el
  orden en que se aprende: tocar, oír los tres timbres, saber cómo se afina, qué
  hace cada mano, cómo se lee, y al final quién lo tocó.

  Los caracteres chinos entran en el sitio por esta página (`data.lua` no llevaba
  ninguno a propósito: el cantonés se enseña con jyutping). Van con una pila de
  fuentes serif de CJK y su lectura al lado, porque un ideograma sin lectura es
  decoración.
]]

local page = dofile("page.lua")
local qin = dofile("qin.lua")
local partitura = dofile("partitura.lua")
local ritmo = dofile("ritmo.lua")

local guqin = {}
local esc = page.esc

-- ---------- ayudas ----------

-- Ficha de términos: ideograma, lectura, glosa.
local function ficha(filas)
  local partes = {}
  for _, f in ipairs(filas) do
    partes[#partes + 1] = string.format(
      '<div><dt class="hanzi">%s</dt><dd><span class="lec">%s</span>%s</dd></div>',
      esc(f[1]), esc(f[2]), f[3])
  end
  return table.concat({ '<dl class="ficha">', table.concat(partes, "\n"), '</dl>' }, "\n")
end

local function seccion(id, titulo, bajo, cuerpo)
  return table.concat({
    '<section class="wrap section"' .. (id and ' id="' .. id .. '"' or "") .. ">",
    '<div class="section-head">',
    "<h2>" .. titulo .. "</h2>",
    "<p>" .. bajo .. "</p>",
    "</div>",
    cuerpo,
    "</section>",
  }, "\n")
end

-- ---------- las siete cuerdas ----------

-- 正調 (zhèngdiào), la afinación de siempre, y al lado lo que suena en esta
-- página: la pentatónica de la menor, que es la misma escala de los seis tonos.
local CUERDAS = {
  { "一弦", "yī xián", "sol2", 98,  "F · 宫",  "la más grave y gruesa" },
  { "二弦", "èr xián", "la2", 110, "G · 商",  nil },
  { "三弦", "sān xián", "do3", 131, "A · 角", "la que se usa de referencia al afinar" },
  { "四弦", "sì xián", "re3", 147, "C · 徵", nil },
  { "五弦", "wǔ xián", "mi3", 165, "D · 羽", "la del centro de la tabla" },
  { "六弦", "liù xián", "sol3", 196, "F · 少宫", "la primera repetida, una octava arriba" },
  { "七弦", "qī xián", "la3", 220, "G · 少商", "la más fina, junto al borde" },
}

function guqin.afinacion()
  local filas = {}
  for i, c in ipairs(CUERDAS) do
    filas[#filas + 1] = string.format([[
<div class="fila-sonido">
  <span class="num">%d</span>
  <span class="txt"><b class="hanzi">%s</b> · %s &nbsp;<span style="color:var(--muted)">%s Hz — en 正調: %s</span><br><span style="color:var(--muted)">%s</span></span>
  <audio controls preload="none" src="audio/qin-%d-4.wav" aria-label="Cuerda %d al aire"></audio>
</div>]],
      i, c[1], c[3], tostring(c[4]), c[5],
      c[6] or " ",
      i, i)
  end
  return table.concat({
    '<div class="panel">',
    table.concat(filas, "\n"),
    '</div>',
    '<p class="listen-note"><strong>El 正調 de verdad es F sol la do re fa sol</strong> (宫 商 角 徵 羽 少宫 少商: la pentatónica de fa mayor). '
      .. 'Aquí las cuerdas están un tono más arriba y con la tercera menor — <b>sol2 la2 do3 re3 mi3 sol3 la3</b>, la pentatónica de la menor — '
      .. 'porque son las cinco alturas con las que esta página dibuja los tonos del cantonés: así el instrumento y el idioma suenan afinados entre sí. '
      .. 'La forma de la escala cambia el carácter: donde un guqin afinado en 正調 suena a mayor, esto suena a menor. Si afinas de verdad, afina en fa.</p>',
  }, "\n")
end

-- ---------- los tres timbres ----------

function guqin.timbres()
  return ficha({
    { "散音", "sǎn yīn · cuerda al aire",
      "La cuerda suelta, pulsada sin que la mano izquierda la toque. Grave, redondo, con la caja entera moviéndose: la tradición lo llama <b>la tierra</b>. Es el timbre con el que empieza cualquier pieza y el único que se oye en esta página." },
    { "按音", "àn yīn · cuerda digitada",
      "El dedo izquierdo aprieta la cuerda contra la madera y la nota sale de ahí, con la posibilidad de deslizar, de subir y de bajar sin volver a pulsar. Es <b>la voz humana</b>: lo que hace que un guqin canten los que lo oyen, y lo que más cuesta. No está en el audio sintetizado de esta página." },
    { "泛音", "fàn yīn · armónico",
      "Se roza la cuerda con el dedo tendido sobre una de las trece marcas y se pulsa a la vez: sale un sonido claro, como de campana, que es <b>el cielo</b>. Una pieza entera puede ser de armónicos (《梅花三弄》 empieza así); las trece marcas dan cinco armónicos por cuerda." },
  })
end

-- ---------- las dos manos ----------

function guqin.manos()
  local derecha = ficha({
    { "抹", "mǒ", "El índice tira hacia dentro (hacia el cuerpo). El ataque más suave de todos." },
    { "挑", "tiāo", "El índice empuja hacia fuera. Un poco más brillante que 抹; los dos van casi siempre juntos." },
    { "勾", "gōu", "El medio tira hacia dentro. Es el golpe de apoyo: con él se marcan las notas que mandan." },
    { "打", "dá", "El medio empuja hacia fuera. Se usa menos que 勾 y cuesta más de controlar." },
    { "托", "tuō", "El pulgar empuja hacia fuera: el sonido más abierto, el que cierra una frase." },
    { "擘", "bò", "El pulgar tira hacia dentro. Los dos del pulgar son los que dan el cuerpo grave." },
  })
  local izquierda = ficha({
    { "揉", "róu", "Vibrato pequeño, de muñeca, sobre la nota digitada. Es lo que hace que una nota «hable»." },
    { "猱", "náo", "El mismo gesto pero ancho y lento, para notas largas y graves." },
    { "上", "shàng", "Deslizar hacia arriba sin volver a pulsar." },
    { "下", "xià", "Deslizar hacia abajo." },
    { "撞", "zhuàng", "Subir un golpe y volver: adorno corto al principio de la nota." },
    { "复", "fù", "Volver a la nota de la que se salió." },
  })
  return table.concat({
    '<div class="prosa"><h3>La mano derecha pone el sonido</h3>'
      .. "<p>Se toca con las yemas, con la uña cortada rasa, y el gesto sale de la muñeca, no del dedo: de ahí que los seis movimientos básicos vayan en pares — dentro y fuera con el índice, dentro y fuera con el medio, dentro y fuera con el pulgar. Los otros dos de los <span class=\"hanzi\">八法</span> (摘 y 剔) son variantes que llegan después. En la práctica lo que se aprende el primer mes no son los movimientos sino su silencio: la mano derecha tiene que poder parar una cuerda sin tocar la de al lado, y las siete cuerdas están a centímetros.</p></div>",
    derecha,
    '<div class="prosa"><h3>La mano izquierda pone la nota</h3>'
      .. "<p>No hay trastes: la cuerda se aprieta contra la madera lisa y la altura la decide el oído, no una marca. Las trece <span class=\"hanzi\">徽</span> sirven de referencia — la séptima está en la mitad exacta de la cuerda, la quinta en un tercio — y el dedo que más se usa es el anular, con el pulgar para las notas graves cerca de la cabeza. Todo lo que hace interesante a un guqin (los deslizamientos, el vibrato, las notas que se van apagando mientras bajan) pasa por esa mano y por la presión, que al principio duele.</p></div>",
    izquierda,
  }, "\n")
end

-- ---------- las partes ----------

function guqin.partes()
  return table.concat({
    '<div class="prosa"><p>La tabla es una sola pieza de madera (tradicionalmente 梧桐, wútóng), hueca por dentro, con la cara superior redonda y la inferior plana: cielo y tierra. Un metro veinticinco de largo, tres chi seis cun cinco fen, que la tradición lee como los 365 días del año. Las trece marcas de los armónicos son los doce meses más el intercalario. Los dos agujeros de salida se llaman estanque del dragón y pantano del fénix.</p></div>',
    ficha({
      { "琴頭", "qítóu · la cabeza", "El extremo ancho, donde están las clavijas por debajo." },
      { "額", "é · la frente", "La parte plana de la cabeza, donde se escribe el nombre del instrumento." },
      { "岳山", "yuèshān · monte sagrado", "La cejilla elevada de marfil o hueso: por ella pasan las cuerdas al salir de la cabeza. Marca el límite de lo que se puede pulsar con la derecha." },
      { "承露", "chénglù · recibir el rocío", "La regleta con las siete ranuras por donde asoman las cuerdas antes de la cejilla." },
      { "琴項", "qíxiàng · el cuello", "La parte estrecha tras la cabeza; aquí posa la muñeca derecha." },
      { "琴肩", "qíjiān · el hombro", "Donde la tabla se ensancha." },
      { "琴腰", "qínyāo · la cintura", "El estrechamiento del centro; la silueta de muchos modelos hace dos cortes aquí." },
      { "徽", "huī", "Las trece marcas de concha o oro, puestas a las fracciones de la cuerda que dan armónicos." },
      { "軫", "zhěn", "Las siete clavijas por debajo, de madera o hueso." },
      { "绒剅", "rónggóu", "Los bucles de cordón con los que cada cuerda se ata a su clavija: ajustándolos se afina, sin tensión en el palo." },
      { "雁足", "yànzú · pie de ganso", "Los dos soportes por debajo donde se anudan las cuerdas." },
      { "龍池", "lóngchí · estanque del dragón", "El agujero de salida grande, bajo el centro." },
      { "鳳沼", "fèngzhǎo · pantano del fénix", "El segundo agujero, más cerca de la cola." },
      { "龍齦", "lóngyín · encía del dragón", "El puente de la cola, por donde las cuerdas bajan a atarse." },
      { "焦尾", "jiāowěi · cola quemada", "No es una parte: es el nombre del instrumento que 蔡邕 salvó del fuego (abajo, en las anécdotas)." },
    }),
  }, "\n")
end

-- ---------- la postura ----------

function guqin.postura()
  return '<div class="prosa">'
    .. "<p>El guqin no se sujeta: se apoya. Va sobre una mesa baja y firme, con la cabeza a la derecha y la cola a la izquierda, y el intérprete se sienta de modo que la mitad del instrumento quede frente a su cuerpo. La mano derecha toca entre la cejilla y el quinto <span class=\"hanzi\">徽</span>, apoyando la muñeca en el cuello; la izquierda llega a la parte lejana, con el codo bajo y suelto. Se toca despacio, inclinado sobre la tabla, y se escucha de cerca: es un instrumento de cámara que no está hecho para llenar una sala, y la tradición lo dice sin rodeos — <span class=\"hanzi\">琴者，禁也</span>, «el qin es un freno».</p>"
    .. "</div>"
end

-- ---------- la notación ----------

function guqin.notacion()
  return table.concat({
    '<div class="prosa">',
    "<p>La música de guqin no se escribe con notas en un pentagrama sino con <b class=\"hanzi\">減字譜</b> (jiǎnzìpǔ, «partitura de caracteres reducidos»), un sistema inventado en la dinastía Tang — se le atribuye a 曹柔 — que sigue usándose. Cada carácter del texto es en realidad un paquete: arriba a la izquierda dice con qué dedo de la mano derecha se pulsa, abajo un número dice en qué cuerda, y la otra mitad dice con qué dedo izquierdo y sobre qué <span class=\"hanzi\">徽</span> se aprieta. No hay duración escrita: lo que dura la nota lo decide quién toca, y eso es parte de cómo se aprende — con un maestro delante, no con el papel.</p>",
    "<p>Es una notación de <em>gestos</em>, no de sonidos: dice qué hacer con las manos y deja el resultado al instrumento. Por eso ha sobrevivido once mil piezas escritas así desde el siglo VII y, sin embargo, nadie puede leerlas en voz alta de primeras. Las ediciones modernas añaden debajo una fila con solfeo o con <span class=\"hanzi\">簡譜</span> para poder estudiar solo.</p>",
    "</div>",
    '<p class="nota">La partitura de esta página no usa 減字: son números de cuerda y de punto, porque lo que se quiere enseñar aquí es el orden, no la grafía.</p>',
  }, "\n")
end

-- ---------- historia ----------

function guqin.historia()
  local hitos = {
    { "siglo VI a. C.", "Confucio", "Se le atribuye tocar el qin para acompañar los 305 poemas del 詩經; la imagen del maestro con su instrumento viene de ahí." },
    { "leg.", "5 cuerdas", "La tradición pone el qin en manos de 舜, que lo usó para tocar 《南風》 y gobernar bien: menos es más, y el instrumento de cinco cuerdas es el del estado." },
    { "leg.", "6ª y 7ª", "Se añade la sexta por 文王 en su duelo y la séptima por 武王: por eso hay cuerdas «de la beneficencia» y «de la perseverancia»." },
    { "223–262", "嵇康", "Ejecutado por negarse a servir. Pidió la hora, tomó el qin y tocó 《廣陵散》; dijo que con él se perdía. Es el mito fundacional del intérprete." },
    { "133–192", "蔡邕", "Reconoció madera buena en un fuego de leña y la salvó: de ahí 《焦尾》, «cola quemada», nombre que llevan instrumentos famosos." },
    { "siglo VII", "減字譜", "曹柔 fija la escritura de caracteres reducidos. Sin ella no se conservarían las partituras." },
    { "433 a. C.", "曾侯乙", "La tumba del marqués de Zeng devuelve instrumentos de cuerda con clavijas y marcas: el qin no cayó del cielo, se fue haciendo." },
    { "1713", "《五知齋琴譜》", "Una de las colecciones más comentadas; hay decenas de escuelas y de repertorios escritos, no «un» guqin." },
    { "2003", "Unesco", "Proclamado obra maestra del patrimonio oral e inmaterial; en 2008 entra en la lista representativa." },
  }
  local filas = {}
  for _, h in ipairs(hitos) do
    filas[#filas + 1] = string.format('<li><span class="cuando">%s</span><span><b>%s</b> — %s</span></li>',
      esc(h[1]), esc(h[2]), esc(h[3]))
  end
  return '<ul class="crono">' .. table.concat(filas, "\n") .. "</ul>"
end

-- ---------- anécdotas ----------

function guqin.anecdotas()
  return table.concat({
    '<div class="prosa">',
    "<h3>El que tocaba para uno solo</h3>",
    "<p><b class=\"hanzi\">伯牙</b> tocaba y <b class=\"hanzi\">鍾子期</b>, leñador, le entendía: «alto como las montañas», «amplio como el agua». Cuando 子期 murió, 伯牙 rompió su qin: no había nadie a quien tocarle. Desde entonces <span class=\"hanzi\">知音</span>, «conocer el sonido», es la palabra para un amigo de verdad, y 《流水》 la pieza que lo cuenta.</p>",
    "<h3>La madera que sonaba bien</h3>",
    "<p>Se cuenta que <b class=\"hanzi\">蔡邕</b>, oyendo crujir una leña en el fuego, reconoció madera de paulownia de buena calidad, la sacó de las llamas y hizo un instrumento al que quedó un extremo quemado. 《焦尾》 — cola quemada — sigue siendo nombre de qin, y la historia se usa para lo que vale más que su aspecto: un guqin viejo, apagado y con reparaciones, puede ser el mejor de la sala.</p>",
    "<h3>Lo que no se toca en público</h3>",
    "<p>El qin se tocaba solo, o para uno o dos amigos, y para uno mismo: «el hombre recto no abandona su qin». De ahí su volumen bajo, sus tres timbres y un repertorio de silencios. Quien lo oiga en una sala grande está oyendo un micrófono.</p>",
    "</div>",
  }, "\n")
end

-- ---------- repertorio ----------

function guqin.piezas()
  return ficha({
    { "流水", "Liúshuǐ · agua corriente", "La del monte alto y el agua que corre (《高山流水》). Doce secciones: el arroyo, el río, la crecida. Diez minutos de guqin que son un paisaje." },
    { "廣陵散", "Guǎnglíng sǎn", "La historia del asesino 聂政, con un tema que viene de una piedra tallada de Han. Es la pieza de 嵇康 y la única del repertorio con carácter marcial." },
    { "梅花三弄", "Méihuā sān lòng · tres variaciones del ciruelo", "Un mismo tema de armónicos tres veces, más agudo cada vez: el ciruelo que florece en lo peor del invierno. Empieza casi sin vibrato, todo armónicos." },
    { "平沙落雁", "Píngshā luòyàn", "Gansos salvajes bajando a la arena plana. Es la más publicada del repertorio y hay cinco versiones distintas de sus secciones, lo cual dice algo del instrumento." },
    { "陽關三疊", "Yángguān sān dié", "Cantabile: viene del poema de 王维 despidiendo a un amigo en 陽關. Se llama «tres repeticiones» porque el verso se canta tres veces de tres maneras." },
    { "瀟湘水雲", "Xiāoxiāng shuǐyún",  "郭沔, siglo XIII, mirando los ríos Xiang bajo la nube de la invasión mongola: agitación disfrazada de paisaje." },
  })
end

-- ---------- ejerce: la partitura y el instrumento ----------

function guqin.tocarPrimero()
  return table.concat({
    qin.svg("wide"),
    qin.svg("narrow"),
    '<p class="listen-note">Siete cuerdas y siete puntos: pulsa cualquiera y suena ahí mismo, cerca del puente sale más brillante y corto, hacia el centro más redondo y largo. Puedes dejar varias sonando a la vez; volver a pulsar la misma la reinicia. Además se puede pasar el dedo de una cuerda a otra y suenan todas. Necesita el paquete de la página; sin él, los puntos se ven pero no suenan.</p>',
  }, "\n")
end

function guqin.ejercicios()
  return table.concat({
    '<div class="prosa">',
    "<h3>Tres cosas que hacer hoy</h3>",
    "<p><b>Una.</b> Pulsa la cuerda cuatro y déjala apagarse del todo, sin tocar nada: es un segundo y medio de cuerda que se apaga sola, y escuchar eso es la mitad del instrumento. Repítelo en las siete, de la más grave a la más fina.</p>",
    "<p><b>Dos.</b> Toca la primera pieza de la partitura de abajo entero, mirando las cuerdas: la escalera sube y baja y solo hay que acertar el orden. Cuando salga limpia dos veces seguidas, pasa a la niebla.</p>",
    "<p><b>Tres.</b> Elige una nota de la partitura y búsala dos veces seguidas en la cuerda, pulsando cerca del puente y luego cerca del centro: el color cambia y eso, en un guqin, se escribe en la partitura.</p>",
    "</div>",
    ritmosSeccion(),
    partitura.render(),
  }, "\n")
end

-- El juego va antes de la partitura: primero se oye la melodía jugando, después se
-- lee en la fila de fichas. Las dos cosas son las mismas tres piezas.
function ritmosSeccion()
  return table.concat({
    '<div class="prosa">',
    "<h3>Y ahora, a jugar</h3>",
    "<p>Las mismas piezas de abajo, colocadas en el tiempo en vez de en una fila. Las notas caen por la calle de su cuerda y hay que pulsar la tecla <b>1</b> a <b>7</b> cuando cruzan la línea. Se juega de dos maneras y las dos valen: con las teclas, que es más rápido y obliga a encontrar la calle de oído; o pulsando la nota que cae, que es lo que puedes hacer en el móvil.</p>",
    "<p>Hay dos modos y no son el mismo juego. En <b>Práctica</b> no se pierde: cuenta aciertos, fallos y racha, la nota fallada suena igual que la acertada —un juego que te castiga con silencio no te enseña la melodía, te enseña a no equivocarte— y guarda tu mejor tanto. En <b>Concierto</b> hay <b>tres vidas</b>, la nota vale más si va en racha (hasta ×4) y acertarla justo en el centro del instante vale el doble: a la tercera que se pasa, o a la tercera pulsación en vacío, se acabó. Ahí sí hay récord que batir, y es de cada pieza, no del juego entero.</p>",
    "<p>La partida se para sola si cambias de pestaña. Las dos cosas que se guardan en este navegador, y sólo en él, son tu mejor tanto de práctica y tu récord de concierto.</p>",
    "</div>",
    ritmo.tablero(),
  }, "\n")
end

function guqin.oir()
  return table.concat({
    '<div class="panel">',
    '<div class="piece">',
    '<div class="piece-text">',
    '<h3>Una pieza entera</h3>',
    '<p>Doce segundos de guqin sintetizado: bordón en la2, los seis contornos del cantonés pasando uno detrás de otro. Sirve para oír el timbre de cuerda pellizcada sin más.</p>',
    "</div>",
    '<audio controls preload="none" src="audio/pieza.wav" aria-label="Pieza de guqin, doce segundos"></audio>',
    "</div>",
    '<div class="piece">',
    '<div class="piece-text">',
    "<h3>Las cinco alturas</h3>",
    '<p>La escala en la que está afinado este instrumento, cada una en bucle sin costura. Si cantas por encima, la 3 y la 5 son las que cuesta separar.</p>',
    "</div>",
    '<audio controls preload="none" src="audio/hold-1.wav" aria-label="Altura 1"></audio> ',
    '<audio controls preload="none" src="audio/hold-3.wav" aria-label="Altura 3"></audio> ',
    '<audio controls preload="none" src="audio/hold-5.wav" aria-label="Altura 5"></audio>',
    "</div>",
    "</div>",
  }, "\n")
end

function guqin.comoSuena()
  return table.concat({
    '<div class="prosa">',
    "<p>Los 49 audios de esta página no son grabaciones: se sintetizan en el build con <strong>Karplus-Strong</strong>, un modelo de cuerda pellizcada — un ruido filtrado que se realimenta — a 22 050 Hz y 16 bits, con el ataque de cuerda y la nota apagándose sola. Cada cuerda tiene su propio tiempo de realimentación, así que la grave dura más que la fina, como en el instrumento.</p>",
    "<p>Lo que <em>no</em> hace: no digital 按音 ni 泛音, no hay deslizamiento ni vibrato, no hay madera resonando de verdad ni los golpes de la mano derecha sobre la tabla. Es un modelo para entender el orden de las notas y el color de pulsar en un sitio u otro; para lo demás, hace falta oír un guqin — o tocarlo — una vez.</p>",
    "</div>",
  }, "\n")
end

-- ---------- documento ----------

function guqin.render()
  return page.doc({
    activa = "guqin",
    pagina = "guqin.html",
    titulo = "El guqin — siete cuerdas, trece marcas, tres mil años",
    imagen = "og-guqin.png",
    imagenAlt =
      "El guqin dibujado con sus siete cuerdas y sus trece marcas, con el título «Siete cuerdas, trece marcas y tres mil años».",
    descripcion =
      "El guqin tocable: pulsa las siete cuerdas y suenan, con su afinación, los tres timbres, qué hace cada mano, cómo se lee una partitura de 減字 y quién lo tocó.",
    -- El tablero del juego trae su CSS en `lua/ritmo.lua`: sin él las notas
    -- caen fuera de la caja (no hay `position: relative`) y salen sin color.
    css = ritmo.css(),
    cuerpo = table.concat({
      '<section class="wrap hero" id="guqin">',
      '<p class="eyebrow">古琴 · qín · la cítara de siete cuerdas</p>',
      '<h1 class="hero-title">Siete cuerdas, trece marcas y tres mil años.</h1>',
      '<p class="hero-lede">Se apoya en una mesa, se toca despacio y se escucha de cerca. Aquí abajo puedes pulsarlo: cada punto suena. Y si te quedas, cómo se afina, qué hace cada mano, cómo se escribe y quién lo tocó.</p>',
      "</section>",
      seccion("tocar", "Pulsarlo antes de entenderlo",
        "Siete cuerdas por siete puntos, sin reproductores escondidos: se pulsa la madera y suena.",
        guqin.tocarPrimero()),
      seccion("timbres", "Tres timbres, tres cosas", "La tradición los llama cielo, tierra y hombre. Reconocerlos de oído es lo primero que se aprende a oír de un guqin.", guqin.timbres()),
      seccion("afinacion", "Cómo se afina", "Siete cuerdas, pentatónica, sin semitonos: por eso casi cualquier combinación suena bien.", guqin.afinacion()),
      seccion("manos", "Qué hace cada mano", "Una pone el sonido, la otra pone la nota. La segunda es la que duele.", guqin.manos()),
      seccion("partes", "Por dónde se llama a qué", "Un metro veinticinco de madera hueca, con nombre en cada parte.", guqin.partes()),
      seccion("postura", "Cómo se sienta uno delante", "No se sujeta: se apoya.", guqin.postura()),
      seccion("notacion", "Cómo se escribe", "減字譜: caracteres que son una instrucción de manos, no un sonido.", guqin.notacion()),
      seccion("ejercicios", "Empezar a tocar", "Tres cosas que se pueden hacer en esta página, en orden.", guqin.ejercicios()),
      seccion("oir", "Oír el timbre", "Doce segundos de cuerda y la escala entera en bucle.", guqin.oir()),
      seccion("historia", "Tres mil años", "Lo poco que hay que saber para no confundir la leyenda con el documento.", guqin.historia()),
      seccion("anecdotas", "Lo que se cuenta", "Tres historias que llevan dos mil años explicando el instrumento mejor que un tratado.", guqin.anecdotas()),
      seccion("repertorio", "Qué escuchar", "Seis piezas y qué hace cada una.", guqin.piezas()),
      seccion("modelo", "Cómo suena esto", "Los audios los produce el build: lo que el modelo imita y lo que no.", guqin.comoSuena()),
    }, "\n"),
  })
end

return guqin
