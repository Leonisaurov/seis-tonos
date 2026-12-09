---
sessionId: session-261207-004944-jlcc
---

# Requirements

## Estado final — COMPLETADO (2026-12-09)

- Los cuatro pasos de entrega están implementados y verificados; se cumplen los criterios de suspensión/reanudación, propagación de errores Lua, cancelación tardía y compatibilidad de callbacks sincrónicos y de `coroutine`.
- Pasaron `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`, `tcr npm run typecheck`, `tcr npm run site:js`, Chromium `check-client` 13/13 y `test:async-page` 16/16. El paquete mide 209 280 bytes crudos / 54 675 gzip, bajo los topes de 212 000 / 55 173.
- No queda trabajo funcional pendiente de este plan. La meta de 200 000 bytes es aspiracional y no bloquea la entrega; el `Worker` y el playground siguen fuera de alcance.

### Objetivo
Hacer que Lua pueda esperar operaciones asíncronas del navegador con código secuencial y manejo idiomático de errores, sin convertir las `Promise` de JavaScript en valores Lua visibles ni alterar la semántica estándar de `coroutine`.

### Alcance incluido
- Añadir tareas Lua administradas por el host: iniciar una tarea, esperar una operación futura, consultar su estado y cancelarla.
- Exponer `fetch` y lectura asíncrona de archivos como operaciones awaitable; mantener la lectura síncrona de `io.open` y la forma callback existente de `io.openAsync`.
- Permitir `await` en funciones lanzadas como tareas y en manejadores de eventos/temporizadores del navegador cuando el emisor detecte que pueden suspenderse.
- Entregar errores de operaciones rechazadas al código Lua para que pueda manejarlos con `pcall`; ejecutar y limpiar cierres `<close>` al cancelar o fallar.
- Renovar los presupuestos de tiempo/pasos al reanudar cada tarea y conservar el contador acumulado `H.steps`.

### Criterios de aceptación
Un programa puede escribir, en orden secuencial, una solicitud y el procesamiento de su respuesta, suspenderse mientras la operación está pendiente y continuar al resolverse sin bloquear la página. Los fallos son observables en Lua; las cancelaciones tardías no reanudan tareas muertas; los manejadores sincrónicos actuales siguen funcionando sin cambios.

### Fuera de alcance
- Playground, editor o REPL integrado; queda para otro plan.
- Hacer que `io.open` síncrono espere una red, incorporar módulos C o cargar Lua dinámicamente en el navegador.
- Prometer paridad con todas las API de escritorio Lua o acceso a capacidades que el navegador no ofrece.

### Restricciones
El `fetch` de navegador respeta CORS y la política de capacidades configurada por el host. Se conserva `TOPE_BYTES = 212_000` para el paquete: no se aumentará el límite como sustituto de optimizar el código.

# Technical Design

### Contexto técnico al preparar el plan
- `src/luaValues.ts` modela `LuaThread` con un generador reanudable. `src/luaLibs.ts` implementa `coroutine.resume`/`yield` y `resumeThread`; esos valores cedidos pertenecen a la API estándar y no deben confundirse con una espera de host.
- `src/luaHost.ts` contiene valores, llamadas, presupuestos y fuentes asíncronas de archivos. `io.openAsync` ejecuta hoy un callback al finalizar; `callAll`/`runSync` no aceptan una cesión sin consumidor.
- `src/emitYield.ts` calcula la propagación transitiva de `yield`; `src/emit.ts` emite generadores sólo para las funciones que pueden ceder, manteniendo funciones ordinarias rápidas.
- `src/domLib.ts` despacha `dom.on`, `dom.ready` y `timer.after`/`every`/`frame` con llamadas sincrónicas. `src/boot.ts` instala el host del navegador.
- `scripts/build-client.mjs` empaqueta `LuaHost`, `domLib.ts` y `boot.ts`, pero excluye `parser.ts` e `interp.ts`; las pruebas del intérprete siguen disponibles en Node. El artefacto medía aproximadamente 209,8 KB frente al tope de 212 KB.

### Decisión de arquitectura
Usar un scheduler de tareas propiedad de `LuaHost`, basado en los `LuaThread` existentes. Es el mejor ajuste porque permite suspender y reanudar una pila Lua completa, centraliza límites, cancelación y errores, y no obliga a los programas a encadenar callbacks. La reanudación manual sigue disponible para las coroutines estándar; no se reemplaza `coroutine.resume` por una variante web.

El scheduler reconocerá una señal interna y tipada de espera —distinta de los valores de `coroutine.yield`—. Las operaciones asíncronas entregarán un `Future` opaco como `userdata`, no una `Promise` cruda. Al resolverse, el scheduler reanuda el generador con valores Lua; al rechazarse, inyecta un error Lua por la pila para que `pcall` y los cierres actúen normalmente. El estado de tarea se mantendrá separado de los estados estándar de `LuaThread`.

### Contrato Lua propuesto
```lua
task.spawn(function()
  local response = task.await(web.fetch(url))
  local body = task.await(response:text())
  print(body)
end)
```
- `task.spawn(fn, ...)` inicia una tarea gestionada y devuelve un handle opaco; `task.await(future)` sólo se permite dentro de una tarea gestionada.
- El handle permite consultar estado y cancelar; la finalización y los fallos quedan observables. Cancelar ejecuta el cierre de la coroutine; si la operación admite abortar, el host lo solicita y descarta cualquier resolución tardía.
- `web.fetch(url, options)` usa un adaptador configurable del host y devuelve un `Future` cuyo resultado es una respuesta opaca. `response:text()` y la lectura de bytes devuelven `Future`; una respuesta HTTP no exitosa sigue siendo una respuesta, mientras que un fallo de red rechaza la espera.
- `io.openAsync(path, mode)` podrá producir un `Future` cuando se use sin callback; la forma callback actual sigue siendo compatible. `io.open` continúa siendo síncrono y nunca inicia una petición implícita.
- Las funciones marcadas por el análisis como capaces de usar `task.await` se ejecutarán como tareas en callbacks de DOM, readiness y temporizadores; los callbacks ordinarios conservan la ruta sincrónica. Las llamadas directas a `coroutine.yield` no se reinterpretan como esperas de promesas.

### Flujo
```mermaid
graph LR
  L[Lua source] --> E[emitYield and emit]
  E --> G[Generated Lua generators]
  G --> S[LuaHost task scheduler]
  S --> F[Future userdata]
  F --> B[Browser fetch or async IO]
  B --> S
  S --> G
  D[DOM and timer callbacks] --> S
```
`emitYield` propagará la capacidad de espera hasta las funciones llamadoras, y `emit.ts` conservará su optimización de funciones no cedentes. El scheduler también será el límite de ejecución para tareas iniciadas desde `task.spawn` o callbacks del navegador.

### Componentes y archivos
- `src/luaHost.ts`, `src/luaValues.ts`, `src/luaLibs.ts`: modelo interno `Future`, estado/ejecución de tareas, límites, cancelación y API Lua.
- `src/emitYield.ts`, `src/emit.ts`: reconocer `task.await`, propagar su capacidad y marcar funciones aptas para ejecución gestionada.
- `src/domLib.ts`, `src/boot.ts`: adaptadores de `fetch`, callbacks de DOM y temporizadores; respetar inyección de capacidades y errores de consola.
- `scripts/test-vfs.mjs`, `scripts/test-dom.mjs`, `scripts/lua-cases.mjs` y una prueba CDP específica: cubrir ambas implementaciones y el navegador real. Actualizar `README.md` y `AGENTS.md` con contratos y restricciones.

### Riesgos y mitigaciones
- Una tarea bloquea el hilo principal hasta su siguiente suspensión: aplicar los límites existentes por tramo y medir pasos, no presentar `await` como paralelismo.
- La inyección de rechazos y la cancelación pueden afectar `pcall`, `__close` y trazas: cubrirlos antes de ampliar adaptadores y mantener `coroutine.resume` diferencialmente compatible.
- El presupuesto del bundle deja poco margen: medir cada integración, optimizar antes de valorar cualquier cambio al tope.

# Testing

### Validación
- Pruebas deterministas con Promises/fetchers controlados: resolución, rechazo, múltiples tareas, orden de reanudación, cancelación, resolución tardía y callbacks que fallan.
- Ejecutar los mismos casos compatibles tanto en `Interpreter` como en JavaScript traducido; usar `scripts/lua-cases.mjs` y las suites existentes para asegurar que la semántica estándar de `coroutine`, `pcall`, `goto` y `<close>` no regresa.
- Probar espera transitiva a través de funciones, alias de `task.await`, rechazo capturado por `pcall`, cierres durante fallo/cancelación y consumo de presupuestos por reanudación.
- Probar callbacks sincrónicos y awaitables de DOM, readiness y temporizadores; verificar que el callback legado de `io.openAsync` mantiene su contrato.
- Añadir una prueba de Chromium/CDP con una operación de red local controlada: verificar suspensión y reanudación, callback awaitable, error y cancelación. No sustituir esta prueba por el DOM de juguete.
- Cerrar con `npm run check`, `npm run typecheck`, `npm run test:vfs`, `npm run test:page`, `npm run site:js` y `git diff --check`; confirmar que el bundle queda bajo 212 000 bytes.

# Delivery Steps

### ✓ Step 1: Crear el núcleo de tareas administradas en LuaHost
`LuaHost` puede iniciar una tarea Lua, suspenderla en una operación futura y reanudarla con estado y presupuesto independientes.
- Definir una señal interna de espera separada de los valores que devuelve `coroutine.yield`, y representar operaciones futuras como `userdata` opaco.
- Añadir el estado del scheduler y la API base `task.spawn`, `task.await`, consulta de estado y cancelación, sin cambiar `coroutine.resume` para coroutines normales.
- Inyectar valores de éxito y errores Lua al reanudar; conservar `pcall`, `__close`, trazas y presupuestos por ejecución.
- Añadir pruebas deterministas del ciclo de vida, errores, cancelación y carreras tardías en `scripts/test-vfs.mjs` o una suite específica.

### ✓ Step 2: Propagar await en el emisor y las fronteras de ejecución
El código Lua traducido propaga `task.await` por las funciones llamadoras y puede ejecutar esas funciones en tareas gestionadas.
- Extender `src/emitYield.ts` para reconocer llamadas directas y aliases de `task.await`, y distinguirlas de `coroutine.yield`.
- Actualizar `src/emit.ts` para emitir generadores y metadatos de tarea sólo donde se requieren; mantener la ruta rápida para funciones no cedentes.
- En `src/luaHost.ts` y `src/luaLibs.ts`, integrar la invocación de callbacks aptos como tareas sin cambiar la ruta de callbacks ordinarios.
- Agregar casos de ambos motores para espera transitiva, `pcall`, cierres, llamadas anidadas y compatibilidad de `coroutine.resume`.

### ✓ Step 3: Conectar operaciones web, archivos y callbacks de navegador
Las tareas pueden esperar `fetch`, archivos remotos y callbacks del navegador sin cambiar las APIs síncronas existentes.
- Añadir `web.fetch` y adaptadores awaitables para respuesta/texto/bytes en `src/domLib.ts` y su configuración en `src/boot.ts`/`src/luaHost.ts`.
- Hacer que `io.openAsync` ofrezca un `Future` si no recibe callback y preservar el contrato callback actual; dejar `io.open` estrictamente síncrono.
- Enrutar callbacks taskables de `dom.on`, `dom.ready` y temporizadores por el scheduler, manteniendo sincrónicos los callbacks comunes.
- Verificar CORS, errores HTTP/red, políticas del host, cancelación disponible y límites por reanudación con adaptadores simulados y pruebas de `scripts/test-dom.mjs`.

### ✓ Step 4: Validar en Chromium y documentar el contrato
La API asíncrona queda comprobada en Chromium real, documentada y dentro de los presupuestos del proyecto.
- Incorporar una prueba CDP específica que use una respuesta local controlada y revise suspensión, reanudación, eventos, errores y cancelación.
- Ejecutar las suites indicadas en `Testing`, además de `npm run site:js`, y revisar el tamaño del artefacto; optimizar si supera el tope vigente, sin elevarlo como primer recurso.
- Actualizar `README.md`, `AGENTS.md` y, si corresponde, `MEJORAS.md` con ejemplos Lua, límites de navegador, compatibilidad del callback antiguo y resultados verificados.