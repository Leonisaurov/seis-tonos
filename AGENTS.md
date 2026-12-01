# Project notes

freecode reads this file before every change. Add anything it should always remember about this project.

## Qué es

Página de los seis tonos del cantonés, escrita entera en Lua. Un intérprete en
`src/` ejecuta `lua/page.lua` y **escribe el HTML en el build**: el resultado es
`site/`, archivos estáticos para cualquier alojamiento. No hay Worker ni servidor
propio: se quitó porque no hacía falta (y porque renderizar cuesta ~100 ms de CPU,
muy por encima de los 10 ms que da el plan gratuito de Cloudflare).

**Con opción.** La premisa es que *todo lo escrito* es Lua, no que la página no
pueda llevar JS. Los programas de la página se escriben en Lua (`client/*.lua`)
y se **traducen a JavaScript** (`src/emit.ts`): ese JS generado es el que entra
en el documento. Se apaga con `SEIS_TONOS_STATIC=1` (así se publica en GitHub
Pages) o no ejecutando `node scripts/build-client.mjs`.

## Cosas que hay que recordar

- Tras editar cualquier `.lua`: `node scripts/embed-lua.mjs` (regenera
  `src/luaSources.ts`, el texto que usan los scripts del build).
- `node scripts/check-lua.mjs` valida el HTML en los **dos modos**: la página
  estática sin `<script>`, y la que lleva el JS traducido en **una sola**
  etiqueta (`<script src="lua/page.js?v=hash" defer>`); en ambas, seis filas de
  tono y doce contornos (gráfico de escritorio y de móvil).
- Los WAV de `public/audio/` los produce `node scripts/build-audio.mjs`; no se
  sintetizan al pedir la página porque eso tardaba 5 s y cortaba la petición.
- El intérprete es Lua 5.4 completo (trece librerías, `goto`, `<const>`,
  `<close>`, corrutinas que suspenden a través de `pcall`). Los enteros son
  `bigint` y los flotantes `number`; las cadenas son bytes UTF-8.
- Las pruebas diferenciales son `node scripts/test-lua.mjs` (151 casos contra
  el Lua 5.4 oficial; `LUA_BIN` si el binario está en otro sitio). Hoy pasan
  todas, con 10 casos marcados `skip` que sólo ejecuta el traductor.
  `node scripts/test-js.mjs` hace lo mismo con el código **traducido a JS**
  (139 casos idénticos a la referencia) y `node scripts/test-dom.mjs` prueba el
  puente de DOM contra un DOM de juguete, sin navegador, pasándole los
  `client/*.lua` de verdad.
- `node scripts/build-client.mjs` traduce `client/*.lua` a JS y deja el paquete
  en `public/lua/`, más el generado `lua/runtime.lua`. Tras cambiar cualquier
  `src/*.ts` o `client/*.lua` hay que rerenderizar: `node scripts/build-site.mjs
  --js` (o `npm run site:js`).
- El paquete es **un archivo**: `scripts/bundle.mjs` enlaza los 18 módulos (motor
  copiado + Lua traducido) en `public/lua/page.js`, un script clásico con una
  IIFE por módulo en orden de dependencias. Eran 18 peticiones; es una, y ya no
  hay `?v=` por `import` que pueda mezclar versiones. El enlazador se niega ante
  import que no resuelve, export inexistente, `import * as`, `export default` o
  círculos: no enlaza a medias.
- `node scripts/check-lua.mjs` tiene dos comprobaciones que ya han mordido:
  el **presupuesto** del paquete (1 archivo, tope de bytes con gzip incluido) y
  la **equivalencia** de los dos modos, que normaliza los cinco
  sitios con permiso de diferir y exige que el resto del documento sea idéntico
  byte a byte. Si alguien añade un sexto sitio dependiente de JS, falla.
- `node scripts/serve.mjs` sirve `site/` (Node no trae servidor de archivos y no
  hace falta un paquete). `node scripts/publish-pages.mjs` genera y empuja a la
  rama `gh-pages` usando un worktree en `.gh-pages/`.
- Licencia MIT en `LICENSE`. Dos trabajos de Actions: `comprobaciones.yml` (las
  tres suites sin navegador) y `pagina-en-navegador.yml` (Chromium del runner con
  `@puppeteer/browsers`, `--mute-audio`, y `check-client.mjs`).
- El intérprete: `rawset` agranda la parte array empujando y debe limpiar el
  hash (una clave guardada antes de que el array llegara hasta ella queda
  duplicada y `pairs` no termina) y arrastrar del hash las claves que
  continúan la secuencia (sin eso, el `#` de una tabla contigua se queda
  corto). Regresión: "pairs tras rellenar hueco". Con huecos, el borde de `#`
  es indefinido en el manual; aquí se define como contiguo.
- Los colores del gráfico son `--p1` … `--p5` (grave a agudo). No existe `--p6`.
- Audio: `lua/audio.lua` genera los 25 WAV (contornos, palabras, cinco
  alturas en bucle, guqin y una pieza de 12 s). `public/audio/hold-N.wav` está
  calculado con un número entero de ciclos para que el bucle no tenga costura.
- Números: un decimal que no cabe en int64 **se vuelve flotante** (`9223372036854775808`
  es `9.2233720368548e+18`), pero un hexadecimal **da la vuelta** (`0xffffffffffffffff`
  es -1, `0x10000000000000000` es 0). Los bordes de `math.tointeger` se comparan en
  bigint: `Number(MAX_INT)` redondea a 2^63 y confunde. `tonumber` no protesta
  nunca: con nil, booleano, tabla o función devuelve nil, como Lua.
- `node scripts/audit.mjs` mide la página en un Chromium real por CDP
  (desbordes, recortes, contraste AA) en cuatro anchos. Necesita un navegador
  arrancado a mano en el puerto 9222; no usa Playwright.
- Repositorio: https://github.com/Leonisaurov/seis-tonos (rama `main`).
- Web publicada: https://leonisaurov.github.io/seis-tonos/ (rama `gh-pages`).
  Se genera con `node scripts/build-site.mjs`, que renderiza la página con Lua
  y copia los WAV a `site/`. Las rutas de audio son relativas (`audio/x.wav`)
  porque Pages sirve el sitio bajo `/seis-tonos/`.
- El audio está a 22 050 Hz, 16 bits. Las cinco alturas son la pentatónica de
  la menor (110, 131, 165, 196, 220 Hz) para que todo suene afinado.
- Las cuerdas son Karplus-Strong (`stringVoice` en `lua/audio.lua`), no senos
  sumados: así el ataque es de cuerda y la nota se apaga sola.

## El guqin tocable (`lua/qin.lua`)

- 7 cuerdas (sol2 la2 do3 re3 mi3 sol3 la3) × 7 puntos = **49 WAV**
  `qin-S-P.wav`. Más tonos, palabras, cinco alturas y la pieza: **67 WAV**.
- Sin JavaScript: cada punto es un `<a href="audio/qin-S-P.wav"
  target="qin-S-P">` que navega un `<iframe>` oculto; el navegador crea ahí su
  reproductor nativo y suena. Volver a pulsar reinicia y dos cuerdas se
  superponen. Los 49 marcos se declaran una vez (`qin.frames()`) y las dos
  maquetas los comparten.
- Dos maquetas: `wide` (horizontal, escritorio) y `narrow` (vertical, ≤720 px).
  **Un iframe no puede vivir dentro de un SVG**, por eso las zonas táctiles son
  HTML superpuesto con `position:absolute` sobre el dibujo.
- Geometría en unidades del lienzo: `from/to` (parte que vibra), `mid`
  (eje), `half` (media anchura máxima), `gap0/gap1` (separación de cuerdas en
  cada extremo), `headPad/tailPad` (lomo antes de cejilla y después del puente)
  y `tip` (redondeo de cada punta). El perfil es la tabla `SHAPE`, de 0 a 1.
- El cuerpo queda en ~4,2:1 de proporción: más achaparrado que un guqin real,
  pero es el mínimo para que siete cuerdas se puedan pulsar con el dedo.
- Las zonas del guqin y las notas son enlaces: llevan `draggable="false"` y
  `-webkit-user-drag: none`, si no presionar y arrastrar arrastra el enlace
  (su fantasma). Tocar barriendo (presionar en una cuerda y soltar en otra)
  **no suena con HTML y CSS**: el clic sale en el ancestro común, que no es un
  enlace. Lo hace `client/barrido.lua` cuando la página lleva el paquete
  traducido: 7 cuerdas distintas de un solo arrastre, comprobado por
  `scripts/check-client.mjs`.
- Probar arrastres por CDP: `Input.dispatchMouseEvent` con `buttons: 1` en los
  movimientos, y un escuchador de `dragstart` y `click` en el documento.
  Calcula las coordenadas **después** del `scrollIntoView` y de 900 ms: la
  página tiene desplazamiento suave.
- Herramientas para juzgar el dibujo **sin capturas** (no puedo ver imágenes):
  - `scripts/sketch-qin.mjs`: silueta en ASCII rellenando el polígono.
  - `scripts/profile-qin.mjs`: ancho del cuerpo en diez tramos y bordes en
    ASCII, muestreando con `getPointAtLength` (las curvas cuentan).
  - `scripts/measure-qin.mjs`: proporción, nombres que pisan la madera, cajas
    táctiles. Cambia a 390 px para medir la maqueta vertical.
- `scripts/check-qin.mjs` prueba el sonido de verdad: pulsa cada punto con
  clics reales de CDP y espera a que el reproductor del marco avance. Escribe
  `test-results/qin.{json,md}`.
- Las zonas táctiles llevan `min-width/min-height` (24 px, 32 px en móvil)
  porque el dibujo se encoge en tableta y quedaban por debajo del dedo.

## La partitura (`lua/partitura.lua`)

- Tres piezas cortas para cuerdas al aire (escalera, niebla, ronda). Cada nota
  es un enlace al MISMO marco oculto que el guqin: pulsar la partitura suena
  igual que pulsar la cuerda.
- El "sígueme" es CSS puro, sin JavaScript: el enlace pulsado conserva
  `:focus` y brilla; la nota siguiente late (`.sn:focus + .sn` es genérico;
  desde el guqin, Lua genera reglas por repetición
  `body:has(.qs-S:focus) .o-k + .sn`); la cola pendiente se apaga con
  `.sn:focus ~ .sn`; y por cada par de notas consecutivas late en el
  instrumento el punto exacto donde va la siguiente.
- La tira de notas se desplaza en horizontal en móvil: `.piece-block` lleva
  `min-width: 0` o el grid la estira y el scroll no llega nunca.
- Para probar foco por CDP hace falta `Page.bringToFront`: sin él
  `activeElement` apunta bien pero `:focus` no casa y los estilos parecen
  rotos cuando no lo están.

## El traductor Lua → JavaScript

### Cómo está partido el motor

- `src/luaHost.ts` — el **mundo de valores**: tablas, metatablas, operadores,
  llamadas, la librería estándar. Es lo único que necesita un programa ya
  traducido.
- `src/interp.ts` — `Interpreter extends LuaHost`: el walk-AST con generadores,
  para el servidor. `runLua` es el gancho que el host no implementa.
- `src/emit.ts` — el traductor: AST → texto JS. `scripts/build-client.mjs`
  despoja los tipos con `node:module` (`stripTypeScriptTypes`) y escribe
  `public/lua/{rt,app}` + `page.js` + `lua/runtime.lua` (generado, ignorado).
  **El navegador no recibe `parser.ts` ni `interp.ts`**: el script lo comprueba.
- La stdlib (`stdlib.ts`, `luaString.ts`, …) está tipada contra `LuaHost`, no
  contra `Interpreter`, así que sirve a los dos lados.

### Qué se traduce y qué no

Se traduce el lenguaje entero **salvo** `<close>` (el traductor se niega, no
emite nada aproximado) y salvo `coroutine`, `load`, `loadfile`, `dofile`,
`require`, `package`, que exigen el analizador o el walk-AST. `repeat ... until`
se traduce como `do { cuerpo; if c then break } while(true)`, que respeta que los
locales renuevan cada vuelta. `<const>` se traduce a `const` y escribir en uno da
el error de Lua (`H.constAssign`).

`goto` y `::etiqueta::` tienen tres traducciones exactas, y sólo ésas:

- etiqueta **al final** del bloque  → `LBL: { ... }` y el salto es `break LBL`
  (el `::continue::` de siempre);
- salto **hacia atrás**             → la región `[etiqueta, final]` va en
  `LBL: for (;;) { ... break; }` y el salto es `continue LBL`;
- salto **hacia delante** a una etiqueta del medio → se etiqueta sólo la región
  atravesada, y se rechaza si declara locales, que es la misma condición que
  pone Lua (un salto no puede entrar en el ámbito de un local).

Dos etiquetas objetivo en un mismo bloque, o saltos mezclados hacia delante y
hacia atrás a la misma, se rechazan con su línea y una salida sugerida.

### Límites

- `maxSteps = 400 000 000` y `maxMillis = 25 000`, pero el tiempo se mide **por
  ejecución** (`beginRun()`), no desde que se creó el host: en el navegador el
  host vive lo que vive la página, y un tope acumulado cortaría los programas al
  cabo de N segundos. Cada manejador de evento y cada temporizador llaman a
  `beginRun(4000)`.
- `maxDepth = 300` en el walk-AST: el techo real es la pila de JS con
  generadores, medida en ~341 niveles. El código traducido no gasta pilas por
  nivel de generador: llega a ~1200 y además es mucho más rápido (bucle de 3M de
  vueltas: ~240 ms traducido contra ~2,8 s interpretado).
- El desbordamiento de pila JS se convierte en `stack overflow` de Lua (en
  `LuaHost.fn`), no en un `RangeError` suelto.

### El puente de DOM (`src/domLib.ts`)

Tablas globales: `dom` (`query`, `all`, `create`, `body`, `point`, `on`, `ready`,
`active`, `hidden`, `selection`, `log`), cada elemento envuelto (`el:attr`, `el:closest`,
`el:all`, `el:query`, `el:addClass`, `el:class`, `el:style`, `el:on`, `el:focus`,
`el:click`, `el:scroll`, `el:box`, `el:dataset`), `timer` (`after`, `every`,
`clear`), `sound` (`play`, `stop`, `playing`, `volume`: la misma pila de `Audio`
con los WAV existentes), `store` (`get`, `set`, `remove`, `clear`: localStorage, y
ninguno lanza nunca — si el navegador lo bloquea, `get` da nil y los demás no
hacen nada) y `win`/`ventana`.

- Las cadenas Lua son bytes: el puente hace `fromBytes` al entrar al DOM y
  `toBytes` al salir; el programa de Lua no ve UTF-8 mezclado.
- Los métodos de elemento se documentan **con dos puntos** (`el:attr("href")`),
  así que el envoltorio descarta el primer argumento (`self`).
- En el evento, `ev.x`, `ev.y`, `ev.key`, `ev.target` son valores; `ev:prevent()`
  y `ev:stop()` son funciones.

### Comprobaciones

- `node scripts/test-js.mjs` — los mismos casos de `lua-cases.mjs`, traducidos y
  ejecutados con `LuaHost`, comparados con el Lua 5.4 oficial: **145/145** con
  salida idéntica (más 11 rechazos esperados: `coroutine`, `load`, `<close>` y el
  `goto` que cruza un local). Al comparar se normalizan las direcciones `0x…` de
  `tostring`.
- `node scripts/test-dom.mjs` — DOM de juguete (elementos, burbujeo de eventos,
  reloj falso, `Audio`, `localStorage`) e instala el puente de verdad sobre un
  `LuaHost`. Corre los `client/*.lua` traducidos: el barrido de 7 cuerdas y el
  botón Sonar se comprueban aquí sin abrir navegador. El motor de selectores es un
  subconjunto (compuestos y descendientes) y **dice** cuando un selector no lo
  entiende, en vez de fallar en silencio.
- Cada caso de `test-dom.mjs` y cada interacción de `check-client.mjs` llevan
  **presupuesto de pasos** (`H.steps`, acumulado, así que se mide la diferencia
  entre dos lecturas). Los topes van con el número medido en el comentario y con
  el porqué en el mensaje de fallo; están puestos a ~5× sobre lo medido, que es
  lo que hace que cacen un bucle cuadrático y no una centésima. Comprobado con
  sondas: un barrido que recorre `dom.all(".qin-hit")` en cada movimiento da
  328/110 ✗, y una partitura que repasa lo tocado por nota da 70/50 ✗.
- `node scripts/check-lua.mjs` — comprueba los dos modos: la versión estática sin
  una `<script>`, y la versión en vivo con **una sola** etiqueta apuntando a
  `lua/page.js?v=hash`, sin JS en línea ni manejadores `on*=`, con el bundle
  enlazado (una cabecera por módulo anunciado, sin `import`/`export` sueltos,
  compila como script clásico) y los tres mandos de reproducción.
- `node scripts/check-client.mjs` — Chromium real por CDP con **entradas de
  confianza** (el navegador solo deja sonar tras un gesto): arranque, barrido de
  7 cuerdas, reproducción de la pieza, teclas y el **barrido táctil en la maqueta
  vertical** (`Emulation.setDeviceMetricsOverride` a 390 px e
  `Input.dispatchTouchEvent`, que es como se usa de verdad). Escribe
  `test-results/client.md`. Necesita el sitio servido: `node scripts/build-site.mjs
  --js && node scripts/serve.mjs`.

### Cosas que se rompieron y cómo se arreglaron

- Una tabla Lua tiene método `next`, y un arreglo de valores es iterable: para
  saber si una nativa devolvió un generador hay que comprobar **las dos** cosas
  (`LuaHost.setNative`). Con sólo `next`, `dom.all` se tomaba por generador.
- `pointerleave` en el `body` se dispara también al pasar de una zona a otra
  durante un arrastre con ratón: cortaba el barrido en el primer movimiento. No
  se escucha; salir de las cuerdas se detecta porque `dom.point` devuelve nil.
- El caché: antes cada `import` del paquete llevaba su `?v=<id>` porque el
  navegador mezclaba un `page.js` nuevo con un `luaHost.js` viejo. Con el paquete
  enlazado en un archivo sobra: un hash, una petición.
- Node no despoja los tipos de un método llamado `declare` (lo confunde con el
  modificador de TS): en `emit.ts` se llama `bindName`.

## Los programas de la página (`client/*.lua`)

- `barrido.lua` — presionar y cruzar cuerdas las hace sonar (enlace → iframe
  sólo suena al soltar sobre el mismo elemento). Toca con `sound.play` del mismo
  WAV y anula el clic que vendría detrás; el teclado (`Enter` sobre el enlace)
  sigue sonando como siempre, y sin JS la página hace exactamente lo de antes.
- `partitura.lua` — botón «Sonar» por pieza: enfoca nota por nota a 700 ms. El
  «sígueme» no se reescribe: es el CSS que ya existía (`:focus`, `.sn:focus +
  .sn`, `.sn:focus ~ .sn`, `fin`). Escapa para. Se para también al ocultar la
  pestaña (`visibilitychange` + `dom.hidden()`), porque un temporizador seguiría
  sonando en otra app. El botón sólo se dibuja si `client.enabled()`
  (`lua/partitura.lua`).
- `teclas.lua` — `1`–`7` son las cuerdas al aire, `q`/`w` suben y bajan el punto;
  escribe en `.qin-estado`, que `lua/qin.lua` dibuja sólo cuando el paquete existe.
  El punto elegido se guarda en `store` (localStorage) y se recupera al abrir: es
  lo que destapó el error de `tonumber(nil)`.
- La llave es `lua/client.lua`: `enabled()`, `head()` (la única `<script>` del
  documento), `css()` (lo que no tiene sentido en la versión estática) y
  `summary()` (el pie de página dice de dónde sale el JS).

## Cosas que se rompen al reiniciar el entorno

- El remote `origin` desaparece: `git remote add origin
  https://github.com/Leonisaurov/seis-tonos.git`.
- `public/lua/` y `lua/runtime.lua` son generados y están ignorados: sin
  `node scripts/build-client.mjs` la página sale en modo estático y `check-lua`
  no comprueba el paquete.
- Los WAV grandes se pierden del árbol de trabajo: `node scripts/build-audio.mjs`
  los regenera todos (unos 5 min). Lánzalo en `tmux`, no con `&`.
- El binario de Lua se pierde: `cd ~/.cache/lua/lua-5.4.7 && make linux`
  (la variante `linux-readline` falla en esta imagen), o `LUA_BIN=/usr/bin/lua5.4`
  con el paquete de apt.
- Chromium: arrancarlo en tmux en el puerto 9231 y usar `CDP_PORT=9231`.
- El shell corta a los 90 s: las pruebas de sonido largas van en tmux con el
  resultado a un archivo.
