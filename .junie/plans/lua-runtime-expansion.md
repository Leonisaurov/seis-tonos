# Plan: cerrar brechas y ampliar con seguridad el runtime Lua

## Alcance y estado confirmado

- El análisis de `task.await` para chunks dinámicos del navegador ya soporta alias y helpers locales; hay regresiones de intérprete y Chromium en el árbol (`src/interp.ts`, `scripts/test-vfs.mjs`, `scripts/check-client.mjs`). No volver a implementarlo: comprobarlo al cerrar.
- El CLI ya ofrece `--env=CLAVE` repetible y `arg` conserva su contrato; `require` resuelve módulos Lua desde las fuentes/VFS y `package.preload`. No existe global `process`, módulos C ni ejecución real de `os.execute`. Mantener esa frontera explícita; no habilitar módulos JavaScript ni capacidades no declaradas.
- La VFS usa descriptores y `O_NOFOLLOW` (`scripts/lua-vfs.mjs:11-20,22-40`). Se reprodujo la sustitución de la raíz del CLI y se corrigió: ahora captura `process.cwd()` como base léxica y abre el descriptor desde `.` antes de cualquier `await` (`scripts/lua.mjs:107-114`). `scripts/test-lua-runner.mjs` cubre esa carrera, componentes intermedios y enlaces finales.
- `os.getenv` ahora comprueba propiedad propia antes de convertir el valor (`src/luaLibs.ts:282-285`); `scripts/test-vfs.mjs` verifica claves heredadas, propiedades estándar y claves propias con `host.env` reemplazado por un objeto con prototipo.
- El paquete web es un solo archivo con topes de 212 000 bytes crudos y 55 173 gzip con `node:zlib`; el build valida cabeceras completas antes de compactar y conserva un manifiesto de IDs ordenados. Medición actual: 211 993 / 55 143 bytes. La huella de tokens se compara en la compactación; `check-lua` valida el manifiesto y ambos presupuestos.
- CI instala Lua 5.4 y fija `LUA_BIN=/usr/bin/lua5.4` para las suites diferenciales (`.github/workflows/comprobaciones.yml:26-54`). Se añadió `scripts/fuzz-lua.mjs`, Lua→walk-AST/emisor, a `npm run check` y CI; el fuzz JS→Lua previo sigue disponible en `scripts/fuzz-gen.mjs`.

## Objetivos y límites

1. Cerrar la carrera de raíz y restringir la resolución de rutas Lua a CWD, incluyendo traversal y symlinks; no afirmar que el ejecutor sea una sandbox. Los hardlinks comparten inode y no se aíslan: CWD debe ser confiable. El archivo inicial es la ruta explícita que el invocador entrega al CLI.
2. Corregir `os.getenv` para que solo lea claves propias y probar claves hostiles incluso si un host sustituye `LuaHost.env` por un objeto con prototipo.
3. Añadir fuzz diferencial Lua→interpreter y Lua→JavaScript con generador determinista, límites fijos y Lua 5.4 obligatorio en CI; cada fallo debe informar semilla y programa para convertirlo en regresión.
4. Recuperar margen del bundle sin quitar capacidades existentes ni relajar su equivalencia. Meta aspiracional: ≤200 000 bytes crudos; no alcanzada. El paquete actual permanece bajo los topes duros de 212 000 raw / 55 173 gzip, con 7 bytes crudos y 30 gzip de margen. No añadir funciones web no esenciales mientras el margen siga siendo menor de 12 000 bytes.
5. Corregir la documentación de alcance/mediciones. Mantener aplazado `Worker`: no existe un workload de producto CPU-bound medido que justifique otro runtime o artefacto.

## Diseño

### VFS y frontera Node

- Capturar `process.cwd()` una vez, antes de cualquier `await`, solo como base léxica estable; abrir el descriptor de la raíz desde `.` (el directorio de trabajo real del proceso), no reabrir la ruta capturada. Crear/fijar la VFS antes del primer `await` del CLI y cerrarla en todas las salidas, también ante errores de compilación/importación. El host no ofrece `os.chdir` ni acceso a `process.chdir`.
- Se reprodujo el fallo con `node --import`: el CLI imprimió `replacement` en vez de `original`. La regresión persistente está en `scripts/fixtures/lua-vfs-root-swap.mjs` y `scripts/test-lua-runner.mjs`: ejecuta el CLI real en CWD temporal, sustituye el nombre de raíz después de `realpathSync` o inmediatamente después de abrir `.`, y exige leer/escribir solo en el original; la sustitución del nombre no promete aislar hardlinks.
- La matriz comprueba traversal, sustitución de raíz/intermedio, symlink intermedio y final en read/write/remove/rename; mover/quitar el enlace final no toca el target externo. Incluye una prueba de cierre que inyecta error y verifica que no queden descriptores hijos abiertos. Un hardlink dentro de CWD sí puede leer/modificar el inode externo compartido: documentado como límite conocido, no como escape que la VFS prometa bloquear.
- En `os.getenv`, comprobar propiedad propia antes de consultar el valor. En `scripts/test-vfs.mjs`, sustituir `host.env` por un objeto creado con un prototipo que contenga una clave señuelo y comprobar que la clave heredada y `constructor`/`toString`/`__proto__` devuelven `nil`, mientras que una clave propia sigue funcionando. No cambiar el permiso `--env`, el orden de `arg`, `require` de módulos Lua ni los stubs de `process`/`os.execute`.
- Documentar que `--env` y el archivo inicial son permisos del invocador y que todo el código Lua del proceso comparte esas capacidades; esto no aísla código no confiable.

### Paridad diferencial reproducible

- Añadir un generador Lua con PRNG y orden deterministas para programas válidos y terminantes; comparar estado de éxito y stdout decodificado como UTF-8 válido contra Lua 5.4, el walk-AST y el emisor Lua→JS. No es fuzz de cadenas Lua con bytes UTF-8 inválidos; esos límites no se afirman ni se normalizan aquí.
- Corpus de CI: semilla `0x5E1570A5`, 100 programas, fuente ≤4 KiB, salida ≤8 KiB y 60 s globales. Lua oficial usa un proceso por caso, timeout 2 s y `maxBuffer` 8 KiB; cada motor JS corre en un worker hijo por corpus con timeout global ≤60 s, host nuevo por programa, `maxSteps=200 000` y `maxMillis=2 s`. El worker detiene cada escritura sobre 8 KiB y limita su JSON agregado a 1 MB. La gramática excluye recursión, `while`/`repeat`, carga dinámica, `string.rep` y asignaciones grandes; usa rangos ≤8 iteraciones, tablas ≤16 elementos y cadenas UTF-8 ≤64 bytes. Cada nodo string y resultado intermedio de `..` se mide en UTF-8 y se rechaza sobre 64 bytes; el caso negativo exponencial de concatenación verifica el límite. Un solo `print` final, nunca en bucles, hasta 16 valores acotados; ≥5 casos por cada familia: aritmética, control, tablas, closures, coroutines, metamethods, `<close>` y UTF-8. `--seed`/`--count` reproducen/amplían la búsqueda; fallos incluyen semilla, índice y fuente. Falta de Lua 5.4 es error, no skip.
- Los casos nuevos confirmados se agregan a `scripts/lua-cases.mjs`; el fuzz no reemplaza los tests dirigidos ni los rechazos declarados.
- Integrar el comando acotado en `package.json`, `npm run check` y `.github/workflows/comprobaciones.yml`, usando el Lua 5.4 que CI ya instala.

### Margen del paquete web

- Se midió el paquete real (211 993 raw / 55 143 gzip con `node:zlib`). El minificador valida las cabeceras completas antes de compactar, sustituye los comentarios por el manifiesto ordenado de IDs y compara huellas de tokens; `check-lua` comprueba el manifiesto. No se renombraron propiedades ni nombres de funciones. La meta aspiracional es ≤200 000 raw; los gates de entrega son 212 000 raw / 55 173 gzip, con 7/30 bytes de margen actuales. No elevar los topes ni retirar capacidades para maquillar el tamaño.

### Worker — aplazado

- No añadir Worker ni benchmark sintético. Reabrirlo solo ante una operación CPU-bound real que bloquee una interacción de producto; un plan separado debe medir ese workload en navegadores objetivo y fijar política CSP, fallback, cancelación, rollback y coste del artefacto.

## Verificación y entrega

- Regresión VFS roja/verde, hardlink identificado como límite de objeto, cierres de descriptor hijos, `os.getenv` con claves heredadas (`constructor`, `toString`, `__proto__`) y propias.
- Fuzz fijo con Lua 5.4: 100 programas UTF-8 válidos por semilla; estado exitoso y stdout idéntico tras decodificar. CI falla por referencia ausente, timeout, límites de salida/pasos o diferencia; no compara errores ni bytes Lua arbitrarios. Reporta ocho familias y requiere ≥5 casos por familia.
- `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`, `tcr npm run typecheck`, `tcr npm run site:js`, `tcr npm run check:rapida`, `CDP_PORT=9231 tcr npm run test:page`, `CDP_PORT=9231 tcr npm run test:async-page`, `tcr node scripts/test-lua-runner.mjs` y `git diff --check`.
- Registrar bytes crudos y gzip `node:zlib` nivel 9; confirmar siempre ≤212 000/55 173. La medición final actual es 211 993/55 143. Actualizar `README.md`, `MEJORAS.md`, `AGENTS.md` y `scripts/check-lua.mjs` solo con cifras del build final.
- Antes de implementar, el agente `critico` debe revisar adversarialmente este plan y sus premisas. Al final, dos revisiones críticas independientes atacarán respectivamente la seguridad/confinamiento y la semántica/paridad del diff; solo hallazgos `CONFIRMADO` se reparan.

## Rollback y condición de parada

- Mantener cambios funcionales, optimización de bundle, fuzz/CI y documentación en fases separadas; cada fase se valida antes de la siguiente. Guardar para cada candidata su diff, bytes crudos/gzip y resultado de equivalencia. No usar `git checkout`, `restore`, `reset` ni `clean` para revertir.
- Si una fase falla, corregirla o deshacer solo su parche aislado con la herramienta de edición; conservar regresiones útiles y cambios preexistentes del árbol. Si no se alcanza la meta de optimización tras tres candidatas, detener solo esa fase, mantener arreglos de seguridad y el límite existente, y reportar el resultado medido.
- La matriz de VFS debe fallar cerrada si el sistema no ofrece los descriptores requeridos; no sustituir `O_NOFOLLOW` por comprobaciones de rutas susceptibles a TOCTOU.

## Orden

1. Someter este plan revisado al crítico; resolver condiciones confirmadas antes de editar código funcional.
2. Añadir y ejecutar en rojo la regresión de raíz real con el preload descrito; fijar el descriptor desde `.` antes de cualquier `await`, reejecutar en verde y comprobar cleanup.
3. Añadir las pruebas de symlinks/operaciones y `os.getenv`; corregir el acceso solo a propiedad propia y reconstruir de inmediato para medir el efecto sobre el bundle.
4. Si el bundle supera el tope, o si hay una optimización segura que permita recuperar margen, medir módulos/wrappers y probar hasta tres candidatas aisladas; mantener la corrección de seguridad y aceptar solo una compilación ≤212 000 bytes.
5. Añadir el generador diferencial acotado, comparar solo programas válidos con salida exacta, ejecutar las regresiones reproducibles e incluirlo en CI.
6. Actualizar `README.md`, `MEJORAS.md`, `AGENTS.md` y el comentario de presupuesto en `scripts/check-lua.mjs` con cifras reconstruidas; dejar Worker aplazado.
7. Ejecutar validación completa y revisión crítica adversarial independiente del diff final; reparar hallazgos confirmados.

## Resultado de ejecución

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