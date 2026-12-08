# Plan: cerrar brechas y ampliar con seguridad el runtime Lua

## Alcance y estado confirmado

- El análisis de `task.await` para chunks dinámicos del navegador ya soporta alias y helpers locales; hay regresiones de intérprete y Chromium en el árbol (`src/interp.ts`, `scripts/test-vfs.mjs`, `scripts/check-client.mjs`). No volver a implementarlo: comprobarlo al cerrar.
- El CLI ya ofrece `--env=CLAVE` repetible y `arg` conserva su contrato; `require` resuelve módulos Lua desde las fuentes/VFS y `package.preload`. No existe global `process`, módulos C ni ejecución real de `os.execute`. Mantener esa frontera explícita; no habilitar módulos JavaScript ni capacidades no declaradas.
- La VFS usa descriptores y `O_NOFOLLOW` (`scripts/lua-vfs.mjs:11-20,22-40`). Se reprodujo la sustitución de la raíz del CLI y se corrigió: ahora captura `process.cwd()` como base léxica y abre el descriptor desde `.` antes de cualquier `await` (`scripts/lua.mjs:107-114`). `scripts/test-lua-runner.mjs` cubre esa carrera, componentes intermedios y enlaces finales.
- `os.getenv` ahora comprueba propiedad propia antes de convertir el valor (`src/luaLibs.ts:282-285`); `scripts/test-vfs.mjs` verifica claves heredadas, propiedades estándar y claves propias con `host.env` reemplazado por un objeto con prototipo.
- El paquete web es un solo archivo con tope duro de 212 000 bytes (`scripts/check-lua.mjs:461-476`); la línea base era 211 999 bytes crudos / 56 027 gzip con `node:zlib` nivel 9. Tras las correcciones ASI y la cabecera compacta mide 211 761 / 55 173, con 239 bytes de margen crudo. `MEJORAS.md` y `scripts/check-lua.mjs` quedaron actualizadas con esa medición.
- CI instala Lua 5.4 y fija `LUA_BIN=/usr/bin/lua5.4` para las suites diferenciales (`.github/workflows/comprobaciones.yml:26-54`). Se añadió `scripts/fuzz-lua.mjs`, Lua→walk-AST/emisor, a `npm run check` y CI; el fuzz JS→Lua previo sigue disponible en `scripts/fuzz-gen.mjs`.

## Objetivos y límites

1. Cerrar la carrera de raíz y restringir la resolución de rutas Lua a CWD, incluyendo traversal y symlinks; no afirmar que el ejecutor sea una sandbox. Los hardlinks comparten inode y no se aíslan: CWD debe ser confiable. El archivo inicial es la ruta explícita que el invocador entrega al CLI.
2. Corregir `os.getenv` para que solo lea claves propias y probar claves hostiles incluso si un host sustituye `LuaHost.env` por un objeto con prototipo.
3. Añadir fuzz diferencial Lua→interpreter y Lua→JavaScript con generador determinista, límites fijos y Lua 5.4 obligatorio en CI; cada fallo debe informar semilla y programa para convertirlo en regresión.
4. Investigar cómo recuperar margen del bundle sin quitar capacidades existentes ni relajar su equivalencia. Meta aspiracional: ≤200 000 bytes crudos; no afirmar que sea viable hasta medir candidatos. El tope duro de 212 000 permanece. Esta meta no bloquea arreglos de seguridad, cobertura o documentación; si no hay optimización segura, conservar el estado bajo el tope, no añadir funciones web no esenciales y explicar el margen restante.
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

- Medir el paquete reconstruido (211 999 / 56 027 con `node:zlib` nivel 9) y evaluar tres candidatos: (a) nombres cortos ponderados por frecuencia en `scripts/minify.mjs`; (b) podar propiedades exportadas no importadas con propagación de reexports, sin borrar cuerpos; (c) arrow-IIFEs, probado y revertido porque los módulos compartirían `arguments`. Las correcciones ASI confirmadas aumentaron el bundle; se compactaron las cabeceras estáticas de módulo sin cambiar scopes, cuerpos ni capacidades. Se conservan wrappers de función y la aserción usa `header(id)` para no duplicar formatos.
- Meta aspiracional de optimización: ≤200 000 bytes crudos y gzip ≤56 027 bytes. El tope duro de 212 000 es el gate de entrega; los arreglos de seguridad/corrección no esperan a cumplir la meta aspiracional. El margen final es 239 bytes; no se alcanzó la meta. No añadir funciones web no esenciales mientras el margen siga siendo menor de 12 000 bytes; no elevar el tope ni retirar capacidad para maquillar el tamaño. Si una corrección futura excede el tope, optimizarla de forma equivalente o reportarla incompleta; no revertir el arreglo.

### Worker — aplazado

- No añadir Worker ni benchmark sintético. Reabrirlo solo ante una operación CPU-bound real que bloquee una interacción de producto; un plan separado debe medir ese workload en navegadores objetivo y fijar política CSP, fallback, cancelación, rollback y coste del artefacto.

## Verificación y entrega

- Regresión VFS roja/verde, hardlink identificado como límite de objeto, cierres de descriptor hijos, `os.getenv` con claves heredadas (`constructor`, `toString`, `__proto__`) y propias.
- Fuzz fijo con Lua 5.4: 100 programas UTF-8 válidos por semilla; estado exitoso y stdout idéntico tras decodificar. CI falla por referencia ausente, timeout, límites de salida/pasos o diferencia; no compara errores ni bytes Lua arbitrarios. Reporta ocho familias y requiere ≥5 casos por familia.
- `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`, `tcr npm run typecheck`, `tcr npm run site:js`, `tcr npm run check:rapida`, `CDP_PORT=9231 tcr npm run test:page`, `CDP_PORT=9231 tcr npm run test:async-page`, `tcr node scripts/test-lua-runner.mjs` y `git diff --check`.
- Registrar bytes crudos y gzip `node:zlib` nivel 9; confirmar siempre ≤212 000. La meta aspiracional era ≤200 000/56 027; quedó en 211 761/55 173. Actualizar `README.md`, `MEJORAS.md`, `AGENTS.md` y `scripts/check-lua.mjs` solo con cifras del build final.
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
- La huella por cuerpo incluye separadores ASI y detectó `? 0.85` → `?.85`; regresiones VM cubren sentencias consecutivas, `async` antes de función/flecha, `yield` y comentarios con saltos de línea. El lexer separa U+2028/U+2029 de identificadores, acepta ambos como continuaciones escapadas de cadenas y rechaza terminadores crudos en strings/regex. Se conservaron el mangle ponderado y la poda de exports no usados; el arrow-IIFE se revirtió tras el smoke de `arguments`. El recorte de cabeceras compensa parte del coste de los saltos preservados. El bundle mide 211 761 / 55 173, con 239 bytes de margen; no se alcanzó la meta de 200 000 ni se elevó el tope.
- El fuzz fijo completó 100 programas UTF-8 válidos con Lua 5.4, walk-AST y emisor idénticos: 12–13 por cada una de ocho familias, incluyendo coroutines, metamethods y `<close>`; los workers por corpus mantuvieron el presupuesto de 60 s.
- En la auditoría posterior se encontró que el rango BMP del lexer aceptaba emoji y consumía mal letras astrales. Ahora reconoce `ID_Start`/`ID_Continue` por code point; JS→Lua rechaza bindings no representables en Lua, pero propiedades Unicode siguen pasando por clave de tabla. `test:j2l` pasa 39/39 con 14 rechazos, incluida propiedad `ñ`.
- Validación ejecutada: `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`, `tcr npm run typecheck`, `tcr npm run site:js`, `tcr node scripts/test-lua-runner.mjs` (18/18), `CDP_PORT=9231 tcr npm run test:page` (13/13), `CDP_PORT=9231 tcr npm run test:async-page` (16/16) y `tcr npm run check:rapida`.
- Cierre adversarial: VFS aprobada dentro del alcance documentado (hardlinks/CWD confiable como límite); minificador y frontera de identificadores Unicode quedaron con regresiones; la revisión final no reportó hallazgos confirmados.