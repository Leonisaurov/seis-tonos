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
- Las pruebas diferenciales son `node scripts/test-lua.mjs` (132 casos contra
  el Lua 5.4 oficial). Hoy pasan todos.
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
