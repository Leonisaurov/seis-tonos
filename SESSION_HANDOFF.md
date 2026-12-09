# Continuidad de sesión

## Recuperación de contexto

- La sesión previa es `session-261208-010125-n42z` (`taskName`: «Identificar qué falta en este proyecto»), seleccionada por `projectDir` y recencia desde `~/.junie/sessions/index.jsonl`; se excluyó la actual `session-261209-051054-rzgg`. Junie guarda el transcript en `~/.junie/sessions/<id>/transcript.md`, el stream pesado en `events.jsonl` y puede tener `session_metadata.json`; este último no existe para la sesión encontrada. Se leyeron solo tramos relevantes del transcript; no se abrió `events.jsonl` ni se reanudó la sesión.
- Último mensaje real: «Prosigue, se interrumpió debido a un problema de servidor», continuación de «Adelante con todos los pendientes, de la forma que mejor consideres».

## Misión

Activar las líneas optativas de Worker, Lua nativo/WASM, módulos C y compatibilidad Node, empezando por un backend separado y verificable. El usuario autorizó elegir un fixture y preparar estas capacidades aunque no exista aún un workload de producto; el follow-up permite reescribir la arquitectura del backend, no sustituir el runtime de páginas.

## Estado al iniciar el trabajo nativo

- `HEAD` y `origin/main` siguen en `fdd1f1c`; hay cambios locales en los documentos/código previos y nuevos archivos `native/` y `scripts/`, sin commit. No hice push.
- `gh-pages` permanece en `227d895`; no publiqué. `site:native` se regeneró localmente con las 3 páginas, 67 WAV y assets optativos.
- El bundle normal sigue en 194 382 bytes raw / 50 233 gzip (`node:zlib`, nivel 9), hash `e370b0f6d1`; sin cambios en su presupuesto o manifiesto.
- `native/` compila Lua 5.4.9 con Emscripten 4.0.10 fijado por digest. Produce `lua-web` (web/Worker) y `lua-node` separados y un módulo C `SIDE_MODULE` de prueba; `site:native` publica solo el glue web y los avisos legales.
- `runNativeLua()` crea un Worker por ejecución, con 64 KiB de fuente y `print`/`io.write`, memoria WASM de 256 MiB, módulos hasta 4 MiB cada uno/16 MiB total, nombres hasta 128 caracteres y deadline 5 s/30 s que incluye inicialización; `io.output(file)` sigue en VFS. No es sandbox; solo C modules confiables.
- El runner habitual tiene `--node` optativo (`process.argv/env/cwd/exit`, `node:path` y un subconjunto `node:fs` en VFS); no habilita Node completo, addons `.node` ni procesos hijos. `os.execute` sigue siendo stub.

## Verificación al cierre de la primera fase

- `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`: exit code 0; Lua 285/287 (2 límites explícitos), JS 280/280 + 7 rechazos, runner 21/21, fuzz 100/100 y `check-lua` verde.
- `tcr npm run typecheck`: exit code 0.
- `tcr npm run test:native-lua`: exit code 0; 29 pruebas existentes (12 VM, 13 Worker Thread y 4 CLI) y la nueva suite adversarial de límites, lecturas acotadas y FIFO.
- `tcr npm run site:native` y `tcr npm run test:native-page`: exit code 0; release reconstruido y 11/11 verificaciones en Chromium/CDP.
- El bundle normal se mantuvo en 194 382 bytes raw / 50 233 gzip, hash `e370b0f6d1`; el sitio local final está en modo nativo y no se publicó.
- El workflow `pagina-en-navegador.yml` ahora construye y prueba WASM/C en Node y Chromium; no se ejecutó GitHub Actions en remoto.

## Archivos y decisiones

- `native/lua-main.c` contiene la VM/puente C y los límites de entorno, salida y rutas; `native/modules/demo.c` verifica el ABI C y las fronteras de host. El builder comprueba el SHA de Lua, compila PIC con `-Werror` y entrega licencias junto al runtime.
- `native/lua-worker.mjs` + `native/lua-worker-client.mjs` soportan navegador y `worker_threads`; `scripts/lua-wasm.mjs` es el CLI nativo. `scripts/lua-node.mjs` implementa la fachada Node acotada del runner existente.
- `package.json` expone `native:build`, `test:native-lua`, `test:native-page`, `site:native`, `lua:wasm` y `publish:native`. Este último no se ejecutó.
- `AGENTS.md`, `README.md`, `MEJORAS.md` y este handoff documentan el alcance; los planes históricos de `.junie/plans/` se conservaron.

## Cierre de la primera continuación

- [x] `scripts/lua-wasm-node.mjs` valida texto UTF-8/NUL, tipos, nombres, duplicados y límites antes de crear el Worker o copiar buffers; conserva las defensas equivalentes en el Worker.
- [x] `scripts/lua-wasm.mjs` valida metadatos antes de leer, usa `fstat` y lecturas acotadas a `máximo + 1`, y abre en modo no bloqueante para rechazar FIFO/no-archivos regulares sin espera.
- [x] `scripts/test-native-limits.mjs` prueba límites exactos (incluido el chunk CLI completo de 64 KiB), excesos, conteos, duplicados, tipos, getters variables y que no se lea el archivo excesivo ni el FIFO.
- [x] Pasaron `tcr npm run test:native-lua`, `npm run typecheck`, `tcr npm run site:native` y `tcr npm run test:native-page`; la revisión adversarial aprobó y `git diff --check` no detectó problemas.
- El trabajo sigue local: no hacer commit/push, no ejecutar `publish:native` ni modificar `gh-pages` sin petición explícita; `gh-pages` continúa en `227d895`.
- Alcance sin cambios: WASM/C es optativo y no es sandbox; el Worker no convierte módulos C no confiables en seguros ni ofrece paridad completa con Node.

## Continuación: proyectos Lua, demo y distribución (2026-12-09)

- El usuario pidió completar las ambiciones nativas paso a paso. Se amplió `runNativeLua`/`runWasmLua` con manifiestos de archivos de proyecto, montados en `/project`; `require`, `loadfile`, `dofile` e IO trabajan con esas rutas. Sin la propiedad `files` se conserva el comportamiento previo; con `files: []` se restringe `package.path`.
- Límites compartidos: 256 archivos, 4 MiB por archivo y 16 MiB con módulos C; rutas POSIX relativas UTF-8 sin traversal, backslash, duplicados ni conflictos archivo/directorio. Las escrituras WASM son por chunks de 16 KiB.
- La CLI acepta `--project-root=DIR` (autodescubre `.lua`, omite `.git`/`node_modules`) y `--project-file=RUTA` para assets. El lector ancla el root por descriptor, rechaza symlinks/FIFO, limita 8.192 entradas, 1.024 directorios y 32 niveles.
- `native/demo.html` es el playground opcional emitido solo por `site:native`; no modifica las tres páginas Lua ni el bundle. `npm run native:package` genera en `dist/` un tarball local ESM con Node/browser, CLI, ambos WASM y licencias; local install/test no necesita Docker. `release-native-lua.yml` está preparado para adjuntar paquete+SHA a Releases estables versionadas; no se publicó a npm.
- Verificación local: `npm run test:native-lua` (13 VM, 16 Worker y CLI/límites); `npm run site:native`; `node scripts/build-native-package.mjs --skip-build && node scripts/test-native-package.mjs`; `npm run test:native-page` (15); `CDP_PORT=9231 npm run test:native-package-page`; `npm run check:rapida`; `npm run typecheck`; `LUA_BIN=/usr/bin/lua5.4 npm run check` (código 0). `git diff --check` y `node --check` pasaron.
- `npm run check` sin `LUA_BIN` falló inicialmente porque el path por defecto `/data/home/.cache/lua/lua-5.4.7/src/lua` no existe; no fue regresión y el mismo check completo pasó con `/usr/bin/lua5.4`.
- En esta continuación se corrigió el escaneo de proyectos para recorrer directorios incrementalmente con `opendirSync` (`bufferSize: 1`); la prueba CLI detecta `readdirSync` y supera el límite con 8.193 entradas. La segunda revisión crítica no encontró otros fallos confirmados; `npm run test:native-lua` pasó.
- En ese momento seguían pendientes la publicación real de `site:native` y la Release versionada; el follow-up explícito del 2026-12-09 las completó. El cierre más reciente se documenta abajo.

## Cierre de publicación y Release (2026-12-09)

- El cambio de CI quedó en `f3fadf6e500177aeb39f18e135dbc360b83b81cf` (`ci: migrar GitHub Actions a Node 24`), enviado a `main` después de `a1dcb24` y `185972f`. Se fijó `comprobaciones.yml` a `ubuntu-24.04` tras fallar `ubuntu-latest` al no disponer del ejecutable `lua5.4`; `comprobaciones` (`48430680081`) y navegador/matriz Node 22.18/24 (`48430680050`) pasaron completos en ese commit.
- La demo nativa está publicada en <https://leonisaurov.github.io/seis-tonos/native-lua/demo.html>; la demo y `lua-web.wasm` respondieron HTTP 200 (`application/wasm` para WASM). `gh-pages` está en `fe2e532e019101df546b3ccc7faf4826f0b7d5d2`.
- Release estable `v1.0.0`: <https://github.com/Leonisaurov/seis-tonos/releases/tag/v1.0.0>, apuntando al commit `a1dcb24`. El workflow `48429030262` pasó build y upload; publicó `seis-tonos-native-lua-1.0.0.tgz` y su `.sha256`. Se descargaron ambos assets, `sha256sum -c` pasó y el tarball contiene los artefactos Node/browser y WASM esperados.
- Los workflows usan ahora `checkout@v7`, `setup-node@v7`, `pnpm/action-setup@v6`, `upload-artifact@v7` y `download-artifact@v8`; el run `48430680050` verificó upload→download en Node 22.18 y 24, y ambos workflows pasaron sin avisos de Node 20. El evento de Release no se repitió tras esta actualización de Actions; su pareja de artefactos sí pasó el round-trip en CI de navegador.