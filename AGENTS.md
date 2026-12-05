# Project notes

freecode reads this file before every change. Add anything it should always remember about this project.

## Qué es

Sitio de **tres páginas** escritas enteras en Lua: la portada (`lua/indice.lua`), los
seis tonos del cantonés (`lua/page.lua`) y el guqin tocable con su escuela y su historia
(`lua/pagina-guqin.lua`). `page.lua` es además el que presta el armazón: `page.head(o)`,
`page.styles()`, `page.nav(activa)` y `page.doc{o}` construyen las tres, y los módulos se
cargan con `dofile` (no hay `require` en el navegador). Las páginas son **planas**, sin
subcarpetas, a propósito: las 67 rutas de audio son relativas (`audio/x.wav`) y GitHub
Pages sirve todo bajo `/seis-tonos/`; una subcarpeta obligaría a repasarlas todas y los
nombres de los 49 marcos de `qin.lua`. Un intérprete en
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

- `node scripts/build-site.mjs` renderiza **las tres** páginas (lista `PAGINAS` en el
  script) en intérpretes separados, para que el estado de una no se filtre en otra.
- Los scripts que miran la página apuntan ahora a la página concreta:
  `check-client.mjs` y `build-og.mjs` a `cantones.html`, `check-qin.mjs` y `shoot-qin.mjs`
  a `guqin.html`, y `audit.mjs` recorre las tres × cuatro anchos (12 combinaciones).
- `check-lua.mjs` tiene un bloque por páginas: una sola `<script>` en el modo vivo y cero
  en el estático, sin JS en línea ni manejadores `on*=`, los tres enlaces del mapa con
  exactamente un `aria-current="page"` **en enlaces** (el selector CSS también lleva el
  texto y contaba dos), títulos distintos, `og:image`, y la equivalencia de los dos modos
  normalizada. El cantonés y el guqin exigen además sus 49 marcos y las 98 zonas táctiles.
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
- Las pruebas diferenciales son `node scripts/test-lua.mjs` (**228 casos** contra
  el Lua 5.4 oficial; `LUA_BIN` si el binario está en otro sitio): 215 correctas y
  13 marcados `skip`, que sólo ejecuta el traductor.
  `node scripts/test-js.mjs` hace lo mismo con el código **traducido a JS**
  (**223/223** idénticos a la referencia, con 5 rechazos esperados) y
  `node scripts/test-dom.mjs` prueba el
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
  el **presupuesto** del paquete (1 archivo, tope de bytes con gzip incluido;
  `TOPE_BYTES` está en 204 000 sobre ~146 700 de hoy con el recorte por defecto —
  se subió desde 200 000 cuando llegó el `<close>` aplazado, y el minificador
  devolvió el margen) y
  la **equivalencia** de los dos modos, que normaliza los seis
  sitios con permiso de diferir y exige que el resto del documento sea idéntico
  byte a byte. Si alguien añade un séptimo sitio dependiente de JS, falla.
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
- Un `name:` de paso de Actions con `: ` sin comillas rompe el trabajo **antes**
  de arrancar: GitHub lo marca como fallo del archivo de workflow, en 0 s y sin
  log. Cayó `comprobaciones.yml` una vez. `check-lua.mjs` lo comprueba (12 nombres)
  porque el proyecto no trae analizador YAML y Python no está en el runner.
- **Al delegar, cada agente en su propio worktree** (`deepai_thread_launch` +
  `workspaceStrategy`): los hijos de `delegate_task` comparten el árbol del padre y
  se estorban. Ver la sección «Delegar: cada agente, en su propio worktree».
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

Se traduce el lenguaje entero, **incluidos `<close>` y `coroutine`**. Sólo se
niegan `load`, `loadfile`, `dofile`, `require` y `package`, que exigen el
analizador o el walk-AST. `repeat ... until`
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
`frame`, `clear`), `sound` (`play` —con volumen por nota opcional—, `stop`,
`playing`, `volume`: la misma pila de `Audio`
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
  ejecutados con `LuaHost`, comparados con el Lua 5.4 oficial: **223/223** con
  salida idéntica (más 5 rechazos esperados: 2× `load`, el `goto` que cruza un
  local, y 2× `yield` que alcanza un metamétodo por función conocida o por
  parámetro). Al comparar se normalizan las direcciones `0x…` de
  `tostring`.

### `<close>` y corrutinas en el traductor

- **`src/emitYield.ts`** (568 líneas) analiza la **procedencia** de
  `coroutine.yield`, no los valores: fichas `func` / `nat` / `propaga` (`pcall`,
  `xpcall`) / `yld` / `data` (no callable) / `incierto` (parámetros, varargs,
  campos de tabla, receivers de método, resultados de nativa), con punto fijo. Si
  el callo de una llamada es `yld`, `incierto` o una función ya marcada, ésa es
  generadora y la llamada se delega. **Se apaga si el chunk no menciona
  `coroutine`**: los `client/*.lua` salen sin un solo `function*` (los 18
  `function*` del paquete están en `rt/*`, que es el motor; `app/*` no tiene
  ninguno).
- `<close>` sale como `const _$c = []; try { … } catch (_$err) { …
  H.closeList(_$c, H.errorValue(_$err)) … } finally { … H.closeList(_$c, null) … }`,
  en orden inverso, con el error en vuelo como segundo argumento y sustituyéndolo
  si `__close` falla (la cadena de `luaD_closeprotected`). Sale bien por `return`
  multi-valor, `break`, `goto` hacia atrás (la lista vive dentro del `for(;;)` de
  la región: se cierra y renace en cada vuelta), `goto` hacia delante y excepción.
- Funciones marcadas: `H.gfn(name, function* (_$a) …)` frente a `H.fn`; llamadas
  `yield* H.apply(...)`, métodos `yield* H.methodG(...)`, y el iterador de
  `for ... in` delegado igual. `pairs`/`ipairs`/`gmatch`/`coroutine.wrap` no marcan.
- El cuerpo del chunk **no puede ser generador** (el arranque llama a `main` en
  síncrono); no hace falta: ahí `I.current` es el hilo principal y
  `coroutine.yield` da el error de Lua en vez de ceder. Una marcada pasada a
  `table.sort`, `string.gsub`, `dom.on` o `timer.after` se llama en frontera C y el
  binario también falla (`attempt to yield across a C-call boundary`), así que
  coincide.
- Rendimiento: bucle de 3 M sin corrutinas 152 ms traducido (no es generador); 1 M
  de `yield`/`resume` 877 ms traducido frente a 4 300 ms interpretado.
- **`<close>` aplazado cuando el error huye del cuerpo (arreglado, medido contra
  el binario):** `lua_resume` corre con `luaD_rawrunprotected`, **no** con
  `luaD_pcall`, así que su ruta de error no llama a `lua_closethread`: un error que
  sale del cuerpo de una corrutina **no corre ningún `__close`**, los deja
  pendientes *sobre el hilo*. Los tres casos, y así están:

  · `pcall(g)` dentro del cuerpo → cierra al instante en la frontera (`luaB_pcall`
    sí es `luaD_pcall`);
  · error que sale del cuerpo → no cierra nada: `LuaHost.aplaza` mueve los valores
    a `thread.closing` (orden interior→exterior) y guarda el mensaje en
    `thread.error` con `thread.muere`;
  · `coroutine.close` de ese hilo muerto → los corre con ese mensaje como error en
    vuelo, **sustituyéndolo** si alguno falla, y devuelve `(false, mensaje)`
    (aridad 2); la segunda vez el hilo ya está reiniciado → `(true)` (aridad 1).

  El contador que lo decide es `LuaThread.pcalls` (vivas de `pcall`/`xpcall` en el
  hilo): con `pcalls > 0` hay frontera donde cerrar y no se aplaza. En el
  traducido la marca llega porque `conCierres` pasa `true` a `closeList` sólo en el
  `catch` (el `finally` es el camino normal y cierra siempre) — y como un error
  propagado SÍ recorre los `finally` de los generadores, el orden interior→exterior
  sale solo. `coroutine.wrap` sí drena al instante (`luaB_auxwrap` llama a
  `lua_closethread`): los `__close` reciben el mensaje tal como mató al hilo, y la
  posición del *llamador* se añade después, sólo si el valor es cadena. La GC no
  corre pendientes: un hilo muerto que nadie cierra no cierra nada (medido, con dos
  `collectgarbage("collect")` y `__gc` y `__close` juntos).

  Los casos están en `scripts/lua-cases.mjs` (familias `aplazado:` y `posicion:`).
  Los `print` de esos casos no pueden mostrar el hilo ni una tabla: `test-lua.mjs`
  compara stdout sin normalizar direcciones, así que se imprime `#r`, `r[2]` y
  `coroutine.status(co)` en vez de `{coroutine.close(co)}`.

- **Divergencia que queda en el camino traducido (documentada con `expectJs`, no
  arreglada):** un `__close` que **cede** en la frontera de un `pcall` debe
  suspender la corrutina (`CIST_CLSRET`); el walk-AST lo hace igual que el binario,
  pero el traducido saca `attempt to yield across a C-call boundary` porque
  `emitYield` no sabe que ese cierre puede ceder — la procedencia del cedente
  entra por el *valor devuelto* por una función (`clY()` devuelve la tabla con su
  `__close`), no por un `yield` visible en el flujo. Es el mismo límite de los dos
  rechazos de `__index`, con la diferencia de que aquí no se puede rechazar: el
  chunk compila y corre. Arreglarlo pide que `emitYield` marque toda función con un
  bloque `<close>` (hoy `client/*.lua` no tiene ninguno, así que el coste en el
  paquete sería cero), y no se hizo en este arreglo para no mezclar las dos cosas.

- **La posición en los errores de corrutina** (el otro defecto que había aquí):
  `atError` ya ponía `stdin:N:` en `cannot resume dead coroutine`; lo que faltaba
  era `coroutine.wrap`, que en `luaB_auxwrap` escribe `luaL_where(L, 1)` delante
  **sólo si el llamador es código Lua** y **sólo si el error es cadena** (una tabla
  de `error({t=1}, 0)` pasa tal cual, por eso `pcall(w)` puede devolver una tabla).
  Para saber lo primero el host lleva `fronteraC`/`enC`: lo marcan `callValue` y
  `pcall`/`xpcall` al entrar, y lo consume `applyInner`. Con esto el iterador `for`
  sobre un `wrap` agotado da `stdin:41: cannot resume dead coroutine` como el
  binario.

- `node scripts/test-dom.mjs` — DOM de juguete (elementos, burbujeo de eventos,
  reloj falso, `Audio`, `localStorage`) e instala el puente de verdad sobre un
  `LuaHost`. Corre los `client/*.lua` traducidos (15 casos, ~36.700 pasos): el
  barrido de 7 cuerdas, el botón Sonar, el juego de notas —tecla, nota que se
  pasa (y suena), **toque en una calle**— y que `teclas.lua` y `ritmo.lua` no se
  pisen (una sola reproducción por tecla durante la partida), y el modo
  **concierto** entero —tres vidas, ×2 en la segunda nota, derrota a la tercera
  pérdida, récord por pieza y rejugar la misma pieza—. El reloj de juguete
  trae `requestAnimationFrame` **de un solo disparo** (con `cada` duplicaba la
  cola y no terminaba) y `avanzar` tiene tope de vueltas. El motor de selectores
  es un subconjunto (compuestos y descendientes) y **dice** cuando un selector no
  lo entiende, en vez de fallar en silencio.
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
  7 cuerdas, reproducción de la pieza, teclas, el **barrido táctil en la maqueta
  vertical** y el **juego con el dedo**, los dos a 390 px con
  `Emulation.setDeviceMetricsOverride` e `Input.dispatchTouchEvent`, que es como
  se usa de verdad, y el **modo concierto** (elegir el modo con un clic de verdad,
  ver que cambia el marcador y que una tecla suma puntos con combo). Son 11
  pruebas. Escribe `test-results/client.md`. Necesita el sitio servido:
  `node scripts/build-site.mjs --js && node scripts/serve.mjs`.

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

## El analizador JavaScript (`src/jsLexer.ts`, `src/jsParser.ts`)

Es la pieza que faltaba para el camino inverso: **JavaScript → Lua**. Con él un
proyecto escrito en JavaScript puede pasar a Lua y trabajar desde ahí.

- `jsLexer.ts`: tokeniza con las dos cosas que un `replace` no puede hacer sin
  romper nada — el **ASI** (cada token lleva `nl`: si delante hubo salto de
  línea) y la decisión **división o regex** (depende del token anterior; tras
  `}` se decide por división, documentado). Los literales de plantilla se
  tokenizan enteros, con las expresiones `${…}` anidadas por recursión: una
  plantilla dentro de otra no lo engaña.
- `jsParser.ts`: AST propio (no ESTree), con las decisiones del lenguaje ya
  resueltas: ASI, `case`/`default`, patrones de desestructuración, `?.`,
  detección de `this`/`arguments` por función (el traductor los necesita antes
  de decidir si puede). `for (a in b)` se parsea con el flag `sinIn`, porque si
  no el `in` se come el resto.
- El AST usa `k:` como el de `parser.ts`, y los campos son los mínimos.

### El fuzzador (`scripts/fuzz-*.mjs`)

`node scripts/fuzz-j2l.mjs --prueba` genera programas JavaScript, los traduce,
los ejecuta con Node y con el Lua 5.4 oficial y compara stdout byte a byte; si
divergen, minimiza con delta-debugging sobre sentencias, líneas y literales, y
agrupa por firma (tipo + primera línea divergente + clases de error) para no
minimizar hacia otro bug.

- `fuzz-gen.mjs` — generador dirigido por tipo (precedencia y ASI, `++` con
  efecto, arreglos con huecos, spread, closures con binding por iteración,
  `switch` con caída, `try/finally`, etiquetas, clases con `super`, métodos de
  nombre reservado en Lua).
- `fuzz-run.mjs` — ejecuta y compara. Cada hijo (traducción, Node, Lua) lleva
  timeout.
- `fuzz-j2l.mjs` — conduce el lote (semilla, jobs, agrupación) y escribe
  `test-results/fuzz-j2l.md`. Código 1 si hay divergencia **nueva**; las que
  coinciden con los límites escritos (astral, `J.despl`, propiedades sobre
  funciones) se marcan como conocidas.
- **Verde de verdad, medido:** las 20 semillas de Fibonacci (1, 2, 3, 5, 8, 13,
  21, 34, 55, 89, 144, 233, 377, 610, 987, 1597, 2584, 4181, 6765, 10946) × 60
  programas dan **60 idénticos y 0 bugs distintos cada una**. `--prueba`
  (semilla 1234, 40 programas) también. No está en CI porque un barrido de 20
  semillas no cabe en un trabajo razonable: `npm run fuzz:j2l` lo corre a mano y
  su informe es `test-results/fuzz-j2l.md`.
- Lo que hizo falta para llegar ahí, y que hay que respetar al tocar el
  arnés: el veredicto `cuelga-ambos` (los dos motores sin terminar es un
  empate, no una divergencia), `timeout-node`/`timeout-lua` fuera de «nuevos» y
  de la minimización, y `sinPila` quitando las líneas `    at …` antes de
  comparar, porque la pila de Node y la de Lua nunca coinciden línea a línea.
- El mensaje del `TypeError` de un valor **no iterable** es lo último que se
  portó, y tiene **tres rutas** en V8 (medidas, con el código de V8 delante):
  - protocolo de iteración (`for…of`, `[...v]`, desestructurar un nombre o
    literal): «<texto> is not iterable», con el texto del `CallPrinter`; si el
    texto es una llamada (`o.M(...)`), «… is not a function or its return value
    is not iterable»;
  - `...` **final** en argumentos: «Spread syntax requires
    ...iterable[Symbol.iterator] to be a function», salvo `null`/`undefined`, que
    dan «<texto> is not iterable (cannot read property null|undefined)»;
  - `...` con algo detrás: «<tipo> <valor> is not iterable (cannot read property
    Symbol(Symbol.iterator))» con el formato de `BuildDefaultCallSite` (`number
    -1`, `object null`, `object` a secas para un objeto, `undefined` sin
    «object»).
  La ruta la decide `CallBase::ComputeSpreadPosition` por el **primer** `...`, y
  llega al prelude como dos argumentos más de `J.despl`/`J.ext` (texto y ruta);
  el envoltorio los guarda y `J.args`/`J.argsMulti`/`J.arr`/`_varargs` los
  propagan al aplastar. Los envoltorios viejos sin texto siguen valiendo.
- Tres cosas del emisor que sólo se ven en estos mensajes: un `...` dentro de un
  literal de arreglo pasa por `J.ext` (ruta «protocolo»), la desestructuración
  de arreglo pide el texto de su fuente **y** cambia de ruta según el tipo de
  fuente (nombre/literal → «protocolo»; miembro/llamada/`new` → «resto», que es
  el mensaje por valor), y `for…of` pasa el texto de su sujeto.
- Lo que costó llegar aquí, y que hay que respetar al tocar el prelude: el
  modelo de **huecos** de arreglo (`J.hueco()` y el conjunto `\1h`, un hueco no
  es `undefined`), la **presencia de `undefined` como propiedad** propia, el
  **`String(fn)`** (el texto fuente lo captura el lexer y lo guarda
  `J.fuenteFn`/`FUENTE_FN`), las **claves `undefined`/`NaN`** de `Map`/`Set`
  (`NILCLAVE`/`NANCLAVE`: en Lua `nil` no puede ser clave), el `ToPrimitive` de
  función (su texto, no «function»), `localeCompare` con el modelo de collation
  generado, y las **tres lecturas que lanzan en JavaScript y en Lua no**:
  nombre sin declarar y zona muerta temporal (`src/jsScopes.ts` → `J.referencia`)
  y llamar a algo que no es función (`src/jsCallText.ts` → `J.noEsFuncion`).

## El traductor JavaScript → Lua (`src/jsToLua.ts`)

`node scripts/test-j2l.mjs` es la prueba: cada caso de `scripts/js-cases.mjs` se
ejecuta con **Node** y el Lua traducido se ejecuta con el **binario de Lua 5.4
oficial** (no con `src/interp.ts`), y se compara la salida byte a byte. Eso
prueba dos cosas a la vez: que la semántica coincide y que el generado es Lua
estándar.

- Todo lo aritmético pasa por el prelude (`lua/jsrt.lua`, tabla global `J`):
  `J.add` (concatena si alguno es cadena), `J.div` (siempre flotante), `J.mod`
  (fmod con el signo del dividendo), `J.str` (formato de número de JavaScript,
  con `-0` y el exponente `e+21`), `J.t` (verdad de JS: `0` y `""` son
  falsos). En Lua `if (x)` no puede ser `if x`, y `6/3` no es `2`.
- Arreglos de JavaScript = tablas Lua **indexadas desde 0** con campo `n`: así
  `a[0]` se traduce sin desplazar y el Lua generado sigue pareciendo JavaScript.
- `null` y `undefined` se juntan en `nil`: es un límite del modelo, documentado
  arriba en «Problemas conocidos», no un descuido que tapar.
- Se niega (con línea y salida sugerida) lo que no tiene traducción exacta:
  `import`/`export`, `async`/`await`, `function*`/`yield`, regex, `this` fuera de
  método, `arguments`, accesores `get`/`set`, plantillas etiquetadas, `with`,
  `eval`, `debugger`, y `break`/`continue` dentro del cuerpo de un `try`.
- Tres detalles del Lua generado que hay que respetar si se toca el emisor:
  - **Una sentencia que empieza por `(` se funde con la anterior** (Lua no exige
    `;`): `dofile("x")\n(f)(a)` es una llamada a lo que devolvió `dofile`. El
    emisor pone un `;` delante en `linea()`.
  - `continue` sale como etiqueta **al final del cuerpo** del bucle (`::cN::`), y
    `break` como `break` salvo cuando tiene etiqueta. La regla de Lua que lo
    permite: una etiqueta al final de un bloque está fuera del ámbito de los
    locales del bloque (comprobado contra el binario).
  - `switch` con caída de caso se emite con el dispatch `if/elseif … goto` y una
    etiqueta por caso, en orden de aparición; los locales del `switch` se
    declaran antes del dispatch, porque en JavaScript comparten un único ámbito
    entre casos y Lua rechazaría el salto si no.
- `for (let i = …)` necesita **una binding nueva por iteración** (tres closures
  sobre `i` dan 0,1,2 en JS y 3,3,3 en un Lua ingenuo): el emisor copia el
  contador al entrar en el cuerpo y el `update` mueve el de fuera.

## El minificador (`scripts/minify.mjs`)

Hecho sobre el lexer, no sobre expresiones regulares. No renombra (eso pide
ámbitos y, si se equivoca, el programa deja de ser el mismo). Quita comentarios
y espacios donde es demostrablemente inocuo, reescribe números a la forma más
corta que round-trea y elige la comilla que menos escapes cuesta. Antes de
escribir comprueba dos cosas: que la **secuencia de tokens** del original y del
recortado es idéntica, y que los dos **se ejecutan igual** en un `vm`.

- Con el juego dentro: 222 076 → **144 785 bytes** (−34,8 %) y 49 708 →
  **34 902** con gzip −9 (−29,8 %). El build informa de los dos números; el
  segundo se mide enlazando otra vez **sin** recorte, no se estima.
- **Es el default.** `build-client.mjs` pasa `minificar` al enlazado como
  `recorta`, y `bundle.mjs` lo aplica **cuerpo a cuerpo y después de analizar
  cada módulo**: el armazón (cabecera `/* ----- rt/x.js ----- */` + IIFE) queda
  intacto, que es lo que `check-lua.mjs` cuenta para probar que hay un bloque por
  módulo anunciado. Recortar el bundle ya enlazado dejaba esa comprobación a
  ciegas; recortar los cuerpos antes de enlazar rompía la lectura de `import`
  («no entiende el final de import {LuaHost}from…»). Los dos fallos salieron al
  hacerlo por defecto y fallan ruidosamente.
- `SEIS_TONOS_MINIFY=0 node scripts/build-client.mjs` devuelve el paquete
  legible, con la sangría del TypeScript original, para leer qué se mandó al
  navegador. Es un archivo en los dos casos.
- `node scripts/build-client.mjs` es reproducible: el mismo árbol da el mismo
  `page.js` byte a byte (y el mismo hash), con recorte o sin él.

## El prelude de JavaScript (`lua/jsrt.lua`) y el traductor JS → Lua

- `lua/jsrt.lua` (~5.100 líneas) define la tabla global `J`: semántica de
  JavaScript en Lua 5.4 puro. Es el runtime del Lua que emite `src/jsToLua.ts`
  (contraparte de `src/emit.ts`, que va en el otro sentido). Corre igual en el
  binario oficial y en `src/interp.ts`.
- El encabezado del archivo es el contrato: modelo de valores (entero <2^53 en
  el canal entero, `-0`/NaN/±Inf en el flotante; `undefined` = `nil`, con
  `J.NULO` si se quiere distinguir `null`), y los convenios del generado
  (`J.argsMulti(J.despl(v, texto, ruta))` en llamada —`J.despl` **no es
  invocable**, es un envoltorio—,
  `J.args(...)` devuelve ARREGLO, `J.it` devuelve FUNCIÓN
  para el `for` y `J.iterador` la tabla encadenable, `J.met` da la función cruda
  con el receptor delante, `J.clase`/`J.nuevo`/`J.SUPER`, errores como clases
  globales, `J.cierra` para `finally`).
- Palabras reservadas de Lua como nombre de método (`repeat`, `end`, `in`) no
  se pueden escribir con dos puntos: `(J.met(s,"repeat"))(s,2)`.
- `node scripts/test-jsrt.mjs` — **153 casos comparados con Node** (salida byte a
  byte) y ejecutados además con el Lua oficial y con `src/interp.ts`.
  `--solo=texto`, `--verbose`; escribe `test-results/jsrt.md`. Hoy: **150 verdes**,
  **3 límites** (`String(función)`, `in sobre arreglos y cadenas`, y el corte de
  línea de `console.log` en contenedores largos), **0 `pendiente`**, 0 desacuerdos
  de motor, 0 fallos. Estable en tres ejecuciones.
- Qué trajo la barrida de los 44 `pendiente` (8 fueron arreglo en `J`, 34 caso
  reescrito, ninguno borrado): `Object.freeze`/`seal`/`preventExtensions` de verdad
  (tabla débil `CONGELADO` chequeada en `ARRA.__newindex`, `escribeClave`,
  `escribeInstancia`, `J.escribe`, `J.borra`) — **dejó de ser un límite** ✓;
  `console.log` con `ANCHO` 71 (Node usa columnas−2) y referencias circulares
  numeradas (`<ref *1]`, `[Circular *1]`); arreglos con propiedades extra en orden
  de inserción (`ordenAade` + `ORD`); huecos saltados en 11 métodos de arreglo;
  `replace`/`replaceAll`/`split` (sólo lanza un patrón sin traducir; una tabla se
  convierte con `ToString`; añadidos `J.regexp`/`J.esRegExp`); `apply`/`call`/`bind`
  y `Function.length` (registro `ARIDAD` + `J._aridad`, con `debug.getinfo` de
  respaldo); `localeCompare` (collation en dos pasadas, aproximación documentada);
  `Number.prototype.toString(radix)` con fracción (la convergencia se calcula
  sumando la diferencia a `x` de una sola vez: `0.5` en base 3 daba 300 dígitos y
  no terminaba) y `J.obj` con una tabla en posición de clave = fuente de spread.
- **9 casos llevan `limite:` pero sólo 3 divergen de verdad**: los otros 6 salen
  `pass-limite-superado` y se mantienen porque describen el modelo del traductor
  (`null`/`undefined` compartidos, `J.NULO`, puntos de código vs unidades UTF-16).
  No son deuda: son contrato escrito. La guarda de `test-jsrt.mjs` ahora sí
  distingue `limite` de caso sin verificar (antes no).
- El `src/interp.ts` no permite `setmetatable` sobre cadenas ni indexarlas
  (`luaHost.ts:265`), así que en los programas del prelude **las cadenas no se
  manejan con `s:metodo(...)`** sino con `J.met("metodo", s)` / `J.strLen`. Era lo
  que bloqueaba la mayoría de los pendientes; reescritos con `J.met` pasan.
- `node scripts/test-j2l.mjs` — los casos de `scripts/js-cases.mjs` traducidos
  con `src/jsToLua.ts` y ejecutados sobre el prelude, contra Node. Hoy **34/34**
  (12 rechazos verificados + 22 programas con salida idéntica byte a byte).
- Lo que dejó cerrado la barrida del fuzzador (todas medidas contra Node y
  anotadas como caso en `scripts/jsrt-cases.mjs` o `scripts/js-cases.mjs`):
  - **`enteroBase`** es el `DoubleToRadixStringView` de V8 portado: mientras
    `entero / r >= 2^53` se va sacando un `"0"` y dividiendo. Sin eso,
    `(12345678901234567000).toString(36)` salía con dígitos de más. Validado en
    14 371 pares (valor × base).
  - **`copiaFuente`** (spread de objeto): un origen con `undefined` en una clave
    hace `rawset(o, k, nil)` **y** `marcaPresente`, así que
    `{a:1, ...{a:undefined}}` se imprime `{}` y `Object.keys` ve la clave. Un
    `rawset` a `nil` solo borraría la clave y el objeto seguiría diciendo `{a:1}`.
  - **`Number()`** va por `J.Number` (el emisor ya no emite `J.num`):
    `Number()` y `Number(...[])` dan `0` porque el `__call` de `numero` trata la
    lista vacía como cero, que es lo que hace `ToNumber()` de `undefined`.
  - **`MET_STR.search`** rechaza un patrón con metacaracteres con el error de
    «regex sin traducir» (antes lo interpretaba como texto literal); el detector
    es `J.tieneMeta`, colgado de `J` y no un `local` nuevo, porque el prelude
    está en el tope de 200 locales activos del chunk.
  - **`insp`**: una clase con campos estáticos sale `[class K] { st: 5 }` — los
    campos propios de la tabla de la clase, en orden de `ORD`, sin los métodos.
    Y el corte por profundidad va **después** de resolver el vacío: `[]`, `{}`,
    `Map(0) {}`, `Set(0) {}` y las instancias se imprimen enteros a cualquier
    profundidad; sólo un valor **no vacío** degrada a `[Array]`/`[Object]`/`[Q]`.
    Por eso `[[[[]]]]` conserva sus corchetes.
  - **`JSON.stringify`**: `space` sólo se honra si es número o cadena; un
    booleano se ignora (antes `'true'` como tercer argumento indentaba).
  - **`-` siempre por `J.neg`**: Lua pierde el signo de un cero entero, y
    `-(0 >> 0)` o `-(1 - 1)` tienen que dar `-0` (y `1/-(0>>0)` dar `-Infinity`).
- De las cuatro deudas que dejó la barrida, **tres ya están cerradas** (medidas
  contra Node; las tres tienen caso en `scripts/js-cases.mjs`):
  - `src/interp.ts` sí recorre secuencias UTF-8 de cuatro bytes:
    `utf8.len(utf8.char(0x1f600))` da `1`, como el binario (medido hoy; la nota
    vieja decía que daba `nil`). El caso `charCodeAt y codePointAt` **sigue** en
    `limite:` por otra razón, la de verdad: las cadenas del prelude miden puntos
    de código, no unidades UTF-16.
  - El spread de objeto lo emite `J.extinto(nil, a)` con el destino delante, así
    que `{...a, ...b, k: 4}` da `{"x":1,"y":2,"z":3,"k":4}` y `{..."ab"}` da
    `{"0":"a","1":"b"}`. El trabajo de `J.obj` con una tabla en posición de clave
    se queda como red de seguridad.
  - El encabezado de `lua/jsrt.lua` ya no dice que `J.despl` sea la forma de
    llamada: documenta `J.argsMulti(J.despl(v, texto, ruta))` y avisa de que
    `J.despl` es un envoltorio, no algo invocable.
- **El receptor de una llamada de método lo decide la función, no la llamada**
  (esto era la cuarta deuda y está cerrada). `J.met(o,"m")` sólo resuelve la
  función; quien llama es `J.aplica(f, receptor, …)`, que pasa el receptor
  delante **sólo si la función lo espera**. El emisor marca con
  `J.sinReceptor(f)` toda función cuya cabecera no lleva `self` (ya sabía
  `fn.usaThis`), y `J.aplica` lo consulta. Antes el receptor iba siempre, y
  `const p = { g: f }; p.g(3)` con `f = function (n) { return n * 2 }` daba
  `NaN` (el `3` entraba como `self` y `n` quedaba `nil`); `arr[0](4)` devolvía
  la propia función concatenada. Lo respetan las tres rutas de llamada:
  `J.met` directo, el IIFE del receptor temporal (receptor con llamada o
  literal multilínea) y la llamada opcional.
- Los registros son tres y no uno, cada uno con su significado: `MARCA` (función
  → clase) lo usan `super` y la inspección, `SIN_RECEPTOR` dice a quién se le
  pasa el receptor, y `ARIDAD` es `Function.length`. Los tres son tablas débiles.
  `SIN_RECEPTOR` cuelga de `J` (`J._sinReceptor`) como todo lo demás: el chunk
  está en el tope de 200 locales activos.
- `{ h: function (a, b) { return a + b + this.z } }` **se admite**: la propiedad
  de un literal de objeto es un método en JavaScript aunque se escriba con
  `function`, así que se emite con `self` delante igual que el atajo
  `{ h(a, b) { … } }` (antes se rechazaba con «`this` en una función normal»). El
  caso sigue siendo rechazo para una función normal **fuera** de un objeto: ahí
  Lua no tiene receptor implícito y adivinarlo sería inventar.
- Cuatro huecos del traductor que tapó la prueba diferencial, y que hay que
  respetar al tocar `src/jsToLua.ts`:
  - un literal de función que pasa por `paren` **pierde los paréntesis**, y
    `function() … end()` no es Lua (hace falta `(function() … end)()`);
  - los parámetros con desestructuración o con valor por defecto, y el `...` con
    nombre, se apuntan en `temporalesParams`/`temporalesResto` y se enlazan al
    principio del cuerpo. La lista se **limpia antes de `paramsDe`**: si se
    restaura la del padre, la función siguiente emite un `J.args(...)` en una
    función sin `...` (`cannot use '...' outside a vararg function`);
  - `desarma` enlaza los patrones anidados contra `de`, **no** contra `base`:
    `base` es la fuente del patrón más externo (capturada por el cierre) y en
    `[[a, b] = [8, 9]] = []` enlazaba `a` contra el arreglo vacío;
  - los temporales de `nueva()` se comprueban contra los identifiers del fuente
    (`registrarNombres`): si un `p1` propio coincide con una variable, sale Lua
    válido que declara otra cosa y el fallo aparece como salida distinta;
  - **el acceso con corchetes va por `J.at`** (que es `J.prop`), no por `o[k]`
    crudo: en JavaScript `o[5]` y `o["5"]` son la misma propiedad y en Lua son
    dos claves distintas. `porInicio[i] = []` (número) leído después con la
    cadena que devuelve `Object.keys` daba `nil`. Se conserva el índice crudo
    sólo con receptor arreglo sabido y clave entera literal.
- Tras tocar `lua/jsrt.lua`: `node scripts/embed-lua.mjs` (entra en
  `src/luaSources.ts` como los demás) y `node scripts/check-lua.mjs`, que sigue
  verde — el prelude no forma parte del paquete del navegador.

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
- `ritmo.lua` — el juego de las notas que caen, sobre las mismas tres piezas de
  `partitura.lua`: cada nota baja por la calle de su cuerda y hay que pulsar su
  tecla `1`–`7` al cruzar la línea. Ventana de ±240 ms, racha y mejor tanto en
  `store` (`qin.ritmo.mejor`). El acierto y el fallo suenan igual: está para
  aprenderse la melodía, no para aprobar. Se para al ocultar la pestaña.
  - **Una escritura de estilo por cuadro, no una por nota**: `lua/ritmo.lua`
    escribe el instante de golpe de cada nota en `--t` (en el build) y el
    programa escribe un solo número en `.rcaja`, `--reloj`; la posición la
    calcula CSS con una resta. En el HTML no hay ni una coordenada.
  - Los cuatro números del marcador se enlazan una vez: buscarlos con `dom.query`
    cada cuadro costaba cuatro consultas por cuadro (medido en el tope de pasos).
  - `pendiente` avanza por la lista ordenada por tiempo para contar los fallos:
    una vez por nota, no repasando la pista en cada cuadro.
  - Sin el paquete, el tablero es una fila de fichas enlaces (`audio/qin-S-4.wav`)
    que suenan al pulsarlas, y la pista elegida se ve con `:has()`. Se lee como
    partitura, no como juego roto.
  - **El CSS del tablero lo aporta `ritmo.css()`, y hay que pasarlo**: el fallo que
    tuvo el juego en producción fue que `guqin.render()` no lo ponía en `css`. Sin
    esas reglas `.rcaja` no era `position: relative`, las notas se posicionaban
    contra la página y se iban a `y=-7299`; además salían sin color y el tablero
    quieto medía 52 px. Si se toca `page.doc`/`guqin.render`, comprobar que
    `ritmo.css()` sigue entrando.
  - **Una sola fuente para la pista en juego**: la clase `.enjuego`, que pone el
    build y mueve `client/ritmo.lua`. Las pistas se llaman por el id de la pieza
    (`rpista-escalera`), no por índice: el CSS pedía `.rpista-1` (no existía) y
    `:first-of-type` tampoco casaba porque antes hay otros `div`.
  - **La línea se posiciona por arriba**, en `--altura + 14px` (la mitad de alto
    de la ficha): con `bottom` quedaba 15 px baja y el golpe se veía tarde.
    Medido en el navegador: el centro de la nota cae exactamente en la línea.
  - **El juego también se juega con el dedo**: no hay teclas `1`–`7` en un móvil.
    Se escucha `pointerdown` en el `body`, se mide contra el rectángulo de
    `.rcaja` y la calle pulsada es la cuerda; sólo con la partida viva, así que
    parada la página sigue siendo la partitura y sus enlaces navegan como siempre.
    Cubierto en `test-dom` (sin navegador) y en `check-client` con toques reales a
    390 px, comprobando que los 49 marcos no navegan.
  - **Contraste de las fichas**: el número es texto y va sobre el color de la
    cuerda. Blanco sobre `--p4` daba 3,36:1 y sobre `--p3` 4,00:1; el fondo baja
    un 16 % (`color-mix` con negro) y el mínimo queda en 4,55:1. En tema oscuro
    los `--pN` son pastel, así que ahí la tinta va oscura (7,5:1 o más).
  - **Una nota resuelta no se cuenta dos veces**: `fallar` sale si `n.hecha`.
    Sin eso, acertar la primera y dejar pasar el resto daba 9 fallos en una pieza
    de 9 notas.
  - **El tablero se anima con `timer.frame`, no con `timer.every(60)`**: lo
    segundo daba 16 fotogramas por segundo y las notas caían a saltos de 12 px;
    medido en Chromium, con fotograma van a 62 fps, 16,7 ms por fotograma y un
    salto máximo de 4 px. El reloj de la partida es el tiempo REAL que pasa
    `timer.frame`, no una suma de 60: si la pestaña se atasca, al volver está
    donde debe (medido: 1 000 ms de reloj por 1 000 ms de pared). El puente
    estrena `timer.frame(fn)`, con id negativo para no chocar con los de
    `setTimeout`, y `timer.clear` cancela también el `requestAnimationFrame` en
    vuelo.
  - **`sound.play(url, volumen)`**: el volumen por nota va en la misma llamada.
    `sound.volume` es global y actúa sobre el reproductor que ya suena, así que
    llamarlo después de `play` suavizaba la nota siguiente en vez de ésta (era
    lo que decía el comentario de la racha y no hacía).
  - **Las teclas `1`–`7` son del juego mientras hay partida**: `client/teclas.lua`
    las guarda con `dom.query(".rcaja.juego") ~= nil`. Sin eso sonaban dos veces
    (un `play` por programa) y la tecla movía la cuerda y el punto del guqin.
  - **La nota que se pasa también suena**: `fallar` reproduce su WAV, que es lo
    que promete el texto de la página. Estuvo mudo y sólo sonaba al pulsar.
  - Tolerancia del golpe: ±240 ms efectivos, medido golpeando con desfases de
    −400 a 300 ms. La ventana es holgada a propósito (aprender la melodía), pero
    un golpe en vacío cuenta como fallo.
  - **Dos modos, y no son el mismo juego.** `lua/ritmo.lua` declara `ritmo.modos`
    (Práctica, vidas 0; Concierto, vidas 3) y lo escribe como un radio con
    `data-vidas`; `client/ritmo.lua` no repite la tabla, lee `data-vidas` del
    radio marcado. El CSS de qué marcador se ve se **genera** de esa tabla con el
    `id` del modo (`#modo-concierto`), porque escribirlo a mano ya falló dos
    veces: `#modo-2` no existía, y `.rm { display:none }` perdía contra
    `.rlectura span` y se veían los dos marcadores a la vez. Si se añade un modo,
    basta con añadirlo a la tabla; el marcador necesita sus `span.rm.rm-<id>`.
  - **Concierto se puede perder**: tres vidas, y la cuesta tanto dejar pasar una
    nota como pulsar en vacío (`quitarVida` lo hace en un solo sitio). El combo
    va ×1, ×2 desde la 2.ª, ×3 desde la 4.ª y ×4 desde la 8.ª; el multiplicador
    se aplica a la nota que se suma (`multiplicador(racha + 1)`), y el marcador
    enseña el de la **próxima**. El centro (±90 ms) dobla la nota.
  - **El récord es por pieza** (`qin.ritmo.record.<id>`, con `data-pieza` en la
    pista): comparar una pieza de 9 notas con una de 16 con el mismo número no
    significa nada. El de práctica (`qin.ritmo.mejor`) sigue siendo global.
  - **`pendiente` vuelve a 1 en `leerNotas`.** Sin eso, rejugar la misma pieza
    dejaba el dedo al final de la lista y la segunda partida no contaba ni un
    fallo (se cerraba con «0 de 9» y las tres vidas intactas). Se vio en el
    navegador, no en las suites.
  - **Un radio con el foco no se come las teclas 1–7**: el `keydown` sólo se
    aparta de `textarea` y de los `input` que escriben (`type` texto). Antes
    miraba la etiqueta `input` a secas, y después de elegir el modo con el ratón
    las teclas dejaban de sonar.
  - **Parar a mano no es «pieza entera»**: `completa` la pone sólo el final de la
    pieza; si se para antes, el aviso dice «Paraste a mitad».
- La llave es `lua/client.lua`: `enabled()`, `head()` (la única `<script>` del
  documento), `css()` (lo que no tiene sentido en la versión estática) y
  `summary()` (el pie de página dice de dónde sale el JS).

## Problemas conocidos de la página (documentados, no volver a proponer)

Están aquí para que consten. **No se arreglan y no se vuelven a mencionar** al
usuario: quien los lea los trata como aceptados, salvo que él pida lo contrario.

- **Nunca se ha probado en un móvil de verdad.** Todo el trabajo táctil es
  emulación (`Emulation.setDeviceMetricsOverride` + `Input.dispatchTouchEvent`):
  cubre el gesto, no Safari iOS con su autoplay, ni el `touch-action` de Chrome
  Android bajo el dedo, ni la inercia al desplazar la partitura horizontal. El
  juego ya se toca en la emulación (`check-client`, a 390 px), con la misma
  limitación.

## Cerrado: presupuesto de audio, `og:image` y `store` en navegador real

Estos cuatro ya **no** son problemas conocidos, son comportamiento del build:

- **`check-lua.mjs` topa el reparto.** Tras el audio válido, exige
  `public/audio ≤ 90 WAV` y `≤ 12 MiB` (hoy: 67, 8,7 MiB) y lo imprime. Antes sólo
  topaba el bundle, así que se podían multiplicar WAV sin que nada se quejara.
- **`publish-pages.mjs` exige el audio y la imagen.** Comprueba que
  `site/audio` tenga **los mismos** WAV que `public/audio` (no un número: la
  diferencia, que es lo que significa «el build no los copió todos») y que exista
  `site/og.png`. Una lista vacía ya no publica una página que se ve perfecta y
  suena a silencio.
- **Hay `og:image`.** `public/og.png` (1200×630, 38,8 KiB, PNG) la produce
  `scripts/build-og.mjs`, que **no captura a ciegas**: mide la sección
  `#contornos` y su `svg` en el navegador, exige que el gráfico quepa en el recorte
  con 24 px de aire arriba y abajo, que el fondo de la captura coincida con el
  medido (la página sigue `prefers-color-scheme`, se fuerza claro con
  `Emulation.setEmulatedMedia`), y verifica el archivo escrito leyendo el IHDR, no
  lo que devolvió el navegador. Si un cambio de estilo rompe el encuadre, el script
  se niega. Necesita Chromium por CDP y el sitio servido:
  `CDP_PORT=9231 node scripts/build-og.mjs http://127.0.0.1:8123/`.
  El `<head>` de `lua/page.lua` lleva el bloque `og:` + `twitter:card`, y
  `check-lua.mjs` lo comprueba en **las dos** páginas: URL absoluta (el prefijo lo
  decide el alojamiento, quien comparte no lo sabe), `og:image:width/height` y
  `alt`, `twitter:card = summary_large_image`, y que el archivo exista con sus
  1200×630. `build-site.mjs` copia `og.png` a `site/`.
- **`store` está probado en Chromium, con recarga.** `check-client.mjs` tiene dos
  pruebas nuevas (`store en navegador real`, 116 pasos / tope 500; `store con
  localStorage bloqueado`, 50 / 400). Cubren lo que el DOM de juguete no puede ver:
  clave y valor con UTF-8 (`✓ 漢 🎼`) vuelven **idénticos** por el lado de Lua y el
  navegador los guarda como texto UTF-8 real (leer la clave con los bytes crudos da
  `null`, que es lo que prueba la conversión del puente); clave ausente → `nil` sin
  lanzar; el punto elegido sobrevive a `Page.reload` y a una sesión nueva;
  `remove`/`clear` se notan **después** de recargar; y con el getter de
  `localStorage` lanzando `SecurityError` (vía
  `Page.addScriptToEvaluateOnNewDocument`) ninguno de los dos métodos lanza, la
  página arranca (`__lua.ok = true`, cero errores) y la tecla `4` sigue cambiando el
  letrero. El `store` de verdad, no el de juguete, queda cubierto.
- **Lección del contador:** `H.steps` es el contador de **un host**, y una recarga
  trae un host nuevo que empieza de cero. Un presupuesto que cruza una recarga no
  puede ser `después − antes`: daría negativo (dio −850, y el tope lo cazó ✓). Se
  suman los dos tramos y el segundo lleva dentro el arranque.

## Delegar: cada agente, en su propio worktree

Los hijos de `delegate_task` **comparten el árbol de trabajo del padre**: la
herramienta no tiene `workspaceStrategy`, no puede nacer en otro checkout. Con dos
o tres agentes a la vez eso resulta inhabilitante, y pasó aquí: hubo que
prohibirse archivos unos a otros, un agente no podía avanzar porque su propia suite
compara contra un `src/interp.ts` que estaba editando otro, y el de `<close>` murió
de un error de stream del proveedor sin haber podido escribir nada.

Para la próxima, **`deepai_thread_launch` con `workspaceStrategy`**, que sí crea el
hilo con worktree propio (el usuario pidió que esto sea el modo normal):

```jsonc
{"title": "cerrar __close aplazado",
 "workspaceStrategy": {"type": "worktree", "baseRef": "main",
   "branch": "agente/close-aplazado", "startFromOrigin": false},
 "message": "…brief completo…"}
```

- El `message` lleva el brief entero: un hilo lanzado así **no hereda la
  conversación** del padre.
- `startFromOrigin: false` para salir de los commits locales (que es lo normal);
  `true` si se quiere el `origin`.
- Integrar después: `git -C <worktree> status` → commitear en su rama → `git merge
  agente/<rama>` desde `main` (o `cherry-pick`). **No se copian archivos generados
  de un árbol a otro**: `public/lua/`, `site/` y `src/luaSources.ts` se regeneran
  (`build-client` → `embed-lua` → `build-site --js`).
- **No hace falta `pnpm install`**: el proyecto no tiene dependencias (`node_modules`
  puede no existir) y las suites son Node puro ≥ 22.18. Lo único que hace falta
  fuera del árbol es el binario de Lua (`~/.cache/lua/lua-5.4.7/src/lua` o
  `LUA_BIN=/usr/bin/lua5.4`).
- Compartidos siguen estando el Lua de `~/.cache`, el Chromium del 9231 y el
  servidor del 8123: dos agentes sirviendo el mismo puerto se pisan. Cada uno, su
  puerto (`node scripts/serve.mjs 8124`) y decirlo en el brief.
- El worktree quita los choques, no la cola: el orquestador no deja tener más de
  **dos** subagentes/hijos vivos («Two DeepAI subagents or launched threads are
  already active»), y **los hilos lanzados cuentan** para ese tope.
- **Un hilo lanzado no es un hijo delegado: su mensaje final no despierta al
  padre.** Aparece como conversación aparte (`parentThreadId: null`) y hay que
  leerlo con `deepai_thread_read` / `deepai_thread_wait`, o pedirle en el brief que
  al termine mande `send_message` al agente del padre con sus números. El `cwd` que
  sale en los mensajes de coordinación es la raíz del proyecto, no su worktree:
  fíarse de `worktreePath` y `branch` de la ficha del hilo.
- Modelo: para usar uno que gasta Theos hace falta que **el usuario lo nombre** en
  su mensaje; si no, se hereda el del padre (y `orchestrator_capabilities` dice
  qué hay).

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
