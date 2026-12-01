# Project notes

freecode reads this file before every change. Add anything it should always remember about this project.

## Qué es

Página de los seis tonos del cantonés, escrita entera en Lua. Un intérprete en
`src/` ejecuta `lua/page.lua` en el servidor; el navegador no recibe JavaScript.

## Cosas que hay que recordar

- Tras editar cualquier `.lua`: `node scripts/embed-lua.mjs` (regenera
  `src/luaSources.ts`, que es el texto que usa el Worker).
- `node scripts/check-lua.mjs` valida el HTML: sin `<script>`, seis filas de
  tono y doce contornos (gráfico de escritorio y de móvil).
- Los WAV de `public/audio/` los produce `node scripts/build-audio.mjs`; no se
  sintetizan en cada petición porque eso tardaba 5 s y el Worker devolvía 502.
- El intérprete es Lua 5.4 completo (trece librerías, `goto`, `<const>`,
  `<close>`, corrutinas que suspenden a través de `pcall`). Los enteros son
  `bigint` y los flotantes `number`; las cadenas son bytes UTF-8.
- Las pruebas diferenciales son `node scripts/test-lua.mjs` (133 casos contra
  el Lua 5.4 oficial). Hoy pasan todos.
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
- `node scripts/audit.mjs` mide la página en un Chromium real por CDP
  (desbordes, recortes, contraste AA) en cuatro anchos. Necesita un navegador
  arrancado a mano en el puerto 9222; no usa Playwright.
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

## Cosas que se rompen al reiniciar el entorno

- El remote `origin` desaparece: `git remote add origin
  https://github.com/Leonisaurov/seis-tonos.git`.
- Los WAV grandes se pierden del árbol de trabajo: `node scripts/build-audio.mjs`
  los regenera todos (unos 5 min). Lánzalo en `tmux`, no con `&`.
- El binario de Lua se pierde: `cd ~/.cache/lua/lua-5.4.7 && make linux`
  (la variante `linux-readline` falla en esta imagen).
- Chromium: arrancarlo en tmux en el puerto 9231 y usar `CDP_PORT=9231`.
- El shell corta a los 90 s: las pruebas de sonido largas van en tmux con el
  resultado a un archivo.
