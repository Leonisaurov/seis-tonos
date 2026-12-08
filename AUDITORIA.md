# Auditoría de mejoras — Seis tonos (segunda pasada)

Documento de solo lectura del **2026-12-05**, sobre el árbol de trabajo actual
(`main`, con el lote de mejoras de `MEJORAS.md` **sin commitear**). No se ha
cambiado nada de código: esto es un inventario para decidir qué tocar.

A diferencia de `MEJORAS.md` (que ya implementó A1–A4, B1–B6, B9, C1–C6 y las
fuentes), esta pasada busca lo que **sigue roto** o lo que **nunca estuvo
cubierto**. Cada hallazgo trae la línea exacta, la reproducción y lo que se
observó en un Chromium real por CDP.

## Cómo se comprobó

| Comprobación | Resultado |
| --- | --- |
| `npm run check` | verde (Lua, JS, jsrt, j2l, DOM, HTML) |
| `npm run typecheck` | 0 errores (`strict: true`) |
| `check-client.mjs` (Chromium real) | **12/12** en verde |
| `audit.mjs` (3 páginas × 2 temas × 4 anchos) | **0** problemas de maquetación |
| Sondas CDP puntuales (audio, iframes, foco, scroll) | ver cada hallazgo |
| Sitio publicado (`leonisaurov.github.io/seis-tonos/`) | descargado y comparado |

La interacción táctil se comprobó mediante emulación del navegador; ningún hallazgo
de esta auditoría depende de validar hardware móvil.

## Resumen priorizado

| # | Hallazgo | Área | Impacto | Esfuerzo |
| --- | --- | --- | --- | --- |
| **N1** | Tocar una cuerda suena **dos veces** (JS + navegación del `<iframe>`) | funcional/audio | **alto** | S |
| **N2** | En el juego, clicar una nota navega su iframe: suena doble | funcional/audio | **alto** | S |
| **N3** | El juego toca **siempre el punto 4**: 20 de 39 notas pierden su timbre (y su leve afinación) | contenido/audio | medio | S |
| **N4** | Partitura y juego corren a la vez: la partitura te arrastra el scroll y roba el foco | UX | medio | S |
| **N5** | El índice publicado dice «está apagado el JavaScript» y el sitio **sí** lo sirve | contenido | alto | S |
| **N6** | `audit.mjs` lee mal `color(srgb …)` y no audita fichas, títulos ni botones | pruebas | medio | M |
| **N7** | README describe `src/luaSources.ts` como necesario; está borrado y nada lo importa | documentación | medio | S |
| **N8** | Cifras desfasadas: `test:dom` 15/15→**17/17**, `test:page` 11→**12**, comentarios «dos páginas» | documentación | bajo | S |
| **N9** | Chino mezclando simplificado y tradicional en la misma página | contenido | bajo | S |
| **N10** | `og:image` del guqin es el gráfico de tonos y el `alt` lo admite | SEO/social | bajo | M |
| **N11** | Los activos nuevos (`favicon.svg`, `fonts/`, `tsconfig.json`) siguen sin commitear: un commit parcial rompe CI | proceso | alto* | S |
| **N12** | `serve.mjs` puede tumbar el proceso con un `%` mal formado | robustez (dev) | bajo | S |

Leyenda de esfuerzo: **S** < 1 h, **M** medio día, **L** más de un día.

\* N11 es de proceso: el árbol actual está verde, pero un commit que separe los
archivos modificados de los nuevos rompe CI.

---

## 1. Corrección funcional

### N1 — Tocar una cuerda suena dos veces

**Dónde.** `client/barrido.lua:51-69`.

```lua
local function soltar()      -- línea 51
  tocando = false
  ultima = nil
end
dom.on(dom.body(), "pointerup", soltar)          -- línea 56: limpia `tocando`
dom.on(dom.body(), "click", function(ev)         -- línea 65
  if not tocando then return end                 -- línea 66: NUNCA es true aquí
  if destino and destino:closest(".qin-hit") then ev:prevent() end
end)
```

El orden real de un toque es `pointerdown → pointerup → click`. `pointerup`
deja `tocando = false` antes de que llegue `click`, así que la guarda de la
línea 66 **siempre** sale temprano y el clic **nunca** se anula. El `ev:prevent()`
del `pointerdown` (línea 40) no cancela la navegación del enlace: eso lo decide
`click`.

Cada `.qin-hit` es un `<a href="audio/qin-S-P.wav" target="qin-S-P">` (ver
`lua/qin.lua`). Tocar una cuerda hace **las dos cosas**:

1. `client/barrido.lua` reproduce el WAV en la pila de `Audio` (`sound.play`);
2. el clic navega el `<iframe>` oculto al mismo WAV y **el navegador lo
   reproduce también**.

**Observado** (Chromium, 1280 px y 390 px, clic real y toque real):

```
MOUSE {"js":["qin-1-4.wav"], "iframe":{"t":0.52,"paused":false}}
TOUCH {"js":["qin-1-4.wav"], "iframe":{"t":0.60,"paused":false}}
```

Dos reproductores con el mismo WAV a la vez: se oye más fuerte y con un eco de
milisegundos. En un **barrido** (arrastrar de una cuerda a otra) el `click` cae en
el ancestro común (`.qin`), no en una `.qin-hit`, así que el doble sonido es del
caso más común: **pulsar una cuerda**.

**Por qué ninguna prueba lo caza.** `check-client` mide `sound.playing()` (la
pila de JS) y `.qin-hit.sonando`; el `<iframe>` no aparece en ninguna de las dos.
El comentario de `client/barrido.lua:64-65` dice justo lo contrario de lo que
ocurre.

**Arreglo probable.** Diferir un `prevent` al `click` real: no limpiar `tocando`
en `pointerup`, o guardar un `ultimaTocada` y anular el `click` si su `target` es
la misma zona; o marcar el enlace para que no navegue mientras haya JS. Añadir a
`check-client` una comprobación de que el iframe de la cuerda tocada **no**
navega.

### N2 — En el juego, clicar una nota navega su iframe

**Dónde.** `lua/ritmo.lua:62` (cada nota es un enlace a un marco) y
`client/ritmo.lua:520-527`.

```lua
-- lua/ritmo.lua:62
'<a class="rn …" href="audio/qin-%d-4.wav" target="qin-%d-4" …>'
```

```lua
-- client/ritmo.lua:520
dom.on(dom.body(), "pointerdown", function(ev)
  if not vivo then return end
  …
  golpear(n)
  ev:prevent()          -- anula el `pointerdown`, NO la navegación del `click`
end)
```

`golpear` reproduce el WAV (`sound.play`), pero el `click` que viene después
sigue navegando el `<iframe>` de esa nota. **Observado** (partida viva, clic con
ratón sobre una nota que cae):

```
{"js":["qin-2-4.wav"], "nav":["qin-2-4"]}
```

Suena doble y deja un `<video>` reproduciendo dentro del marco. En táctil el mismo
toque **no** navega (`nav:[]`), así que el doble sonido es del ratón; aun así, la
guarda (`ev:prevent()` sobre `pointerdown`) es la misma equivocada que N1: anular
`pointerdown` no anula el `click` que dispara la navegación.

**Arreglo probable.** Que la nota no sea un enlace mientras hay partida
(`pointer-events: none` en `.rcaja.juego .rn`, que además ya no necesita
navegar), o anular el `click` igual que se anula el `pointerdown`. Así se
conserva que **sin** JS la nota siga sonando al pulsarla.

### N3 — El juego toca siempre el punto 4

**Dónde.** `lua/ritmo.lua:62` fija `href="audio/qin-%d-4.wav"` y
`client/ritmo.lua:187,213,237` reproduce siempre `"audio/qin-" .. c .. "-4.wav"`.
Las notas de la partitura **sí** llevan punto: `lua/partitura.lua:51-77` tiene 39
notas, de las cuales **20 usan un punto distinto de 4** (`{ s = 7, p = 5 }`,
`{ s = 3, p = 3 }`, `{ s = 2, p = 2 }`…).

En `audio.string(str, spot)` el punto cambia el **timbre** (`bright`, `aBright`,
`aDark`, `pos`, `body`, `lua/audio.lua:575-590`) y, sólo un poco, la afinación
(`lift = 1 + 0.012 * (spotRatio - 0.5)`, `:576`). Por eso el juego no suena igual
que la partitura que dice estar tocando: aplana todas las notas al punto 4 y pierde
el color de las 20 que el compositor puso en otro punto. El tablero además sólo
guarda `data-c` (cuerda), no el punto.

**Arreglo probable.** Emitir `data-p` en `lua/ritmo.lua` con `nota.p or 4`, usarlo
en `href`/`target` y en las tres llamadas de `client/ritmo.lua` (fallar, acertar,
pulsación en vacío — en vacío puede seguir siendo el punto del centro de esa
cuerda). Añadir a `test-dom` que la nota con `data-p = 5` reproduce
`qin-7-5.wav`.

### N4 — Partitura y juego a la vez

**Dónde.** `client/partitura.lua` (foco + `scroll` por nota) y `client/ritmo.lua`
(partida). Comparten `sound` y no se coordinan: arrancar una no para la otra.

**Observado** (empezar «Sonar» y luego «Empezar»):

```
antes    {"pplay":"Parar","rplay":"Parar"}          -- dos modos vivos
3,5 s    {"y":7740,"focus":"sn n6 o6",               -- la partitura te arrastra
          "pplay":"Parar","rplay":"Parar"}
```

`scrollY` pasó de **5247 a 7740** en 3,5 s: `partitura.lua:55` hace `nota:scroll()`
en cada nota y saca el tablero de la pantalla, mientras el foco salta a las
notas de la partitura. Dos «Transport» a la vez confunden y gastan audio.

**Arreglo probable.** Una pequeña exclusión mutua: al empezar la partida,
`parar()` la partitura y viceversa (basta un par de llamadas compartidas, o una
variable de módulo en `lua/client.lua`). Añadir caso a `check-client`.

---

## 2. Contenido y publicación

### N5 — El índice publicado dice que el JavaScript está apagado, y no lo está

**Dónde.** `lua/indice.lua:133`:

> «…pero **está apagado en el sitio publicado** y es opcional…»

**Observado** en el sitio real (`curl https://leonisaurov.github.io/seis-tonos/`):

```
<script src="lua/page.js?v=4577b6a322" defer>
… «está apagado en el sitio publicado» …
```

`npm run publish` publica **con** JS por defecto (`publish-pages.mjs`, `conJs`
true). La frase es falsa en la página que está en línea y contradice al README
(«la versión publicada lleva el JS traducido»). Es una página que presume de
honestidad y dice lo contrario de lo que sirve.

**Arreglo probable.** Decir lo real: «la versión publicada lleva el JS traducido;
la estática es idéntica salvo los seis puntos que preguntan si está activo».
Revisar también «De momento, dos páginas» (`lua/indice.lua:64`): hay tres.

### N10 — `og:image` del guqin describe otra imagen

`lua/pagina-guqin.lua:300` pasa `imagenAlt = "Gráfico con los seis contornos de
tono del cantonés, la imagen que abre el sitio de Seis tonos."` Es la **única**
`og.png` (1200×630 del gráfico de tonos) compartida por las tres páginas, y el
`alt` lo admite. Quien comparte `guqin.html` ve los contornos del cantonés con un
texto que dice que son los contornos del cantonés. `build-og.mjs` ya sabe recortar
por geometría: falta una imagen (o al menos un `alt` honesto) por página.

### N9 — Chino mezclando simplificado y tradicional

En la misma página del guqin:

- `lua/pagina-guqin.lua:169` — `减字` (simplificado) frente a `減字` (tradicional)
  en el resto (`:132`, `:201`, `:302`…).
- `lua/pagina-guqin.lua:201` — `钟子期` (simplificado) junto a `伯牙`, `知音`,
  `《流水》` en tradicional.

No rompe nada, pero el sitio se presenta como material de chino clásico y mezcla
grafías. Elegir una convención (tradicional ya domina) y aplicarla.

---

## 3. Pruebas y herramientas

### N6 — La auditoría de contraste mide mal y mira poco

**Dónde.** `scripts/audit.mjs:122-141`.

```js
const parse = (c) => (c.match(/[\d.]+/g) || []).map(Number);   // 122
const lum = (rgb) => { const [r,g,b] = rgb.slice(0,3).map(v => { const s = v/255; … })… };
```

Dos problemas:

1. **`color(srgb r g b)` se parsea mal.** `parse` devuelve los canales 0–1
   (`[0.15, 0.25, 0.32]`) pero `lum` los divide entre 255 como si fueran 0–255.
   Para un color real de ficha (`color(srgb 0.154824 0.253647 0.326118)`) la
   luminancia sale **0.0001** en vez de ~0.02. Hoy es **latente**: los elementos
   que el selector sí mira usan `rgb(...)` y se miden bien; pero los `--pN` del
   juego salen de `color-mix(...)` y `color(srgb …)`, así que en cuanto se amplíe
   el selector (o cambie un color base a `color-mix`) las cuentas serán falsas sin
   avisar.
2. **Sólo audita `p, li, .tone-meta, .audio-note, .listen-note, .hold-top span`**
   contra el fondo del `body`. No mira `h1/h2/h3`, ni `.rn` (fichas), ni botones
   (`.pplay`, `.rplay`), ni enlaces de navegación. Las fichas del juego — justo lo
   delicado en oscuro según AGENTS — no se miden de verdad.

Comprobado aparte (convirtiendo bien `color(srgb …)` a 0–255): las fichas del
juego en claro dan **4,57:1** en el peor caso (`rn-6`), apenas por encima del
mínimo (AGENTS habla de 4,55:1). Funciona, pero con tan poco margen que un
cambio de color lo tumba y la prueba actual **no lo detectaría**.

**Arreglo probable.** Convertir `color(srgb r g b)` a 0–255 (o usar
`ctx.getImageData`/`color()` con un canvas), ampliar el selector a títulos,
botones y `.rn`, y componer el fondo con `color-mix` resuelto comprobando el
píxel real. Es el mismo trabajo que ya hace `audit.mjs`, sólo con la conversión
correcta.

### N8 — Cifras y comentarios desfasados

- `AGENTS.md:67` dice `test:dom` **15/15**; la corrida real imprime
  **17/17** (37 548 pasos).
- `AGENTS.md:69` dice `test:page` **11 pruebas**; `check-client` ejecuta **12**
  (`grep -c "^  ✓"` sobre la salida).
- `scripts/check-lua.mjs:192,227` dice que `og:image` se comprueba en «las dos
  páginas» cuando hay tres (las recorre todas), y `:473` compara «las dos
  páginas» para los dos modos de **una** página.

### N7 — README describe un archivo que ya no se commitea

`README.md:71-74`:

> «`src/luaSources.ts` es un archivo **generado** que copia el texto de
> `lua/*.lua` para que esos scripts corran sin sistema de archivos; si editas un
> `.lua`, vuelve a ejecutar `npm run embed`.»

Pero:

- está marcado como **borrado** en el índice (`git status: D src/luaSources.ts`) y
  en `.gitignore`;
- **ningún** script de build lo importa: `build-site.mjs` y `check-lua.mjs` leen
  `lua/` del disco;
- aun así, `npm run build`, `npm run site:js` y `npm run embed` lo **regeneran**
  (394 KB) en cada corrida.

O sea: se produce un archivo grande que nadie consume y el README lo presenta como
necesario. Hay que decidir: **o se usa de verdad** (que `build-site`/`check-lua`
lean de ahí y dejen de tocar el disco) **o se quita del todo** (borrar
`scripts/embed-lua.mjs`, sus entradas en `package.json`, la referencia en
`build-client.mjs` y este párrafo). Ahora mismo es lo peor de los dos mundos.

---

## 4. Proceso y robustez

### N11 — El lote de mejoras está sin commitear: un commit parcial rompe el verde

`git status` mezcla cambios **modificados** (workflows, `check-lua.mjs`,
`build-site.mjs`, `package.json`…) con activos **no rastreados o borrados**
justo de lo que esos cambios ahora exigen:

```
 M .github/workflows/comprobaciones.yml   (añade el paso de tsc)
 M scripts/check-lua.mjs                  (exige favicon y fuentes)
 M scripts/build-site.mjs                 (copia favicon, robots, sitemap)
?? public/favicon.svg
?? public/fonts/
?? tsconfig.json
D  src/luaSources.ts
```

Si se commitean los `M` **sin** los `??`, el árbol commiteado se contradice:
`check-lua.mjs` pedirá `public/favicon.svg` y las dos WOFF2 que no existen, el
workflow llamará a `tsc` sin `tsconfig.json`, y `build-site` copiará archivos
ausentes. O sea, es fácil dejar un commit que **pasa en local y falla en CI**. El
arreglo es un solo `git add` de los seis y verificar con un clon limpio. Revisar
también `MEJORAS.md`/`AUDITORIA.md` (documentos, no código) antes de subir.

Relacionado: el sitio **publicado** sigue siendo anterior a este lote. Comprobado
hoy, `https://leonisaurov.github.io/seis-tonos/sitemap.xml` devuelve la página de
404 de GitHub y la portada en línea **no** lleva `<link rel="canonical">`, aunque
el árbol ya los genera. Hasta que se ejecute `npm run publish`, lo que ve el
público no incluye las mejoras (y sí incluye el texto falso de N5).

### N12 — `serve.mjs` puede tumbar el proceso

`scripts/serve.mjs:36`:

```js
const url = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
```

`decodeURIComponent` lanza `URIError` con un `%` mal formado (p. ej.
`GET /%ZZ`), y la excepción no está capturada dentro del `createServer`: mata el
servidor. Es sólo el servidor de desarrollo, pero un enlace roto de otra pestaña
basta. **Arreglo:** `try/catch` → 400.

---

## 5. Lo que ya está bien (no tocar)

Para no deshacer decisiones deliberadas que esta pasada confirma:

- **Un solo `<script defer>`** en vivo, cero en estático, sin JS en línea; los dos
  modos comparados con `SOLO_CON_JS` (6 sitios). Sigue verde.
- **Presupuestos** (204 KB de bundle, 90 WAV/12 MiB, 98 zonas, 7 marcos): se
  respetan (163,0 KiB / 38,2 KiB gzip; 67 WAV / 8,7 MiB).
- **`timer.frame` + una escritura de `--reloj` por cuadro**; el tablero no escribe
  una por nota.
- **Fuentes autoalojadas**, `canonical`, `sitemap.xml`, `robots.txt`,
  `theme-color` oscuro, `<main>` + «Saltar al contenido», `lang="zh"` en todo
  `.hanzi`, `aria-live` del marcador: presentes y verificados en `site/`.
- **`<close>` aplazado** y los límites del traductor: divergencia documentada, no
  es un fallo nuevo.
- La emulación del navegador es la cobertura táctil del proyecto; no se considera
  una prueba en hardware móvil un criterio pendiente de cierre.

## 6. Orden sugerido

1. **N1 y N2** (audio doble): son los dos que un visitante nota al primer toque y
   hoy ninguna suite ve. Pocas líneas y un caso nuevo por cada uno.
2. **N5** (texto falso en la página publicada) y **N8/N7** (documentación): texto y
   precisión, baratos.
3. **N3** (altura del juego) y **N4** (partitura y juego a la vez): contenido y UX,
   con una prueba por cada uno.
4. **N6** (auditoría de contraste real), **N10** (imagen social del guqin),
   **N9** (grafías), **N12** (servidor de desarrollo).
5. **N11** antes de publicar: `git add` de los activos y commit del lote.

---

## Anexo — reproducciones

```bash
# N1: una cuerda suena en la pila de Audio Y en su iframe
# (arrancar Chromium --remote-debugging-port=9231 y serve.mjs 8123)
# clic real sobre .qin-wide .qin-hit.qs1.qp4 →
#   window.__js = ["qin-1-4.wav"], iframe qin-1-4 currentTime avanza

# N2: en partida, clic sobre una .rn visible →
#   window.__nav = ["qin-2-4"], marcador fallos 1

# N4: pulsar .pplay y luego .rplay → ambos «Parar», scrollY sube solo

# N5: curl -s https://leonisaurov.github.io/seis-tonos/ | grep 'lua/page.js'
#     curl -s https://leonisaurov.github.io/seis-tonos/ | grep 'apagado en el sitio'

# N6: el parse de audit.mjs sobre 'color(srgb 0.154824 0.253647 0.326118)'
#     da luminancia 0.0001 (incorrecto)

# N8: npm run test:dom      → 17/17
#     npm run test:page     → 12 pruebas
```

---

## Estado tras la implementación (2026-12-05, tercera pasada)

N1–N12 se cerraron en el mismo día, verificados con `npm run check`,
`tsc --noEmit`, `test:dom` 18/18, `check-client` 12/12 en Chromium real y
`audit.mjs` sin problemas en las tres páginas × dos temas × cuatro anchos.

### Hecho

- **N1** `client/barrido.lua` deja de mirar `tocando` en el `click` (que
  `pointerup` ya había apagado) y usa una marca del `pointerdown`: el clic tras un
  toque ya no navega el `<iframe>`, así que la cuerda no suena dos veces. Un
  `Enter` sin `pointerdown` sigue navegando. Caso nuevo en `test-dom`.
- **N2** Igual en el juego: el `click` sobre una `.rn` no navega su marco. Caso
  nuevo en `test-dom` con el clic comprobado.
- **N3** `lua/ritmo.lua` respeta el punto de la pieza (`nota.p or 4`) y
  `client/ritmo.lua` suena el `href` de cada ficha: 20 de 39 notas recuperan su
  timbre. Comprobado con las claves de punto en el DOM generado y en `test-dom`.
- **N4** Partitura y juego se paran mutuamente al empezar; caso nuevo con los dos
  programas cargados.
- **N5** La portada dice la verdad: el sitio publicado sirve el paquete y la
  variante estática es la misma página salvo los seis sitios de `SOLO_CON_JS`.
- **N6** `audit.mjs` interpreta `color(srgb …)` (0–1, no 0–255), compone el color
  sobre el fondo real de cada elemento y audita fichas, títulos, botones y notas;
  0 problemas reales.
- **N7** `embed-lua.mjs` y `src/luaSources.ts` se retiraron: script, entradas npm,
  paso de publicación y de CI, `FORBIDDEN` y docs. Los builds leen `lua/` del disco.
- **N8** README y AGENTS.md al día (18/18 de DOM, ~167 KiB / ~38,4 KiB gzip, sin
  `embed`).
- **N9** Grafías unificadas en tradicional: 減字, 鍾子期, 廣陵散, 陽關三疊, 瀟湘水雲,
  正調, 南風, 五知齋琴譜, 漢字.
- **N10** Una tarjeta social por página (`og.png`, `og-tonos.png`, `og-guqin.png`),
  cada una elegida por geometría y verificada; `check-lua` exige tres imágenes
  distintas de 1200×630.
- **N12** `serve.mjs` responde 400 a una ruta mal formada en vez de morir.

### Abierto (a propósito)

- **N11** Publicar: el lote está en `main` pero `gh-pages` (y lo que ve el público)
  sigue siendo la versión anterior. Es un `npm run publish`, no código.
- El CSS en línea sigue como estaba (B8): medido, una hoja externa retrasa el primer
  pintado en frío, así que se queda embebido.
- **Cerrados después**: B7 (primero 7 marcos, −8 MiB y −218 ms; después se retiró el
  sonido sin JavaScript: **cero marcos**, 98 botones con `data-nota` y `sound.play`,
  `disabled` sin el paquete) y B4 (`tsc` en `strict`, 0 errores).
- La validación táctil de esta pasada se limita a emulación del navegador.
