# Scripts de investigación

Sondas manuales de investigación para **decidir** cómo funciona el guqin; no
forman parte del build ni de las suites, y no se ejecutan en CI. Se conservan
como evidencia histórica y para repetir mediciones si cambia el navegador.

Cada uno necesita un Chromium con `--remote-debugging-port=9231` (ver
`AGENTS.md`), salvo los `probe-*` que levantan el suyo.

## Los cuatro `probe-*`: investigación histórica de audio sin JavaScript

Estas sondas compararon formas de reproducir WAV sin JavaScript. Esa solución
histórica con enlaces y `<iframe>` se retiró: hoy el guqin usa 98 botones HTML y
`sound.play` cuando el paquete está activo; sin él, los botones quedan `disabled`.
El sitio actual no contiene `<iframe>`.

| Script | Pregunta que responde |
| --- | --- |
| `probe-audio-baseline.mjs` | ¿Este Chromium reproduce audio y avanza `currentTime`? Es el control: si aquí no suena, los demás resultados no valen. |
| `probe-native-audio.mjs` | ¿Se puede disparar audio con un clic sin JS? Compara `<audio>` dentro de `<a>`, `:target` con `autoplay`, `iframe` con `autoplay` y varios enlaces a varios marcos. |
| `probe-wav-navigation.mjs` | ¿Suena un `iframe` que navega directo a un `.wav`? Es el mecanismo que quedó. |
| `probe-wav-sound.mjs` | ¿Suena **de verdad** (no sólo navega)? Captura la salida de audio del navegador con `ffmpeg` y mide si aparece sonido en el clic. |

Conclusión de aquella prueba, ya superada por el diseño actual: navegar un
`iframe` al WAV permitía reproducirlo sin JS. Las sondas explican ese diseño
anterior, no describen el HTML vigente.

## Las dos capturas: mirar lo que no se puede medir

| Script | Qué produce |
| --- | --- |
| `shoot.mjs` | Capturas de una página con CDP, para revisar a ojo lo que la auditoría mide. |
| `shoot-qin.mjs` | El guqin en sus dos maquetas y en claro/oscuro, más la sección de escucha. |

Escriben en `artifacts/` (ignorado). No se usan para aprobar cambios: las
comprobaciones reales son `check-qin.mjs`, `check-client.mjs` y `audit.mjs`, que
miden cajas y sonido sin depender de una imagen.
