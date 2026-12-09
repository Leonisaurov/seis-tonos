# Plan: cerrar brechas y ampliar con seguridad el runtime Lua

## Estado final — COMPLETADO (2026-12-09)

- Los siete pasos de `Orden` están implementados y verificados. El paquete vigente mide 209 280 bytes crudos / 54 675 gzip: está bajo los topes de 212 000 / 55 173, aunque no alcanza las metas aspiracionales de 200 000 bytes ni 12 000 bytes de margen; no se elevan los topes ni se continúa optimizando sin una mejora segura demostrable.
- La verificación final registrada pasa: `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`, `tcr npm run typecheck`, `tcr npm run site:js`, Chromium `check-client` 13/13 y `test:async-page` 16/16, auditoría visual 0 problemas en 24 variantes y `check-qin` 98 botones / 0 marcos.
- `main` está sincronizada con `origin/main` en `a7aab5b`; `git push --dry-run origin main` informó `Everything up-to-date`. El sitio ya publicado en `gh-pages` fue verificado; no queda publicación ni push pendiente.
- El `Worker`, el global `process`, `os.execute`, procesos hijos y módulos C siguen aplazados/excluidos por decisión de alcance; no son tareas pendientes de este plan.

## Alcance y estado confirmado

- El análisis de `task.await` para chunks dinámicos del navegador ya soporta alias y helpers locales; hay regresiones de intérprete y Chromium en el árbol (`src/interp.ts`, `scripts/test-vfs.mjs`, `scripts/check-client.mjs`). No volver a implementarlo: comprobarlo al cerrar.
- El CLI ya ofrece `--env=CLAVE` repetible y `arg` conserva su contrato; `require` resuelve módulos Lua desde las fuentes/VFS y `package.preload`. No existe global `process`, módulos C ni ejecución real de `os.execute`. Mantener esa frontera explícita; no habilitar módulos JavaScript ni capacidades no declaradas.
- La VFS usa descriptores y `O_NOFOLLOW` (`scripts/lua-vfs.mjs:11-20,22-40`). Se reprodujo la sustitución de la raíz del CLI y se corrigió: ahora captura `process.cwd()` como base léxica y abre el descriptor desde `.` antes de cualquier `await` (`scripts/lua.mjs:107-114`). `scripts/test-lua-runner.mjs` cubre esa carrera, componentes intermedios y enlaces finales.
- `os.getenv` ahora comprueba propiedad propia antes de convertir el valor (`src/luaLibs.ts:282-285`); `scripts/test-vfs.mjs` verifica claves heredadas, propiedades estándar y claves propias con `host.env` reemplazado por un objeto con prototipo.
- El paquete web es un solo archivo con topes de 212 000 bytes crudos y 55 173 gzip con `node:zlib` nivel 9; build y `check-lua` usan el mismo método y exigen igualdad exacta. Medición actual: 209 280 / 54 675 bytes (2 720 / 498 bytes de margen). La huella de tokens se compara en la compactación; `check-lua` valida el manifiesto y ambos presupuestos.
- CI instala Lua 5.4 y fija `LUA_BIN=/usr/bin/lua5.4` para las suites diferenciales (`.github/workflows/comprobaciones.yml:26-54`). Se añadió `scripts/fuzz-lua.mjs`, Lua→walk-AST/emisor, a `npm run check` y CI; el fuzz JS→Lua previo sigue disponible en `scripts/fuzz-gen.mjs`.

## Objetivos y límites

1. Cerrar la carrera de raíz y restringir la resolución de rutas Lua a CWD, incluyendo traversal y symlinks; no afirmar que el ejecutor sea una sandbox. Los hardlinks comparten inode y no se aíslan: CWD debe ser confiable. El archivo inicial es la ruta explícita que el invocador entrega al CLI.
2. Corregir `os.getenv` para que solo lea claves propias y probar claves hostiles incluso si un host sustituye `LuaHost.env` por un objeto con prototipo.
3. Añadir fuzz diferencial Lua→interpreter y Lua→JavaScript con generador determinista, límites fijos y Lua 5.4 obligatorio en CI; cada fallo debe informar semilla y programa para convertirlo en regresión.
4. Recuperar margen del bundle sin quitar capacidades existentes ni relajar su equivalencia. Meta aspiracional: ≤200 000 bytes crudos; no alcanzada. El paquete actual permanece bajo los topes duros de 212 000 raw / 55 173 gzip, con 2 720 bytes crudos y 498 gzip de margen. No añadir funciones web no esenciales mientras el margen siga siendo menor de 12 000 bytes.
5. Corregir la documentación de alcance/mediciones. Mantener aplazado `Worker`: no existe un workload de producto CPU-bound medido que justifique otro runtime o artefacto.

## Diseño

### VFS y frontera Node

- Capturar `process.cwd()` una vez, antes de cualquier `await`, solo como base léxica estable; abrir el descriptor de la raíz desde `.` (el directorio de trabajo real del proceso), no reabrir la ruta capturada. Crear/fijar la VFS antes del primer `await` del CLI y cerrarla en todas las salidas, también ante errores de compilación/importación. El host no ofrece `os.chdir` ni acceso a `process.chdir`.
- Se reprodujo el fallo con `node --import`: el CLI imprimió `replacement` en vez de `original`. La regresión persistente está en `scripts/fixtures/lua-vfs-root-swap.mjs` y `scripts/test-lua-runner.mjs`: ejecuta el CLI real en CWD temporal, sustituye el nombre de raíz después de `realpathSync` o inmediatamente después de abrir `.`, y exige leer/escribir solo en el original; la sustitución del nombre no promete aislar hardlinks.
- La matriz comprueba traversal, sustitución de raíz/intermedio, symlink intermedio y final en read/write/remove/rename; mover/quitar el enlace final no toca el target externo. Incluye una prueba de cierre que inyecta error y verifica que no queden descriptores hijos abiertos. Un hardlink dentro de CWD sí puede leer/modificar el inode externo compartido: documentado como límite conocido, no como escape que la VFS prometa bloquear.
- En `os.getenv`, comprobar propiedad propia antes de consultar el valor. En `scripts/test-vfs.mjs`, sustituir `host.env` por un objeto creado con un prototipo que contenga una clave señuelo y comprobar que la clave heredada y `constructor`/`toString`/`__proto__` devuelven `nil`, mientras que una clave propia sigue funcionando. No cambiar el permiso `--env`, el orden de `arg`, `require` de módulos Lua ni los stubs de `process`/`os.execute`.
- Documentar que `--env` y el archivo inicial son permisos del invocador y que todo el código Lua del proceso comparte esas capacidades; esto no aísla código no confiable.
- Decisión de alcance: no exponer un global `process`, `os.execute` ni procesos hijos; el CLI ya tiene `arg`, E/S estándar y `--env` optativo. Reabrir solo ante una capacidad Node concreta, con permiso explícito y pruebas de confinamiento; un Worker no es sandbox.

### Paridad diferencial reproducible

- Añadir un generador Lua con PRNG y orden deterministas para programas válidos y terminantes; comparar estado de éxito y stdout decodificado como UTF-8 válido contra Lua 5.4, el walk-AST y el emisor Lua→JS. No es fuzz de cadenas Lua con bytes UTF-8 inválidos; esos límites no se afirman ni se normalizan aquí.
- Corpus de CI: semilla `0x5E1570A5`, 100 programas, fuente ≤4 KiB, salida ≤8 KiB y 60 s globales. Lua oficial usa un proceso por caso, timeout 2 s y `maxBuffer` 8 KiB; cada motor JS corre en un worker hijo por corpus con timeout global ≤60 s, host nuevo por programa, `maxSteps=200 000` y `maxMillis=2 s`. El worker detiene cada escritura sobre 8 KiB y limita su JSON agregado a 1 MB. La gramática excluye recursión, `while`/`repeat`, carga dinámica, `string.rep` y asignaciones grandes; usa rangos ≤8 iteraciones, tablas ≤16 elementos y cadenas UTF-8 ≤64 bytes. Cada nodo string y resultado intermedio de `..` se mide en UTF-8 y se rechaza sobre 64 bytes; el caso negativo exponencial de concatenación verifica el límite. Un solo `print` final, nunca en bucles, hasta 16 valores acotados; ≥5 casos por cada familia: aritmética, control, tablas, closures, coroutines, metamethods, `<close>` y UTF-8. `--seed`/`--count` reproducen/amplían la búsqueda; fallos incluyen semilla, índice y fuente. Falta de Lua 5.4 es error, no skip.
- Los casos nuevos confirmados se agregan a `scripts/lua-cases.mjs`; el fuzz no reemplaza los tests dirigidos ni los rechazos declarados.
- Integrar el comando acotado en `package.json`, `npm run check` y `.github/workflows/comprobaciones.yml`, usando el Lua 5.4 que CI ya instala.

### Carga dinámica en el navegador

- `scripts/check-client.mjs` ejecuta con el `load` real del navegador cinco fixtures: closures tras reentrar por `goto`, orden de `<close>` en bloques anidados, `__close` que cede y redeclaración local capturada. Son los mismos casos de regresión que se comparan con Lua 5.4 en `test-lua`.
- También cancela un callback cargado que espera un Future, comprueba un único `__close`, resuelve el Future después y asegura que la tarea no se reanuda.
- `Scope.declare` separa la celda capturada anterior cuando un nombre local se redeclara; `exec` recibe el índice de sentencia del bloque en lugar de depender de estado mutable global. Se eliminó el bucle duplicado `runStatsIn` y ambos caminos usan `runStats`.
- Cobertura vigente al cerrar esta fase: `test:lua` 284/286 (2 exclusiones explícitas de profundidad/rendimiento); `test:js` 279/279 más 7 rechazos declarados; `test:dom` 29/29; `test:page` 13/13, con `278/1300` pasos en carga dinámica.

### Margen del paquete web

- Build y checker miden con `node:zlib` nivel 9 y exigen el mismo gzip anunciado; se eliminó la alternativa `gzip -9` del sistema, que daba cifras distintas. La compactación interna de `Scope` y la eliminación del bucle duplicado dejaron 211 300 raw / 55 089 gzip al cerrar la fase anterior. El primer mangle medido dio 208 665 / 54 607, pero se corrigió para conservar los nombres observables de funciones y clases exportadas; el resultado final es 209 280 / 54 675, con 2 720 / 498 bytes de margen. El minificador sigue comprobando cabeceras, manifiesto ordenado, huellas de tokens y ejecución VM; no se añadió mangle general de propiedades. La meta aspiracional es ≤200 000 raw; no se elevan los topes.

### Worker — aplazado

- No añadir Worker ni benchmark sintético: no hay workload CPU-bound real medido, el Worker no puede usar DOM/audio y no es una frontera de seguridad. Reabrirlo solo ante una operación que bloquee una interacción de producto; un plan separado debe medirla en navegadores objetivo y fijar CSP, fallback, cancelación, rollback y coste del artefacto.

## Verificación y entrega

- Regresión VFS roja/verde, hardlink identificado como límite de objeto, cierres de descriptor hijos, `os.getenv` con claves heredadas (`constructor`, `toString`, `__proto__`) y propias.
- Fuzz fijo con Lua 5.4: 100 programas UTF-8 válidos por semilla; estado exitoso y stdout idéntico tras decodificar. CI falla por referencia ausente, timeout, límites de salida/pasos o diferencia; no compara errores ni bytes Lua arbitrarios. Reporta ocho familias y requiere ≥5 casos por familia.
- Verificación final ejecutada: `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`, `tcr npm run typecheck`, `tcr npm run site:js`, Chromium `check-client` (13/13), `tcr npm run test:async-page` (16/16), auditoría visual (0 problemas en 24 variantes), `check-qin` (98 botones, 0 marcos) y `git diff --check`.
- Registrar bytes crudos y gzip `node:zlib` nivel 9; confirmar siempre ≤212 000/55 173. La medición final histórica fue 211 300/55 089; la medición vigente es 209 280/54 675. `README.md`, `MEJORAS.md`, `AGENTS.md` y el comentario de `scripts/check-lua.mjs` usan esas cifras; este plan conserva las cifras históricas donde documenta fases anteriores.
- La crítica inicial rechazó cerrar sin cobertura dinámica en Chromium y medición gzip coherente; se añadieron ambas. Una revisión posterior confirmó el fallo al cancelar mientras `__close` espera; se corrigió, se cubrieron cierres pendientes/pre-resueltos/rechazados y `onComplete`, y la revisión final aprobó el diff sin nuevos hallazgos confirmados.

## Rollback y condición de parada

- Mantener cambios funcionales, optimización de bundle, fuzz/CI y documentación en fases separadas; cada fase se valida antes de la siguiente. Guardar para cada candidata su diff, bytes crudos/gzip y resultado de equivalencia. No usar `git checkout`, `restore`, `reset` ni `clean` para revertir.
- Si una fase falla, corregirla o deshacer solo su parche aislado con la herramienta de edición; conservar regresiones útiles y cambios preexistentes del árbol. Se midieron dos candidatas de mangle y se descartó borrar terminadores: `minificarEnlazado` exige huellas de tokens idénticas. Sin un verificador semántico más amplio, detener la optimización aquí, mantener los topes y reportar que la meta de 200 000 raw no se alcanzó.
- La matriz de VFS debe fallar cerrada si el sistema no ofrece los descriptores requeridos; no sustituir `O_NOFOLLOW` por comprobaciones de rutas susceptibles a TOCTOU.

## Orden

1. [x] Someter el plan al crítico; corregir sus condiciones antes de implementar.
2. [x] Reproducir y cerrar la carrera de raíz real con descriptor desde `.` antes de cualquier `await`.
3. [x] Cubrir symlinks/operaciones y `os.getenv` con claves heredadas, manteniendo el confinamiento.
4. [x] Recuperar el bundle bajo los topes sin quitar capacidades: 209 280/54 675; la meta aspiracional de 200 000 y 12 000 bytes de margen queda explícitamente sin alcanzar.
5. [x] Añadir y ejecutar el fuzz diferencial acotado con Lua 5.4 y fijarlo en CI.
6. [x] Actualizar documentación y métricas reconstruidas; mantener Worker aplazado por falta de workload.
7. [x] Ejecutar suites completas, revisar el diff adversarialmente y corregir los hallazgos confirmados.

## Resultado de ejecución anterior (2026-12-08)

- La regresión de raíz imprimía `replacement` con el orden original y ahora pasa con descriptor desde `.`; lectura/escritura quedan en el directorio original cuando se sustituye el nombre.
- `os.getenv` fallaba al consultar la clave heredada y ahora solo acepta propiedades propias; claves señuelo heredadas y las propiedades estándar devuelven `nil`.
- La matriz comprueba traversal, symlinks y cambios de nombre; también verifica que un hardlink comparte su inode externo y que un cierre fallido limpia ambos FDs intermedios.
- La huella por cuerpo incluye separadores ASI y detectó `? 0.85` → `?.85`; regresiones VM cubren sentencias consecutivas, `async` antes de función/flecha, `yield` y comentarios con saltos de línea. El lexer separa U+2028/U+2029 de identificadores, acepta ambos como continuaciones escapadas de cadenas y rechaza terminadores crudos en strings/regex. Se conservaron el mangle ponderado y la poda de exports no usados; el arrow-IIFE se revirtió tras el smoke de `arguments`. El bundle final mide 211 993 / 55 143, con 7/30 bytes de margen frente a sus topes; no se alcanzó la meta de 200 000 ni se elevaron los topes.
- El fuzz fijo completó 100 programas UTF-8 válidos con Lua 5.4, walk-AST y emisor idénticos: 12–13 por cada una de ocho familias, incluyendo coroutines, metamethods y `<close>`; los workers por corpus mantuvieron el presupuesto de 60 s.
- En la auditoría posterior se encontró que el rango BMP del lexer aceptaba emoji y consumía mal letras astrales. Ahora reconoce `ID_Start`/`ID_Continue` por code point; JS→Lua rechaza bindings no representables en Lua, pero propiedades Unicode siguen pasando por clave de tabla. `test:j2l` pasa 40/40 con 14 rechazos y una tolerancia explícita de 1 ULP para `Math.pow`, incluida la propiedad `ñ`.
- Validación ejecutada: `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`, `tcr npm run typecheck`, `tcr npm run site:js`, `tcr node scripts/test-lua-runner.mjs` (18/18), `CDP_PORT=9231 tcr npm run test:page` (13/13), `CDP_PORT=9231 tcr npm run test:async-page` (16/16), `tcr npm run check:rapida`, `tcr npm run check-audio` y `LUA_BIN=/usr/bin/lua5.4 tcr npm run fuzz:j2l:smoke`.
- La revisión adversarial de etiquetas reprodujo y corrigió tres matices de Lua: el `repeat` mantiene el ámbito hasta `until`; los duplicados se rechazan entre ancestro y descendiente pero no entre hermanos; y las etiquetas finales del chunk raíz pueden salir del ámbito local. La última revisión focalizada no confirmó fallos adicionales en esas reglas.
- La propagación de `coroutine.yield` ahora cubre lecturas y escrituras por metamétodos, operadores y búsqueda de métodos; `goto` valida el ámbito local en funciones anidadas, distingue el `repeat` del chunk raíz y de otros bloques con salida, y rechaza etiquetas duplicadas visibles, permitiéndolas en hermanos y closures; también se prueba con `load`. La suite pasa 277/286 con 9 exclusiones documentadas y el emisor 279/279 más 7 rechazos.
- El checker de audio mide ratios RMS de ataque/sustain, zona media del release y cola. Los WAV actuales dan 0,57–0,61 / 0,08–0,09 / 0,0013–0,0015; esta verificación objetiva no sustituye evaluación perceptual.
- `fuzz:j2l:smoke` ejecuta 40 programas con seed 1234 en CI, sin minimizar; la única diferencia conocida es la misma potencia no entera a 1 ULP, no se permiten otras divergencias.

## Resultados del lote (2026-12-09)

- La crítica inicial rechazó cerrar sin cobertura de `load()` en Chromium ni medición coherente del gzip. Se añadieron cinco fixtures dinámicos y build/checker ahora usan `node:zlib` nivel 9 con igualdad exacta.
- El intérprete preserva las celdas capturadas de locales redeclaradas, pasa el índice de sentencia por llamada local a `exec` y reutiliza un único bucle de ejecución de bloques. `task.cancel` ahora limpia `<close>` awaitables mediante el mismo scheduler, espera al cierre y conserva fallos en `task.result`; se cubren la resolución tardía, un cierre pre-resuelto, `onComplete` una vez y un cierre rechazado. Se reactivaron tres casos diferenciales omitidos y se añadió una regresión para closures con sombreado.
- Validación: `LUA_BIN=/usr/bin/lua5.4 tcr npm run check` (verde), `tcr npm run typecheck`, `tcr npm run site:js`, `tcr npm run test:dom` (29/29), `tcr npm run test:page` (13/13, 278/1300) y `tcr npm run test:async-page` (16/16). La referencia Lua por defecto en este entorno no existe; `/usr/bin/lua5.4` sí.
- Bundle: 211 300 bytes raw / 55 089 gzip; 700/84 bytes de margen bajo los topes. Se hicieron tres optimizaciones seguras, pero no se alcanza la meta aspiracional de 200 000 bytes ni un margen de 12 000; no añadir capacidad web no esencial mientras siga así.
- Sin Worker, `process` global, procesos hijos, `os.execute` ni módulos C: no hay workload CPU-bound real medido, y el runtime comparte capacidades, no es sandbox. En ese momento el push seguía pendiente de autorización; quedó resuelto después, según el estado final de este plan. El plan de coroutines se mantiene separado.