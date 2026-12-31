# Seis tonos — cultura china, empezando por el cantonés

Un sitio de tres páginas escrito **entera en Lua**. El intérprete de `src/` ejecuta los
`lua/*.lua` y escribe el HTML; el resultado son archivos estáticos que se pueden servir
en cualquier sitio.

- `index.html` — la portada: qué hay, en qué orden verlo y qué falta.
- `cantones.html` — los seis tonos del cantonés: contornos, audio, familias, práctica.
- `guqin.html` — el <span>古琴</span> tocable y su escuela: los tres timbres, la afinación,
  las dos manos, las partes del instrumento, cómo se lee un 減字谱, tres mil años de
  historia y seis piezas que hay que oír.

Se llama «Seis tonos» porque empezó siendo una sola página de tonos; el nombre se quedó
y el sitio se abrió.

Que esté escrita en Lua no significa que la página no pueda llevar JavaScript: los
programas de la página se escriben también en Lua (`client/*.lua`) y se **traducen a
JavaScript** en el build (`src/emit.ts`). Así el guqin suena al barrerlo con el dedo, la
partitura se reproduce sola y las teclas `1`–`7` tocan las cuerdas (y las notas del
juego caen por su calle). La versión **sin**
JavaScript sigue existiendo y es idéntica byte a byte salvo los siete sitios que preguntan
si el paquete está activo: se apaga con `SEIS_TONOS_STATIC=1` en el build (o
`node scripts/publish-pages.mjs --static`, que es justo lo que comprueba `check-lua.mjs` en
cada una de las tres páginas).

- Gráfico de los seis contornos, con el color ligado a la altura de la voz.
- Guqin de siete cuerdas dibujado con Lua y tocable: 49 puntos, cada uno su WAV, en su propia página.
- Partitura de tres piezas cortas que te sigue mientras las tocas.
- Juego de notas sobre el guqin, en dos modos: Práctica (no se pierde) y Concierto
  (tres vidas, combo y récord por pieza).
- Práctica con respuestas plegables, sin JavaScript: usa `<details>` y `<summary>`.
- Audio de cada tono generado con Lua y servido como WAV estático.
- Modo claro y oscuro según la preferencia del sistema.

## Cómo funciona

```
lua/data.lua       los tonos, las familias, las palabras y las preguntas
lua/chart.lua      el gráfico SVG y las miniaturas de cada ficha
lua/audio.lua      síntesis del WAV de cada tono (22 050 Hz, 16 bits, mono)
lua/qin.lua        el guqin: perfil, cuerdas, 49 puntos y sus enlaces
lua/partitura.lua  las tres piezas y el modo práctica
lua/ritmo.lua      el juego de notas: tablero, modos y marcadores
lua/client.lua     la llave: si la página lleva el paquete traducido o no
lua/page.lua       el armazón (cabecera, estilos, mapa, page.doc) + la página del cantonés
lua/indice.lua     la portada del sitio
lua/pagina-guqin.lua  la página del guqin: timbres, afinación, manos, partes, historia
client/*.lua       los cuatro programas de la página (barrido, partitura, teclas, juego)

src/lexer.ts       analizador léxico de Lua
src/parser.ts      analizador sintáctico
src/luaHost.ts     el mundo de valores: tablas, metatablas, operadores, stdlib
src/interp.ts      intérprete de árbol sobre el host, con dofile y corrutinas
src/emit.ts        traductor de Lua a JavaScript
src/emitYield.ts   análisis de cesión de coroutines y esperas gestionadas
src/domLib.ts      puente de DOM, temporizadores, audio y localStorage
src/boot.ts        arranca los programas traducidos en el navegador

src/jsLexer.ts     analizador léxico de JavaScript (ASI, división vs regex)
src/jsParser.ts    analizador sintáctico de JavaScript, AST propio
src/jsToLua.ts     traductor de JavaScript a Lua (el camino inverso)
lua/jsrt.lua       el prelude `J`: la semántica de JavaScript en Lua 5.4 puro

scripts/           generación y comprobaciones
site/              el entregable: HTML, WAV y el paquete traducido
public/audio/      los 67 WAV
public/lua/        el paquete traducido, enlazado en un solo archivo (generado)
public/native-lua/ Lua 5.4.9/WASM y Worker opcionales (generados)
```

No hay servidor propio: **no hace falta**. `scripts/build-site.mjs` renderiza la página
ejecutando el Lua —leyendo `lua/` del disco— y deja en `site/` exactamente lo que se
sirve. `lua/runtime.lua` y `public/lua/page.js` se generan con `npm run client`; el backend
nativo opcional se genera aparte con `npm run native:build`. Todo está ignorado y se
reconstruye desde sus fuentes; no hay una copia intermedia del texto de `lua/`.

Y hay **dos traductores**, no uno. `src/emit.ts` va de Lua a JavaScript (es el
que produce el paquete de la página); `src/jsToLua.ts` va de JavaScript a Lua, sobre
el prelude `lua/jsrt.lua`, para que un proyecto escrito en JavaScript pueda pasarse a
Lua y trabajarse desde ahí. Los dos se niegan ante lo que no saben traducir exacto:
`emit.ts` incluye `goto` con destinos múltiples, `<close>` y corrutinas (también
`coroutine.yield` obtenido desde `_G` o un alias); conserva locales y cierres al
reentrar en etiquetas y rechaza saltos que entrarían en el ámbito de un local,
como hace Lua. La cesión se propaga también por metamétodos invocados por la VM
(`__index`, `__newindex`, `__call`, `__pairs`, operadores y `<close>`). El análisis
separa esa cesión estándar de `coroutine.yield` de la capacidad `task.await`, que
se propaga por funciones llamadoras y marca callbacks para el scheduler web;
`__tostring` se rechaza si puede ceder, porque Lua lo llama en una frontera C no cedente.
En el navegador, `load`, `loadfile` y `dofile` parsean e interpretan chunks de texto en el
mismo host Lua; no generan ni evalúan JavaScript. `loadfile`, `dofile` y `require` sólo leen
las fuentes síncronas configuradas (`files`, `vfs`, `loader`) o archivos creados en la VFS;
no acceden al disco del navegador ni hacen `fetch`. `require("a.b")` sigue los templates de
`package.path` (por defecto `./?.lua;./?/init.lua`) y `package.searchpath` permite consultar
una ruta y sus errores; conserva `package.preload`/`package.loaded`. No carga módulos C, módulos
de `node_modules` ni módulos integrados de Node. La carga dinámica no es un sandbox: comparte
globales y capacidades del host, y el código se ejecuta en el hilo principal. No ejecutes fuentes
no confiables. El inverso soporta una primera capa de `async`/`await` para programas con una cola de microtareas finita (véase abajo). Rechaza `await` de nivel superior, `for await`, generadores asíncronos, `function*`, `import`, regex o `this` fuera de método, con la línea correspondiente.
La prueba Chromium carga chunks con `load` y ejecuta los mismos fixtures de cierres, `goto`
con locales reentrados y cesión de `<close>` cuyas salidas valida `test:lua` frente a Lua 5.4;
también cancela un callback cargado que espera un Future y comprueba que una resolución tardía
no lo reanude. El runtime de las páginas sigue en el hilo principal: el Worker optativo descrito
más abajo no tiene DOM/audio y no es una frontera de seguridad.
El host acepta capas combinables y aisladas del disco real: `files` para memoria inicial; `vfs`
para lectura/escritura síncrona; `loader(path)` para una fuente síncrona de solo lectura;
`asyncLoader(path)` para una fuente asíncrona; y `remote: { baseUrl, fetcher? }` para HTTP(S) bajo
demanda. Se consultan en orden: fuentes síncronas (`files` → `vfs` → `loader`), luego
`asyncLoader` y `remote`; las lecturas asíncronas se guardan en la capa de memoria. Una URL remota
no se descarga hasta pedirla y una misma ruta pendiente comparte la petición. `io.open` conserva
la semántica síncrona: ve archivos ya disponibles, pero nunca hace `fetch` implícito. Para leer
remoto, usa la extensión `io.openAsync(path, "r", function(file, err) ... end)`; tras el callback,
el archivo ofrece los métodos Lua normales (`read`, `lines`, `close`). También se puede omitir el
callback y esperar el Future opaco: `local file, err = task.await(io.openAsync(path, "r"))`. El modo
`"a"` carga el contenido remoto existente antes de añadir; una ruta ausente devuelve
`nil, mensaje, 2`, y un fallo de lectura rechaza el Future. La forma callback sigue siendo
compatible; obtiene un presupuesto nuevo y, si el callback falla, se informa en
`host.warnings`/`stderr` sin llamarlo otra vez. También se puede precargar explícitamente con
`fetchLuaFiles("https://host/ruta/", ["mod.lua"], fetcher)` y pasar el mapa como `files`. Las
fuentes personalizadas (`files`, `vfs`, `loader`, `asyncLoader`) usan cadenas de bytes Lua;
convierte texto JavaScript con `toBytes` de `src/lexer.ts`. Las respuestas HTTP y la precarga
convierten UTF-8 automáticamente. La fuente `remote` respeta CORS, omite credenciales, rechaza
redirects y confina la petición al origen y prefijo configurados; `web.fetch` es la capacidad web
general y no hereda ese confinamiento salvo que `allow` lo imponga. Ese es el alcance de «casi
nativo»: ejecutar Lua con capacidades explícitas del host, no exponer Node completo. `os.remove` y
`os.rename` operan sobre el espacio virtual; `os.execute` no lanza procesos (es un stub), no se
expone el entorno real ni hay soporte para módulos C en este intérprete TS. `math.random`/`randomseed` reproducen el generador de Lua 5.4
para semillas explícitas; `collectgarbage` conserva el estado y modo lógico, pero no controla el
recolector del motor JavaScript.


### Async/await de JavaScript → Lua: programas de ejecución finita

El traductor inverso puede emitir declaraciones, expresiones y funciones flecha
`async`, y `await` se traduce a una suspensión real del cuerpo. El prelude
`J` entrega una promesa, no el valor de la función. Su ejecutor empieza de
forma síncrona y las reacciones de `then`/`catch` y continuaciones de await
entran en la misma cola FIFO de microtareas. Incluso `await 0` cede.
`new Promise`, `Promise.resolve`, `Promise.reject`, adopción de resultados,
thenables con métodos traducidos, `queueMicrotask`, errores y encadenamiento
están cubiertos por pruebas diferenciales contra Node y Lua oficial.

El cuerpo compilado encola y drena las microtareas al final del programa;
la coroutine sólo conserva su continuación. Una promesa nunca resuelta no
impide terminar el script. Las reacciones sin manejador de rechazo pueden
provocar un fallo al cerrar el checkpoint; el texto de diagnóstico de Node
no es parte de la equivalencia. El drenaje tiene un tope explícito de 100.000
trabajos para no convertir un ciclo infinito de thenables en un bloqueo.

Este es un **subconjunto experimental**, no un event loop de Node o navegador.
No incluye `async` generators, `for await`, top-level await, temporizadores,
red, `Promise.all/allSettled/race/any/withResolvers/try`, `Promise.prototype.finally`,
subclases/especies y metaprogramación completa de Promise. Los accesos directos
a estáticos no soportados emiten un diagnóstico y los alias de estos métodos
fallan explícitamente en el runtime. Las operaciones de host necesitan una
integración de sus callbacks con los checkpoints (por ejemplo el scheduler
de Aurora); una coroutine por sí sola no sustituye esa integración.
El Lua emitido conserva la dependencia del prelude `J`: carga `lua/jsrt.lua` y, sólo cuando `Resultado.requiereAsync` es true, `lua/jsrt-async.lua` antes de ejecutarlo. También puedes proporcionar ambos textos a `traducir` vía `prelude` y `preludeAsync`. La extensión se separa para conservar sin cambios el prelude síncrono y su cualificación en el intérprete AST. La extensión se carga en su propio chunk también en el intérprete AST. Los casos async de `test:j2l` comparan sus salidas con las de Node y Lua oficial, además del contrato síncrono preexistente. No concatene ambos preludios al pasarlos juntos al análisis estático de `interpServer`: su coroutine.yield puede activar un rechazo conservador en metamétodos del prelude síncrono.

### Host async opcional (Aurora)

`traducir(parseJs(js), { hostAsync: true })` añade `requiereHostAsync` y traduce
`setTimeout/clearTimeout/setInterval/clearInterval` y `fetch` globales.
Para ejecutar en Aurora Lua nativo, carga en chunks separados `lua/jsrt.lua`,
`lua/jsrt-async.lua`, `lua/jsrt-aurora-host.lua`, invoca
`J.installAuroraAsyncHost()` y ejecuta el código convertido. Cada trabajo
Promise se encola en la cola real de Aurora, con callbacks independientes y
orden FIFO; los timers están a cargo del host, no un bucle Lua. Se puede
invocar `J.disposeAsyncHost()` para cancelar timers/requests y bloquear
continuaciones pendientes.

La red usa el fetch permitido por Aurora dentro de task.spawn/task.await,
respetando CSP, CORS, URL virtual y límites de tamaño. Este primer puente
acepta URL string, method/body string y pares de headers u objeto de headers;
entrega status, ok, url, bodyUsed y text()/json() como promesas de consumo
único. HTTP no-2xx cumple, errores de transporte rechazan. No es Fetch completo:
Aurora actual inicia task.spawn en un timer y espera el cuerpo completo, no
expone streaming/response headers/AbortSignal ni todos los modos de Fetch.
No se declara equivalencia de temporización de red con QuickJS. La cola FIFO de
reacciones es real; como Aurora no expone fin de checkpoint a Lua, el adaptador
informa rechazos no manejados y restablece su contador en un timer posterior
(no garantiza equivalencia de eventos unhandledrejection). El host abstracto
`J.installAsyncHost` admite un afterCheckpoint verdadero. Los handles de timer
capturados por su propio callback deben declararse con let o en dos pasos;
la captura de const en su propio inicializador aún se rechaza explícitamente.

`npm run test:j2l-host` prueba el contrato con red simulada determinista, no una
red externa. El camino sin host mantiene los rechazos previos de esos globals.

### Asincronía web

Las promesas JavaScript no se exponen a Lua. `task.spawn(fn, ...)` inicia una tarea gestionada y
devuelve un handle `userdata`; `task.await(future)` suspende esa tarea y entrega los valores Lua
del Future. El código puede conservar el estilo secuencial:

```lua
local handle = task.spawn(function()
  local response = task.await(web.fetch("/api/datos"))
  local body = task.await(response:text())
  print(body)
end)
```

`task.status(handle)` informa `running`, `waiting`, `completed`, `failed` o `cancelled` (y el error
si falló); `task.result(handle)` devuelve los valores de retorno o `nil, error`, y
`task.cancel(handle)` solicita cancelar una tarea pendiente. Si un cierre `<close>` espera con
`task.await`, la tarea sigue `waiting` hasta terminar la limpieza; si el cierre falla, `task.result`
expone el error. Los rechazos se inyectan como errores Lua, por lo que `pcall` puede capturarlos y
los cierres se ejecutan al fallar o cancelar. Los presupuestos de tiempo/pasos se renuevan al
reanudar; `host.steps` permanece acumulado.

`web.fetch(url, options)` devuelve un Future de respuesta opaca. La respuesta expone `status`,
`ok`, `url`, `:text()` y `:bytes()`. Un HTTP 404/503 es una respuesta normal; errores de red y CORS
rechazan la espera. El navegador sigue aplicando CORS, las credenciales se omiten, los redirects
se rechazan por defecto y `task.cancel` aborta la petición cuando `AbortController` está disponible.
El host puede desactivar la capacidad con `web = false` o configurarla con
`web = { fetcher, allow, allowRedirects }` en `LuaHost`/`boot`; `allow(url, init)` es una política
adicional, no un bypass de CORS. Las funciones que usan `task.await` pueden ser callbacks de
`dom.on`, `dom.ready` y `timer.after`/`every`/`frame`; los callbacks ordinarios conservan la ruta
síncrona. `coroutine.resume` y `coroutine.yield` mantienen su semántica estándar: un `yield` manual
no se convierte en una espera web, y `task.await` sólo funciona dentro de una tarea gestionada.
En chunks interpretados dinámicamente en el navegador, el AST reconoce `task.await` y las closures
propagan el marcador a aliases o helpers taskables que capturan. La clasificación es conservadora:
una referencia AST o un helper capturado puede promover el callback aunque esa ruta no invoque
`task.await`; no se propaga a través de globals, tablas ni código desconocido.

`debug` soporta `getinfo`, `getlocal`/`setlocal`, operaciones de upvalue, metatablas, registry,
`traceback`, hooks por hilo (`call`, `return`, `line`, `count`) y userdata con uservalues. El hook
`count` cuenta pasos del host, no instrucciones de bytecode Lua. `debug.debug()` funciona en el
intérprete con `createNodeConsole()` y, en navegador, con `readLine` y `evaluate` configurados;
el evaluador web puede usar el intérprete incluido para compilar entradas Lua.
`debug.setcstacklimit` ajusta el límite de profundidad del host. La instrumentación de frames activos se emite cuando el chunk usa
`debug`; el paquete fijo del sitio la desactiva.

`print` y `io.write` escriben al buffer `host.out` y al adaptador opcional `LuaConsole.write`;
`boot()` conecta por defecto `stdout` a `console.log` y `stderr` a `console.error`. En Node,
`new Interpreter({ console: createNodeConsole() })` conecta también la entrada síncrona de
`debug.debug()` a stdin. En navegador se puede pasar `boot(programs, { host: { remote, console } })`;
la salida tiene valores por defecto y `console.evaluate` debe proporcionar explícitamente un
evaluador si se quiere habilitar la consola interactiva.
La prueba del inverso (`npm run test:j2l`) ejecuta cada caso con Node y el Lua
traducido con el **binario oficial** de Lua 5.4. Compara byte a byte, salvo un caso
de `Math.pow` no entera donde acepta únicamente una diferencia de redondeo de 1 ULP;
eso comprueba la semántica y que el generado sea Lua estándar.

El paquete del navegador es **un archivo**: `scripts/bundle.mjs` enlaza los 21
módulos (el motor copiado y el Lua traducido) en `public/lua/page.js`, un script
clásico con una IIFE por módulo en orden de dependencias. Eran 19 peticiones al
cargar la página; ahora es una, con un solo hash de caché. El enlazador comprueba
las cabeceras completas antes de compactar; el paquete conserva un manifiesto de
IDs en orden, `check-lua` lo contrasta y el build verifica la huella de tokens. Se niega si
un `import` no resuelve, si se exporta algo que no existe, si aparece una forma
que no maneja (`import * as`, `export default`) o si hay círculos: no enlaza a
medias. Tras el minificador seguro, Terser `5.51.4` optimiza el bundle sin renombrar propiedades,
nombres de funciones/clases ni bindings superiores; el build compara en `vm` la carga Lua dinámica
antes y después. El paquete medido es 194 382 bytes crudos / 50 233 gzip (`node:zlib`, nivel 9),
bajo la meta aspiracional de 200 000 y los topes obligatorios de 212 000 / 55 173 bytes.

## Empezar

Necesitas Node 22.18 o superior (los scripts importan `src/*.ts` directamente, y eso
requiere que Node sepa quitar los tipos).

```bash
pnpm install
npm run dev        # genera site/ y lo sirve en http://127.0.0.1:8123/
```

`dev` y `check` generan antes el paquete traducido (`public/lua/page.js` y
`lua/runtime.lua`), así que funcionan en un clon recién hecho. Los dos archivos
están ignorados por git: se reconstruyen, no se copian.

También se puede ejecutar un archivo con el mismo traductor Lua → JavaScript que
usa el navegador:

```bash
node scripts/lua.mjs programa.lua [argumentos...]
node scripts/lua.mjs --eval 'print("hola", 6 * 7)' [argumentos...]
node scripts/lua.mjs --env=LANG programa.lua
node scripts/lua.mjs --node --env=LANG programa.lua
```

El host de Node conecta `print`/`io` con la terminal. El archivo inicial se lee por la ruta
explícita del invocador; para las operaciones Lua, la VFS restringe la resolución de rutas al CWD
mediante descriptores y `O_NOFOLLOW`, sin seguir symlinks. No aísla identidad de inodes: un
hardlink dentro del CWD puede compartir contenido con una ruta externa. El CWD debe ser confiable;
esto no es una sandbox. Requiere Linux/POSIX con
`/proc/self/fd` o `/dev/fd` (no se habilita en Windows). También compila `load`, `loadfile`
y `dofile` en tiempo de ejecución con el mismo traductor; `require` busca módulos Lua
en esa VFS y en `package.preload`. `--env=CLAVE` (repetible y antes del programa) permite que
`os.getenv` lea solo las variables nombradas; por defecto no se expone el entorno ni el global
`process`. `--node` opta por una fachada acotada: `process.argv/env/cwd/exit`, `node:path` y un
subconjunto síncrono de `node:fs` que solo opera en la VFS. No es paridad con Node; no habilita
`child_process`, `process.binding` ni addons `.node`. El permiso se comparte con todo el código Lua.
`os.execute` sigue siendo un stub. En la página, `load`
interpreta fuentes de texto y `loadfile`/`dofile`/`require` leen sólo de las fuentes VFS síncronas;
no hay acceso al disco ni a `fetch`.

### Runtime Lua 5.4/WASM opcional

El backend `native-lua` ejecuta Lua oficial 5.4.9 compilado a WebAssembly con Emscripten 4.0.10,
aislado del bundle de `page.js`. `npm run native:build` requiere Docker y descarga la fuente oficial
verificando SHA-256; genera glue separado: `lua-web` (`ENVIRONMENT=web,worker`) y `lua-node`
(`ENVIRONMENT=node`), enlazados desde los mismos objetos y ABI. `npm run site:native` construye la
página viva y copia solo el runtime web, el Worker, la demo y sus avisos legales; el glue Node no se
incluye en el sitio. `npm run native:package` crea un tarball local con los dos runtimes y la CLI;
no se publica en npm automáticamente. Los builds normales y `publish` no incluyen assets WASM.

En navegador se importa `native-lua/lua-worker-client.mjs` y se llama `runNativeLua(source, options)`.
Cada ejecución crea un Worker de módulo, sin DOM ni Node; timeout por defecto 5 s (máximo 30 s,
incluida la inicialización), salida de `print`/`io.write` máxima 64 KiB, fuente máxima 64 KiB,
memoria WASM máxima 256 MiB, hasta 16 módulos C, 4 MiB por módulo, 16 MiB total y 128 caracteres
por nombre. Para proyectos, `options.files` acepta hasta 256 rutas POSIX relativas y bytes de archivo
(4 MiB cada una; 16 MiB agregados junto a módulos C); las rutas Unicode UTF-8 son válidas, pero no
se admiten traversal, backslashes, duplicados ni conflictos archivo/directorio. Al pasar `files`,
incluso vacío, `package.path` queda limitado a `/project/?.lua;/project/?/init.lua`; sin esa propiedad
se conserva el comportamiento anterior. `io.open`, `loadfile`, `dofile` y `require` leen el proyecto.
`io.output(file)` sigue escribiendo a la VFS. El timeout termina el Worker, pero **no es una sandbox**;
solo carga código Lua y C modules de confianza. Para cargar uno, se pasan sus bytes y un nombre
validado, por ejemplo `demo`; el runtime usa `package.cpath=/modules/?.so`. Los módulos deben compilarse con Emscripten como
`SIDE_MODULE=1` contra Lua 5.4.9; los `.so` son archivos WASM, no bibliotecas ELF ni addons Node.
El runtime WASM no expone `process`, el filesystem anfitrión ni variables del host (también se
limpia `environ` antes de entrar a Lua); `os.getenv` devuelve `nil`, `os.execute` no lanza procesos y
`os.exit` está deshabilitado. Los avisos de Lua, Emscripten, musl y LLVM/compiler-rt viajan junto al
runtime.

En Node, `npm run lua:wasm -- --c-module=demo=public/native-lua/demo.so --eval 'local d=require("demo"); print(d.answer())'`
ejecuta la VM `lua-node` en un Worker Thread con timeout. `--project-root=DIR` monta todos los `.lua`
del árbol (omite `.git` y `node_modules`); `--project-file=RUTA` añade explícitamente assets relativos
al root. El scanner usa descriptores anclados, no sigue symlinks, rechaza FIFO/archivos especiales y
limita el recorrido a 8.192 entradas, 1.024 directorios y 32 niveles. La capa de entorno del runtime
nativo se limpia antes de ejecutar Lua; para el runner habitual, `npm run lua -- --node` activa la
fachada Node acotada descrita arriba.

Para integrar el runtime en otro proyecto se genera un tarball autocontenido con `npm run native:package`
(Docker/Emscripten solo durante la creación). Expone `seis-tonos-native-lua/node`,
`seis-tonos-native-lua/browser` y el comando `lua-wasm`; requiere Node ≥22.18 y es ESM. El tarball
no se publica en npm. La demo opcional vive en `/native-lua/demo.html` y se incluye en
`site:native`/`publish:native`. Al publicar una Release estable con tag `v<version>`,
`release-native-lua.yml` prueba el tarball y adjunta el archivo y su SHA-256 sin sobreescribir
assets existentes.

Otros comandos:

```bash
npm run check        # analiza los Lua y comprueba el HTML en los dos modos
npm run typecheck    # tipos de src/*.ts (tsc --noEmit)
npm run audio        # reescribe public/audio/*.wav (unos 5 min)
npm run client       # traduce client/*.lua y enlaza public/lua/page.js
npm run lua -- programa.lua  # ejecuta Lua traducido a JavaScript en Node
npm run native:build # genera Lua 5.4.9/WASM y el fixture C (Docker requerido)
npm run native:package # crea el tarball Node/browser/CLI autocontenido
npm run test:native-lua # compila debug y prueba VM, Worker y CLI Node
npm run test:native-package # crea, extrae y prueba exports y CLI del tarball
npm run test:native-package-page # Chromium sobre el tarball extraído
npm run site:native  # compila release e incorpora los assets WASM al sitio
npm run build        # audio si falta, paquete, comprobación y site/ listo
npm run serve        # sirve site/ sin regenerarlo
```

Para generar las dos variantes a mano:

```bash
npm run site       # sin JavaScript
npm run site:js    # con el Lua traducido
```

## Probar

```bash
npm run test:lua   # 287 casos contra Lua 5.4: 285 correctos y 2 límites del walk-AST
npm run test:lua-runner # runner Node y fachada --node acotada (21/21)
npm run test:native-lua # Lua 5.4.9/WASM: VM, proyectos Lua/C, CLI y límites adversariales
npm run test:native-page # Chromium: Worker, proyectos, demo pública, CSP, timeout y traversal (15 verificaciones)
npm run test:native-package # tarball limpio: assets/licencias, exports Node/browser y CLI
npm run test:native-package-page # Chromium: demo del paquete bajo CSP/ruta Pages
npm run test:fuzz-lua   # 100 programas Lua, salida idéntica en Lua 5.4, walk-AST y emisor
npm run test:js    # 280 traducciones idénticas y 7 rechazos declarados
npm run test:vfs   # fuentes sync/async, HTTP bajo demanda, consola y userdata
npm run test:dom   # DOM, cierres cancelables y callbacks/timers (29/29)
npm run test:jsrt  # el prelude `J`: los mismos programas, en Node y en Lua
npm run test:j2l   # 40 casos JS → Lua (14 rechazos + una tolerancia explícita de 1 ULP)
npm run fuzz:j2l   # fuzzador diferencial JS → Lua completo (semilla, delta-debugging)
npm run fuzz:j2l:smoke # 40 casos acotados de CI; sin minimizar
npm run test:page  # Chromium: gestos, load/goto/<close> y cancelación de callbacks
npm run test:async-page # CDP real: red local, CORS, callbacks awaitables y cancelación
npm run audit      # maquetación y contraste: 3 páginas × 4 anchos × 2 temas
npm run check-audio  # 67 WAV: artefactos, afinación y envolvente de los seis tonos
npm run check      # todas las suites sin navegador, incluido el fuzz Lua acotado
npm run check:rapida  # sólo la página, en los dos modos
```

`test:lua`, `test:js`, `test:j2l` y los fuzz diferenciales usan el binario oficial de Lua 5.4;
hace falta compilado (`cd ~/.cache/lua/lua-5.4.7 && make linux`) o con `LUA_BIN=/usr/bin/lua5.4`.
En JS → Lua, las variables deben tener nombres representables en Lua; las propiedades Unicode
se conservan como claves de tabla.
El fuzz usa por defecto la semilla `0x5E1570A5` y 100 programas en ocho familias; reproduce o
amplía la búsqueda con `npm run test:fuzz-lua -- --seed=1234 --count=100`.
`test:dom` no necesita nada más: monta un DOM pequeño y le pasa los programas de
`client/` traducidos. Cada caso y cada interacción de `test:page` llevan además un
**presupuesto de pasos** de Lua: si alguien escribe un bucle cuadrático en
`client/`, la prueba lo dice con el número medido y el tope, no dentro de un mes
en el dedo de alguien. Los topes están a ~5× sobre lo medido.

`test:page` y `test:async-page` necesitan Chromium con `--remote-debugging-port=9231`.
`test:page` usa el sitio servido en `8123` y comprueba gestos de audio; `test:async-page`
levanta el sitio y una API local en orígenes distintos para comprobar suspensión,
reanudación, CORS, eventos y cancelación de `fetch` real. `check-qin` (98 zonas, cero marcos) sirve para las dos
variantes: sin URL sirve `site/` y detecta si es la estática o la que lleva el
paquete.

`npm run check` corre las suites sin navegador (incluye `test:dom` y el fuzz Lua, no incluye
`test:page` ni `test:async-page`) y comprueba el HTML de las tres páginas en los dos modos.
Falla si la versión estática lleva una etiqueta `<script>`, si la
versión en vivo lleva más de una, si faltan los seis tonos o los doce contornos, si
el paquete traducido pasa de su presupuesto, o si las dos variantes dejan de ser
**la misma página** fuera de los siete sitios que preguntan a `client.enabled()`.
Comprueba también el presupuesto del paquete (un archivo, con gzip medido), que el
enlazado no deje `import`/`export` sueltos, y que los nombres de paso de
`.github/workflows` no rompan el YAML con un dos puntos sin comillas —error que sube
a GitHub y falla en 0 s, sin log.

Dos trabajos de GitHub Actions hacen todo eso en cada push: `comprobaciones.yml`
(sin navegador) y `pagina-en-navegador.yml` (Chromium instalado en el runner).

## Publicar

```bash
npm run publish          # genera site/ con el Lua traducido y lo sube a gh-pages
npm run publish:static   # la variante sin JavaScript
npm run publish:native   # build explícito y publicación del Worker Lua/WASM
```

El script usa un worktree en `.gh-pages/` (ignorado) para no tocar el árbol de
trabajo, y empuja la rama `gh-pages`, que es lo que sirve
<https://leonisaurov.github.io/seis-tonos/>. Las rutas de audio y del paquete son
relativas porque Pages sirve el sitio bajo `/seis-tonos/`.

Para otro alojamiento estático basta con copiar `site/` a donde quieras: Netlify,
Caddy, `python3 -m http.server`, un cubo de S3. No hay nada que ejecutar.

## Licencia

MIT, en `LICENSE`.

## Notas

Los audios son tonos sintéticos pensados para reconocer el contorno, no
grabaciones de voz humana. `check-audio` verifica artefactos, afinación y ratios
de ataque/release/cola; eso comprueba la envolvente mecánica, no la naturalidad
perceptual. Las sílabas van en jyutping (`si1`…`si6`) para que se puedan leer sin
conocer los caracteres.
