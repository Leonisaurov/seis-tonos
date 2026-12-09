# Notas del proyecto

Sitio estático de **tres páginas escritas en Lua** (`lua/indice.lua`, `lua/page.lua`,
`lua/pagina-guqin.lua`). El build ejecuta ese Lua con el intérprete de `src/` y escribe
`site/`: HTML, 67 WAV y, opcionalmente, el paquete JavaScript traducido. El modo optativo
`site:native` añade un runtime Lua 5.4.9/WASM separado y su Worker; no modifica el paquete
de las páginas. La demo CPU-only es una página estática adicional solo en el modo nativo; no
convierte las tres páginas Lua en una app con servidor.

- `page.lua` presta el armazón (`page.head`, `page.styles`, `page.nav`, `page.doc`) a las
  otras dos; el build carga esos módulos con `dofile`, no con el `require` de ejecución.
- Las páginas son **planas, sin subcarpetas**: todas las rutas de audio son relativas
  (`audio/x.wav`) porque GitHub Pages sirve bajo `/seis-tonos/`. No las muevas.
- `client/*.lua` son los programas de la página. Se traducen a JavaScript con
  `src/emit.ts`; ese JS generado es lo único que corre en el navegador. La versión sin
  JavaScript es idéntica salvo los siete sitios de `SOLO_CON_JS`.

## Generados: no editar a mano

| Archivo | Lo produce | ¿Se commitea? |
| --- | --- | --- |
| `site/` | `scripts/build-site.mjs` | no (ignorado) |
| `public/lua/page.js` + `lua/runtime.lua` | `scripts/build-client.mjs` | no |
| `public/native-lua/*` | `scripts/build-native-lua.mjs` | no (opcional) |
| `dist/native-lua-package/` + tarball | `scripts/build-native-package.mjs` | no (ignorado) |

Los builds de las páginas leen `lua/` y `client/` del disco; el backend nativo es un
generado separado. **Nunca copies los generados entre árboles**: se reconstruyen con
`npm run site:js` o, para el backend nativo, `npm run site:native`.

## Arranque y comandos

Node ≥ 22.18 (los scripts importan `.ts` directamente); no hay dependencias de runtime. En CI
se hace `pnpm install --frozen-lockfile` sólo para fijar la versión de pnpm.

```bash
npm run dev        # build-client → build-site --js → serve en :8123
npm run serve      # sirve site/ (no regenera)
npm run build      # audio si falta, paquete, check-lua y site/ listo
npm run typecheck  # tsc -p tsconfig.json (0 errores; sólo tipos)
npm run site:js    # build-client → build-site --js
npm run site       # variante estática sin <script>
npm run native:build  # Lua 5.4.9/WASM + módulo C fixture; Docker/Emscripten fijado
npm run native:package  # tarball ESM Node/browser/CLI bajo dist/ (Docker al construir)
npm run test:native-lua  # debug build; VM, Worker, CLI de proyectos y límites
npm run test:native-package  # instala tarball offline y comprueba exports/CLI
npm run test:native-page # Chromium/CDP, 15 verificaciones; después de site:native
npm run test:native-package-page # Chromium/CDP sobre el tarball extraído
npm run site:native  # release nativo + página JS + assets WASM (opcional)
npm run publish:native # publica el sitio WASM; ejecutar tras versionar el código
# `release-native-lua.yml` adjunta el tarball+SHA al publicar una Release estable `v<version>`
npm run lua:wasm -- --eval 'print(6 * 7)'  # Lua 5.4.9 en Node Worker Thread
npm run test:vfs   # fuentes sync/async, HTTP bajo demanda, consola y userdata
npm run test:lua-runner  # ejecutor Node, perfil --node y VFS por rutas (21/21)
npm run test:fuzz-lua    # fuzz Lua 5.4 → walk-AST/emisor (100 casos, semilla fija)
npm run fuzz:j2l:smoke   # fuzz JS → Lua (40 casos, sin minimizar; 1 ULP conocido)
npm run check      # suites sin navegador (NO incluye check-client)
npm run test:page  # Chromium/CDP; sitio servido en :8123 y CDP_PORT=9231
npm run test:async-page  # Chromium/CDP; API local separada para CORS y cancelación
npm run check:rapida  # sólo check-lua
npm run audio      # regenera los 67 WAV (~5 min)
npm run audio -- --si-faltan  # sólo si falta alguno (lo que hace `build`)
npm run publish    # genera y empuja gh-pages (worktree .gh-pages/)
npm run publish:static
```

- **Orden que importa**: tras editar `lua/*.lua`, `client/*.lua` o `src/*.ts`, corre
  `npm run site:js`. `build-client` tiene que ir antes de `build-site` porque este último
  lee `lua/runtime.lua` para decidir si la página lleva el paquete.
- `dev` y `check` empiezan generando `public/lua/page.js`: un clon recién hecho
  funciona sin pasos previos.
- Las suites diferenciales necesitan Lua 5.4:
  `LUA_BIN=/usr/bin/lua5.4` o `~/.cache/lua/lua-5.4.7/src/lua`.
- `node scripts/serve.mjs [puerto]`; por defecto 8123.

## Suites: qué prueban y qué resultados son legítimos

Ninguna prueba «rota» se acepta: hay tres clases de resultado que **no** son fallo, y cada
una está declarada en el caso, no contada a ojo.

| Comando | Qué hace | Estado esperado |
| --- | --- | --- |
| `npm run test:lua` | intérprete (walk-AST) contra Lua 5.4 oficial | 287 casos: 285 ✓, **2 skip** con motivo explícito |
| `npm run test:js` | los mismos casos traducidos a JS | **280/280**, y **7 rechazos declarados** con `refuse` |
| `npm run test:lua-runner` | ejecutor Node: archivos, args, carga dinámica, perfil `--node` y VFS | **21/21** |
| `npm run test:native-lua` | Lua 5.4.9/WASM: proyectos Lua/C, Worker Thread, CLI anclado, límites, timeout y permisos | 13 VM + 16 Worker + suites de CLI y límites |
| `npm run test:native-page` | Chromium real: proyectos, demo pública, Worker, `require` C, timeout, CSP y traversal | **15 verificaciones**; requiere `site:native` y CDP |
| `npm run test:native-package` | crea e instala el tarball sin red; exports Node/browser, CLI y avisos legales | verde |
| `npm run test:native-package-page` | tarball extraído, demo Chromium bajo CSP y URL `/seis-tonos/` | verde; requiere tarball y CDP |
| `npm run test:fuzz-lua` | corpus Lua 5.4 contra walk-AST y emisor | **100/100**, 12–13 por 8 familias; seed `0x5E1570A5` |
| `npm run test:vfs` | fuentes sync/async, HTTP bajo demanda, consola y userdata en ambos motores | verde |
| `npm run test:jsrt` | prelude `lua/jsrt.lua` (`J`) en Node vs Lua | 153 casos: **150 ✓ + 3 límites documentados** |
| `npm run test:j2l` | JS → Lua contra **Node** y el **binario** de Lua | **40/40** (14 rechazos, 1 caso con tolerancia de 1 ULP declarada) |
| `npm run fuzz:j2l:smoke` | fuzz JS → Lua acotado y determinista | **40 programas**, 0 divergencias nuevas; 1 ULP de `Math.pow` documentado |
| `npm run test:dom` | DOM de juguete, Futures, eventos, timers y cierres awaitables/cancelables | **29/29** |
| `npm run check:rapida` | HTML en los dos modos, presupuestos, CI | verde |
| `npm run test:page` | Chromium real por CDP + sitio servido; incluye `load`, `goto`, `<close>` y cancelación tardía | **13 pruebas** |
| `npm run test:async-page` | Chromium/CDP + API local en otro origen: `fetch`, CORS, eventos y abort | **16 pruebas** |
| `npm run check-audio` | clics, bucles, nivel, pitch y envolvente de los seis tonos | **67 WAV**, verde |
| `node scripts/audit.mjs` | 3 páginas × 4 anchos (1280/820/390/320) × 2 temas | 0 desbordes/contrastes |
| `npm run fuzz:j2l:smoke` | fuzz JS → Lua acotado y determinista | **40 programas**, 0 divergencias nuevas; 1 ULP de `Math.pow` documentado |
| `npm run fuzz:j2l` | fuzzador diferencial JS → Lua con minimización | manual; informe en `test-results/` |

- Filtros de un solo caso: `--only=texto` en `test-lua` y `test-js`; argumento posicional en
  `test-j2l`; `--solo=texto` en `test-jsrt`; `--verbose` en `test-dom`/`test-js`.
- `check-client.mjs` arranca en `cantones.html` y **navega él** a `guqin.html`; si renombras
  páginas, actualízalo.
- **Presupuesto de pasos**: cada caso de `test-dom` y cada interacción de `check-client`
  tiene un tope sobre `H.steps` (Lua ejecutado), puesto a ~4–5× lo medido. Caza bucles
  cuadráticos que el navegador aguanta. `H.steps` es **por host**: una recarga crea un host
  nuevo que empieza en 0, así que un presupuesto que cruza recarga se mide **sumando los dos
  tramos**, nunca `después − antes`.
- `test-results/` (ignorado) guarda los informes de `check-client`, `qin`, `jsrt`, `fuzz`.

## Invariantes que rompen el build

- Una sola `<script>` en el modo vivo (`lua/page.js?v=hash`, `defer`), cero en el estático;
  sin JS en línea ni manejadores `on*=`.
- Los dos modos deben ser **la misma página** (comparada con espacios colapsados) salvo los
  siete sitios de `SOLO_CON_JS` en `scripts/check-lua.mjs` (etiqueta script, CSS de
  `client.css()`, botón Sonar, botón Empezar, aviso de teclas, pie y el `disabled` de las
  zonas y notas del guqin). **Si añades un sitio más dependiente de JS, actualiza esa lista
  o `check-lua` falla.**
- El paquete es **un archivo** (21 módulos enlazados); topes `212_000` bytes crudos y `55_173`
  gzip con `node:zlib` nivel 9 en build y `check-lua.mjs` (medición actual: 194 382 / 50 233).
  Ambos caminos deben coincidir exactamente. El build verifica las cabeceras completas antes de
  compactar, conserva un manifiesto de IDs ordenados y comprueba huellas de tokens; tras ese paso
  Terser `5.51.4` optimiza sin renombrar propiedades, nombres de funciones/clases ni bindings de
  nivel superior, y `build-client` compara la ejecución Lua dinámica antes/después en `vm`. No
  elevar los topes como sustituto de optimizar.
- **Cero `<iframe>`** y **98 zonas tocables** (49 × 2 maquetas) en cantonés y guqin. Cada
  zona es un `<button type="button">` con su WAV en `data-nota`; el sonido sale de
  `sound.play` (`client/barrido.lua`, `client/partitura.lua`, `client/ritmo.lua`). Sin el
  paquete los botones se emiten `disabled`: el instrumento se lee, no suena. Eran 49
  marcos por página (≈9 MiB, ≈220 ms) y luego 7; el sonido sin JavaScript se retiró a
  propósito y `check-lua` falla si vuelve un `<iframe>`.
- `public/audio`: máximo 90 WAV y 12 MiB (hoy 67 y 8,7 MiB); todos referenciados por el HTML.
- `site/` lleva `robots.txt`, `favicon.svg`, `sitemap.xml` y `fonts/`; cada página enlaza
  icono y `canonical`, y la barra de Android sigue el tema con el segundo `theme-color`.
- Las dos tipografías (WOFF2 en `public/fonts`, copiadas al build) se sirven desde el
  propio sitio. **Nada de `fonts.googleapis.com`/`gstatic`**: `check-lua` falla si vuelven.
- `og:image` en las **tres** páginas: URL absoluta, 1200×630, `twitter:card`; el PNG de
  `public/` se comprueba leyendo su IHDR, no lo que devolvió el navegador.
- En `.github/workflows`, un `name:` de paso con `: ` sin comillas rompe el job **en 0 s y sin
  log**. `check-lua` revisa el nombre de todos los pasos; no lo quites.

## Guqin y partitura

- 7 cuerdas × 7 puntos = **49 WAV** `qin-S-P.wav`, cada uno en el `data-nota` de su zona.
- **Un botón no puede vivir dentro de un SVG**: las zonas tocables son HTML con
  `position:absolute` sobre el dibujo. Llevan `appearance:none`, sin borde ni fondo, o el
  navegador les pinta su caja encima del instrumento.
- Tocar barriendo (presionar en una cuerda y soltar en otra) **no existe en HTML/CSS**: el
  clic sale en el ancestro común. Lo implementa `client/barrido.lua`; el teclado
  (`Enter`/`Espacio` sobre el botón) suena por el mismo `sound.play`.
- CDP para arrastres: `Input.dispatchMouseEvent` con `buttons: 1` en **cada** movimiento;
  calcular coordenadas **después** de `scrollIntoView` y ~900 ms (scroll suave). Para probar
  `:focus` hace falta `Page.bringToFront`.
- Zonas táctiles con mínimo 24 px (32 px en móvil); dos maquetas, `wide` y `narrow` (≤720 px).
- Sin capturas (no puedo ver imágenes): `sketch-qin.mjs` (silueta ASCII), `profile-qin.mjs`
  (anchos por tramos), `measure-qin.mjs` (proporción, cajas), `check-qin.mjs` (98 botones,
  cero marcos, y `disabled` sin paquete). `check-qin` vale para las dos variantes y, sin
  URL, sirve `site/` y detecta cuál le tocó. Que una pulsación suene lo prueba
  `check-client` (barrido con ratón, partitura y juego) sobre la página viva.
- Partitura: el «sígueme» es CSS puro (`:focus`, `.sn:focus + .sn`, `.sn:focus ~ .sn`). La
  tira horizontal necesita `.piece-block { min-width: 0 }` o el grid la estira y no hay scroll.
- Colores del gráfico: `--p1` … `--p5` (grave a agudo). **No existe `--p6`.**

## El juego del guqin (`lua/ritmo.lua` + `client/ritmo.lua`)

- Dos modos sobre el mismo tablero, declarados **una vez** en `ritmo.modos` (Práctica, 0
  vidas; Concierto, 3). El radio lleva `data-vidas` y el programa lee ese atributo; no
  dupliques la tabla en Lua del cliente. El CSS de qué marcador se ve se **genera** de la
  tabla con el `id` del modo (`#modo-concierto`).
- Reglas que ya fallaron y no hay que repetir: `.rlectura span` gana en especificidad a
  `.rm` (se veían los dos marcadores), y escribir `#modo-2` a mano no casaba con
  `#modo-practica`. Genera el CSS desde la tabla.
- **Una escritura de estilo por cuadro, no una por nota**: el build escribe el instante en
  `--t` de cada nota y el programa escribe un solo `--reloj` en `.rcaja`; la posición la
  calcula CSS. En el HTML no hay coordenadas.
- `timer.frame`, **no** `timer.every(60)` (16 fps y saltos de 12 px). El reloj de la partida
  es el tiempo real de `timer.frame`, no una suma de 60 ms. `timer.clear` también cancela el
  `requestAnimationFrame` en vuelo.
- **El CSS del tablero lo aporta `ritmo.css()` y hay que pasarlo** en
  `guqin.render({ css = ritmo.css() })`. Sin él, `.rcaja` no es `position:relative` y las
  notas se van a `y = -7299`; esto ya pasó en producción.
- Pista viva = clase `.enjuego` (una sola fuente); ids `rpista-<pieza>` y `data-pieza`. No
  uses índices ni `:first-of-type`.
- Puntuación: ventana ±240 ms; centro ±90 ms dobla la nota; combo ×1/×2/×3/×4 desde la 1.ª,
  2.ª, 4.ª y 8.ª nota seguida (el marcador enseña el de la **próxima**). En Concierto cuesta
  una vida **tanto fallar como pulsar en vacío**: `quitarVida` centraliza la pérdida.
- Récord **por pieza** en `qin.ritmo.record.<pieza>`; el de práctica es global
  (`qin.ritmo.mejor`). Una pieza de 9 notas y otra de 16 no se comparan.
- `pendiente` (el dedo que recorre la lista) vuelve a **1** en `leerNotas`; si no, rejugar la
  misma pieza no cuenta ni un fallo. `completa` sólo la pone el final de la pieza: parar a
  mano no es «pieza entera».
- El `keydown` sólo se aparta de `textarea` y de los `input` **que escriben**. Tras elegir
  modo con el ratón el foco queda en el radio y, si te apartas de todo `input`, las teclas
  1–7 dejan de sonar.
- `client/teclas.lua` sólo toca las cuerdas si **no** hay partida (`.rcaja.juego`); sin esa
  guarda cada tecla suena dos veces.
- En móvil se juega con `pointerdown` en el `body` contra el rectángulo de `.rcaja`, sólo con
  partida viva; parada, los enlaces navegan como siempre.
- `sound.play(url, volumen)`: el volumen va en la misma llamada. `sound.volume` actúa sobre
  lo que ya suena, así que llamarlo después suaviza la nota siguiente.
- Contraste: el número de ficha va sobre `--pN`; el fondo baja con `color-mix` (mínimo
  4,55:1). En oscuro los `--pN` son pastel y la tinta va oscura.

## Traductor Lua → JavaScript (`src/emit.ts`)

- Partes: `luaHost.ts` (mundo de valores y stdlib), `interp.ts` (walk-AST, servidor y chunks
  dinámicos web), `emit.ts` (AST → JS, build) y `emitYield.ts` (análisis de cesiones, servidor).
  El navegador incluye `parser.ts` e `interp.ts` para carga dinámica; `emit.ts`, `emitYield.ts`,
  `interpServer.ts` y workers están en `FORBIDDEN`.
- El build traduce `client/*.lua` con `dynamicCompile`: `load`, `loadfile`, `dofile` y `require`
  pueden compilar texto en el host del navegador. `require` busca módulos Lua en `files`, `vfs`
  y `loader`, además de `package.preload`; sigue `package.path` (`./?.lua;./?/init.lua`) y
  `package.searchpath`. Este intérprete TS no carga módulos C, módulos Node/`node_modules` ni addons nativos.
  No hay acceso a disco ni `fetch` síncrono.
  `load` rechaza bytecode; la carga dinámica comparte el host y no es una sandbox para código
  no confiable. El backend alternativo `native/lua-worker.mjs` compila Lua 5.4.9 con Emscripten
  a dos perfiles separados (`lua-web`: `ENVIRONMENT=web,worker`; `lua-node`: `ENVIRONMENT=node`)
  y acepta módulos Lua C compilados como WASM `SIDE_MODULE` en `/modules/?.so`; no admite ELF
  ni addons `.node`. El sitio copia solo `lua-web`; `publish:native` es optativo. Deben ser
  módulos de confianza: el Worker no es sandbox.
- `goto`: etiqueta al final → bloque etiquetado; salto hacia atrás → región en bucle
  etiquetado; varios destinos o direcciones mezcladas → máquina de estados con celdas
  para preservar locales reentrados y closures. Los `<close>` se ejecutan al dejar su
  ámbito, también si ceden. Se rechazan los saltos que entrarían en el ámbito de un local,
  como Lua; las etiquetas sin uso no hacen nada.
- `emitYield` rastrea `coroutine.yield` directo, vía `_G` y sus alias, y separadamente
  `task.await` directo y sus aliases; propaga cada capacidad
  por llamadas, `pcall`/`xpcall`, accesos y asignaciones indexadas, operadores, `__call`
  y el cierre implícito de locales `<close>`. El emisor marca taskables aparte de `cesora`;
  `coroutine.yield` no se convierte en `task.await`. `__tostring` que podría ceder se rechaza con nombre y línea:
  Lua lo invoca desde una frontera C no cedente; `pairs` propaga `yield` desde `__pairs`.
- `<close>` aplazado (medido contra el binario): un error que **huye del cuerpo** de una
  corrutina no corre ningún `__close`; quedan en `thread.closing` y los corre
  `coroutine.close` (aridad 2 la primera vez, 1 la segunda). Con `pcall` vivo en el hilo
  (`pcalls > 0`) se cierran al instante. `coroutine.wrap` sí drena en el acto.
- Un `__close` que **cede** mientras un `pcall` desenrolla su bloque debe suspender la
  corrutina; el caso diferencial vive en `scripts/lua-cases.mjs`.
- Límites: `maxSteps = 400M`, `maxMillis = 25s` por tarea/segmento (`beginRun`; callbacks
  de DOM y timer usan 4s al empezar y al reanudar), `maxDepth = 300` en el walk-AST.
  `H.steps` sigue siendo acumulado y nunca se reinicia al suspender una tarea.
- `math.random` usa el generador de Lua 5.4 y `randomseed` reproduce la secuencia para semillas
  explícitas. `LuaHost({ files, vfs, loader, asyncLoader, remote, web })` combina capas síncronas
  (`files` → `vfs` → `loader`) y asíncronas (`asyncLoader` → HTTP(S) `remote`); los resultados
  asíncronos se guardan en memoria. `io.open` sigue siendo síncrono; `io.openAsync` hace la lectura
  bajo demanda y entrega un file userdata por callback o Future si no hay callback; `"a"` carga
  el contenido existente antes de añadir. Las fuentes personalizadas entregan cadenas de bytes Lua;
  HTTP y la precarga convierten UTF-8. Los callbacks obtienen presupuesto nuevo; un error suyo se
  informa en `warnings`/`stderr` sin una segunda llamada. `task.spawn` devuelve un handle userdata;
  `task.await` sólo suspende tareas gestionadas, inyecta rechazos para `pcall` y renueva el presupuesto
  al reanudar. Cancelar un cuerpo que entra en un `<close>` awaitable deja la tarea `waiting` hasta
  terminar limpieza; el rechazo queda en `task.result`. `task.status`, `task.result` y `task.cancel`
  exponen estado, retorno/error y cancelación.
  `web.fetch` produce una respuesta userdata con `:text()`/`:bytes()`; HTTP no exitoso sigue siendo
  respuesta, CORS/red rechazan, credenciales se omiten, redirects se rechazan por defecto y cancelar
  aborta el request si el host ofrece `AbortController`. `web = false` deshabilita la capacidad;
  `web = { fetcher, allow, allowRedirects }` permite inyectar política, sin saltarse CORS.
  Callbacks `dom.on`, `dom.ready` y timers se despachan como tareas sólo si `emitYield` detectó
  `task.await`; callbacks síncronos conservan su ruta. `fetchLuaFiles(baseUrl, paths, fetcher)` sigue
  disponible para precargar. En chunks interpretados dinámicamente por el navegador, el AST busca
  `task.await` y las closures propagan el marcador a aliases/helpers taskables que capturan; es
  conservador y una referencia AST o un helper capturado puede promover sin que se invoque la espera.
  No se propaga por globals, tablas ni código desconocido. `check-client.mjs` ejecuta `load` con
  closures, `goto` reentrante y cierres `<close>` (también uno que cede), además de `task.await`.
  Las páginas DOM/audio siguen en el hilo principal; no trasladarlas al Worker porque sus APIs
  dependen del documento. Existe un backend nativo optativo para Lua CPU-only mediante
  `runNativeLua()`; cada ejecución crea un Worker dedicado, limita fuente a 64 KiB, memoria WASM
  a 256 MiB, `print`/`io.write` a 64 KiB, 256 archivos de proyecto (4 MiB cada uno, 16 MiB
  combinados con módulos C) y 16 módulos C (4 MiB cada uno, 128 caracteres por nombre), con timeout
  5 s por defecto / 30 s máximo —incluida la inicialización— y terminación del Worker. Pasar
  `files`, también vacío, habilita `/project` y restringe `package.path`; omitirlo conserva el
  comportamiento existente. Es aislamiento de ejecución, no sandbox.
  `scripts/lua-wasm.mjs --project-root=DIR` descubre Lua recursivo, omite `.git`/`node_modules` y
  permite assets explícitos con `--project-file=RUTA`; abre el root por descriptor, rechaza symlinks
  y archivos especiales, y limita la búsqueda a 8.192 entradas, 1.024 directorios y 32 niveles.
  `npm run native:package` produce un tarball local autocontenido bajo `dist/`; es ESM, Node ≥22.18,
  permanece `private` y no se publica a npm automáticamente. La demo estática solo entra en `site:native`.
  Medir cuadros largos (>50 ms) para localizar scripts; entre 50–250 ms, dividir/yield antes de
  mover trabajo.
  `scripts/lua.mjs` acepta `--env=CLAVE`
  repetible antes del programa: solo esas variables llegan a `LuaHost.env` (`os.getenv`), vacío y
  sin prototipo por defecto. El global `process` solo existe con `--node`; expone argv/env/cwd y
  `node:path` + un subconjunto sync de `node:fs` confinado a la VFS. No es paridad Node: no hay
  `child_process`, `process.binding` ni addons `.node`; el permiso se comparte con todo el código Lua. La VFS
  del runner restringe rutas con descriptores y `O_NOFOLLOW`, no sigue symlinks y fija la raíz antes
  de cualquier `await`; los hardlinks sí comparten inode y no son un límite de aislamiento. El CWD
  debe ser confiable; no es una sandbox. Requiere Linux/POSIX con `/proc/self/fd` o `/dev/fd`, y no
  se habilita en Windows.
  `os.execute` sigue siendo un stub que no lanza procesos; en WASM `os.getenv` devuelve `nil` y
  `os.exit` está deshabilitado. Los módulos C solo están implementados en el backend Lua/WASM;
  `collectgarbage` del intérprete TS solo conserva estado/modo lógico.
- `debug` implementa metadatos de función y frame, locales activos, upvalues compartidos/unibles,
  metatablas, traceback y hooks por hilo. Los frames compilados se instrumentan sólo si el chunk
  usa `debug`; el build fijo los desactiva. `LuaUserdata` tiene metatabla, identidad y uservalues;
  el puente DOM envuelve nodos reales como userdata opacos. `debug.debug` usa `LuaConsole`:
  `createNodeConsole()` conecta stdin/stdout/stderr en Node; en navegador `boot()` conecta salida
  a DevTools y el input/evaluador se puede configurar. El hook `count` cuenta pasos del host,
  no bytecode; `setcstacklimit` configura el límite de profundidad del host.

## Traductor JavaScript → Lua (`src/jsToLua.ts`, prelude `lua/jsrt.lua`)

- `J` es la semántica de JavaScript en Lua 5.4 puro. Modelo: arreglos = tablas **desde 0**
  con campo `n`; `null` y `undefined` se juntan en `nil` (`J.NULO` si hace falta distinguir);
  todo lo aritmético pasa por `J.add`/`J.div`/`J.mod`/`J.str`/`J.neg`.
- El lexer reconoce identificadores ECMAScript Unicode por code point, pero `jsToLua` solo emite
  bindings representables en Lua ASCII y rechaza los demás con línea. Las propiedades Unicode se
  conservan como claves de tabla (`o.ñ` se emite como acceso entre corchetes).
- Se niega con línea y salida sugerida: `import`/`export`, `async`/`await`, `function*`,
  `yield`, regex, `this` fuera de método, `arguments`, `get`/`set`, plantillas etiquetadas,
  `with`, `eval`, `debugger`, y `break`/`continue` dentro de un `try`.
- Trampas del emisor que ya costaron un fallo:
  - una sentencia que empieza por `(` se funde con la anterior → el emisor pone `;`;
  - `continue` sale como etiqueta **al final** del cuerpo; `switch` con caída usa
    `if/elseif … goto` y declara los locales antes del dispatch;
  - `for (let i …)` necesita una binding nueva por iteración (copia el contador al cuerpo);
  - el acceso con corchetes va por `J.at` (`o[5]` y `o["5"]` son la misma propiedad en JS,
    dos claves en Lua);
  - la lista de temporales de parámetros se **limpia antes** de emitir la función siguiente;
  - el receptor lo decide la **función**: `J.sinReceptor` marca las que no llevan `self` y
    `J.aplica` sólo pasa receptor a las que lo esperan.
- `test-j2l` ejecuta el Lua generado con el **binario oficial**, no con `interp.ts`, para
  probar también que es Lua estándar.
- `src/interp.ts` no permite `setmetatable` sobre cadenas ni indexarlas, así que en
  `jsrt.lua` las cadenas no se manejan con `s:metodo(...)` sino con `J.met("metodo", s)`.
- El chunk de `jsrt.lua` está en el **tope de 200 locales activos**: el estado nuevo cuelga
  de `J` (`J._algo`) en vez de un `local` nuevo, o el chunk no compila.
- Tras tocar `lua/jsrt.lua`: `npm run check:rapida` (el prelude no va al paquete del navegador).

## Intérprete: detalles que no se ven en los nombres

- `rawset` sobre la parte array debe limpiar el hash (clave duplicada ⇒ `pairs` no termina)
  y arrastrar del hash las claves que continúan la secuencia (si no, `#` se queda corto).
  Con huecos, `#` se define aquí como contiguo (el manual lo deja indefinido).
- Enteros = `bigint`, flotantes = `number`; las cadenas son bytes UTF-8. Un decimal que no
  cabe en int64 se vuelve flotante; un hexadecimal **da la vuelta** (`0xffffffffffffffff`
  = -1). Los bordes de `math.tointeger` se comparan en bigint. `tonumber` devuelve `nil` sin
  protestar, como Lua.

## Minificador (`scripts/minify.mjs`)

- Trabaja sobre el lexer y el binder de TypeScript, no con regex. Renombra sólo parámetros y
  bindings locales, no propiedades, exports ni bindings de módulo; omite chunks con `eval` directo
  o `with`. Exige tokens idénticos tras el renombrado y **misma ejecución** en `vm`.
- Es la pasada segura previa al enlace. El build termina con Terser `5.51.4`, preserva nombres de
  funciones/clases, propiedades y bindings superiores, y compara ejecución en `vm`; `SEIS_TONOS_MINIFY=0`
  omite las pasadas minificadoras y devuelve el paquete legible (para leer, no para publicar).
- El build es reproducible: mismo árbol ⇒ mismo `page.js` y mismo hash.

## Problemas conocidos (no volver a proponerlos)

- Las pruebas táctiles usan emulación (`Emulation.setDeviceMetricsOverride` +
  `Input.dispatchTouchEvent`); esa es la cobertura definida para este proyecto. No
  presentes una prueba en hardware móvil como requisito abierto.

## Entorno y trampas de proceso

- Si desaparece el remote: `git remote add origin
  https://github.com/Leonisaurov/seis-tonos.git` (rama `main`; web en `gh-pages`).
- `public/lua/` y `lua/runtime.lua` son ignorados: sin `build-client`, `check-lua` no tiene
  segundo modo que comprobar y la página sale estática.
- Los WAV pueden perderse del árbol: `npm run audio` los regenera (~5 min). Lánzalo en
  `tmux`, **no** con `&`.
- El binario de Lua: `cd ~/.cache/lua/lua-5.4.7 && make linux` (la variante
  `linux-readline` falla en esta imagen) o `LUA_BIN=/usr/bin/lua5.4`.
- Chromium para las pruebas de navegador y `build-og.mjs`: arrancarlo en `tmux` con
  `--remote-debugging-port=9231` y usar `CDP_PORT=9231`; el sitio, servido en 8123.
- El shell corta a ~90 s: las suites de navegador y audio van en `tmux` con salida a archivo.
- `publish-pages.mjs` exige el audio completo (`site/audio` = `public/audio`) y `site/og.png`;
  si falta uno, se niega en vez de publicar una página muda o sin imagen.
- Al delegar en paralelo, los subagentes comparten el árbol de trabajo: cada uno en su
  worktree y con su propio puerto (`node scripts/serve.mjs 8124`), o se pisan los archivos y
  el servidor.
