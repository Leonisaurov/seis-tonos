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
- El intérprete no implementa `string.gmatch`; para evitar patrones, guarda los
  tonos como listas en `lua/data.lua` (por ejemplo `list = { 1, 3, 6 }`).
- Los colores del gráfico son `--p1` … `--p5` (grave a agudo). No existe `--p6`.
- Repositorio: https://github.com/Leonisaurov/seis-tonos (rama `main`).
