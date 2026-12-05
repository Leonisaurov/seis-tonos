# Scripts de investigación

Herramientas de un solo uso que se usaron para **decidir** cómo funciona el
guqin; no forman parte del build ni de las suites. No se ejecutan en CI. Se
guardan porque documentan por qué el sitio hace lo que hace y porque sirven para
volver a medirlo si algo cambia.

Cada uno necesita un Chromium con `--remote-debugging-port=9231` (ver
`AGENTS.md`), salvo los `probe-*` que levantan el suyo.

## Los cuatro `probe-*`: por qué el guqin suena sin JavaScript

El instrumento no lleva ni una línea de JS para sonar cuando el paquete no está:
cada punto es un enlace `href` a su WAV con `target` a un `<iframe>` oculto. Eso
se eligió midiendo, no por intuición; estos scripts son la prueba.

| Script | Pregunta que responde |
| --- | --- |
| `probe-audio-baseline.mjs` | ¿Este Chromium reproduce audio y avanza `currentTime`? Es el control: si aquí no suena, los demás resultados no valen. |
| `probe-native-audio.mjs` | ¿Se puede disparar audio con un clic sin JS? Compara `<audio>` dentro de `<a>`, `:target` con `autoplay`, `iframe` con `autoplay` y varios enlaces a varios marcos. |
| `probe-wav-navigation.mjs` | ¿Suena un `iframe` que navega directo a un `.wav`? Es el mecanismo que quedó. |
| `probe-wav-sound.mjs` | ¿Suena **de verdad** (no sólo navega)? Captura la salida de audio del navegador con `ffmpeg` y mide si aparece sonido en el clic. |

Resultado que fijó el diseño: el `iframe` que navega al WAV es la única forma
fiable de sonar sin JS; de ahí los siete marcos (uno por cuerda) que hoy genera
`lua/qin.lua`.

## Las dos capturas: mirar lo que no se puede medir

| Script | Qué produce |
| --- | --- |
| `shoot.mjs` | Capturas de una página con CDP, para revisar a ojo lo que la auditoría mide. |
| `shoot-qin.mjs` | El guqin en sus dos maquetas y en claro/oscuro, más la sección de escucha. |

Escriben en `artifacts/` (ignorado). No se usan para aprobar cambios: las
comprobaciones reales son `check-qin.mjs`, `check-client.mjs` y `audit.mjs`, que
miden cajas y sonido sin depender de una imagen.
