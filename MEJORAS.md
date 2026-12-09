# Auditoría de mejoras — Seis tonos

Documento iniciado el 2026-12-05 y actualizado el 2026-12-09. Empezó como un
inventario de solo lectura; después se implementaron los hallazgos y se registró
su verificación. Las secciones antiguas conservan evidencia histórica; «Decisiones
deliberadas» describe límites vigentes, no trabajo pendiente.

## Estado verificado hoy

| Comprobación | Resultado |
| --- | --- |
| `npm run check` (Lua 5.4 oficial) | verde; incluye fuzz diferencial de 100 programas |
| `test:lua` | 285/287, 2 exclusiones explícitas por profundidad y presupuesto del walk-AST |
| `test:js` | 280/280, 7 rechazos declarados |
| `test:vfs` | fuentes sync/async, HTTP bajo demanda, consola, userdata y claves de entorno propias; verde |
| `test:lua-runner` | 21/21, incluye sustitución de raíz, perfil `--node`, fallos de cierre y límites de enlaces |
| `test:native-lua` | Lua 5.4.9/WASM: 13 VM, 16 Worker Thread, CLI de proyectos y límites adversariales |
| `test:native-page` | Chromium/CDP, 15/15: proyecto multiarchivo, demo, CSP, C ABI, timeout y traversal |
| `test:native-package` | tarball instalado offline: Node/browser exports, CLI, WASM y licencias |
| `test:native-package-page` | Chromium sobre tarball extraído, CSP y ruta prefijada `/seis-tonos/` |
| `test:fuzz-lua` | 100/100, 12–13 por 8 familias; Lua 5.4/walk-AST/emisor idénticos |
| `test:jsrt` | 153 casos, 150 verdes + 3 límites |
| `test:j2l` | 40/40, 14 rechazos comprobados; 1 ULP explícito en `Math.pow` |
| `fuzz:j2l:smoke` | seed 1234, 40 programas, 0 divergencias nuevas; 1 ULP documentado |
| `test:dom` | 29/29, verde |
| `test:page` | Chromium/CDP, 13/13 |
| `test:async-page` | Chromium/CDP, 16/16 (red local, CORS, eventos, cancelación) |
| `typecheck` | 0 errores |
| `check-audio` | 67 WAV: artefactos, afinación y ratios de envolvente vocal; verde |
| `check-lua` | 3 páginas, 1 `<script>`, bundle 194 382 bytes / 50 233 bytes gzip (`node:zlib`, nivel 9); bajo la meta de 200 000 y los topes duros |
| Runtime nativo optativo | Lua 5.4.9/WASM: web y Node glue separados; `lua-web` 248 114 B + 883 541 B WASM; C `SIDE_MODULE` dinámico |
| Git/publicación | `main`/`origin/main` en `aa4e04c`; cambios locales sin commit; `gh-pages` sigue en `227d895`; sin Release remota |

La tabla refleja la verificación actual; el inventario priorizado de abajo conserva
el contexto histórico de la auditoría inicial y no es una lista vigente de pendientes.

## Resumen priorizado

| # | Hallazgo | Área | Impacto | Esfuerzo |
| --- | --- | --- | --- | --- |
| A1 | La portada reproduce audio invisible y bloquea la barra espaciadora | funcional | alto | S |
| A2 | Las teclas 1–7 dejan de responder tras enfocar un radio | funcional | alto | S |
| A3 | El botón de la partitura anuncia «Reproducir» cuando ya dice «Parar» | a11y | medio | S |
| A4 | Un programa que falla en arranque deja mandos muertos sin aviso | robustez | medio | M |
| B1 | `robots.txt` y un favicon nunca llegan a `site/` | publicación | medio | S |
| B2 | `audit.mjs`, `check-qin.mjs` y el modo oscuro no están en CI | pruebas | alto | M |
| B3 | `check-client` no abre la portada | pruebas | alto | S |
| B4 | TypeScript sin `tsc`, sin lint y sin formato | calidad | medio | M |
| B5 | `src/luaSources.ts` (383 KB) es generado, versionado y no lo importa nadie | mantenibilidad | medio | S |
| B6 | El arranque del README falla en un clon nuevo | DX | medio | S |
| B7 | 49 `<iframe>` ocultos por página, en dos páginas | rendimiento | medio | M |
| B8 | 47 KB de CSS se repiten dentro de cada HTML | rendimiento | medio | M |
| B9 | Sin `<main>`, sin enlace de salto, chino sin `lang`, marcador sin `aria-live` | a11y | medio | M |
| C1 | README dice que `check` corre el navegador; no lo corre | documentación | bajo | S |
| C2 | Comentarios y cifras desincronizados (5 vs 6 sitios, 200 KB vs 204 KB) | documentación | bajo | S |
| C3 | Erratas de contenido: `píngzěng`, `firul`, `Cuando子期` | contenido | bajo | S |
| C4 | `og:image` y su `alt` son iguales en las tres páginas | SEO | bajo | S |
| C5 | Sin `sitemap.xml` ni `canonical` | SEO | bajo | S |
| C6 | Fuentes de Google como dependencia externa | privacidad/red | bajo | M |

Leyenda de esfuerzo: **S** < 1 h, **M** medio día, **L** más de un día.

---

## 1. Corrección funcional

### A1 — La portada reproduce audio invisible y secuestra el espacio

`client/teclas.lua` se arranca en **las tres** páginas: `boot()` recibe los
cuatro programas siempre (`public/lua/page.js`), y `ritmo.lua` y `partitura.lua`
se protegen solos (`caja == nil`, lista de `.pplay` vacía). `teclas.lua` no
comprueba que exista el instrumento.

En `index.html` no hay ni una zona `.qin-hit`, pero el `keydown` sigue vivo:

- `1`–`7` hacen `sound.play("audio/qin-N-4.wav")`. Los WAV existen en
  `site/audio`, así que la portada **suena sin que haya nada en pantalla que lo
  explique** (`client/teclas.lua:71-75`).
- La barra espaciadora entra en la rama `elseif k == " "` porque
  `document.body.closest(".qin")` es `null`, reproduce el WAV y llama
  `ev:prevent()` (`client/teclas.lua:85-89`). Resultado: **en la portada, espacio
  ya no desplaza la página**.
- `q`/`w` también tocan y escriben `qin.cuerda`/`qin.punto` en `localStorage`.

Reproducción: abrir `site/index.html`, pulsar `1` (suena) y luego espacio
(no baja). En la consola, `document.body.closest(".qin")` da `null`.

Arreglo probable: al inicio de `dom.ready`, salir si `dom.query(".qin") == nil`
—el mismo patrón que ya usa `ritmo.lua`— y no llamar `prevent()` en espacio
fuera de una página con instrumento. Añadir a `test-dom` un caso «página sin
guqin: las teclas no tocan ni cancelan el espacio».

### A2 — Las teclas 1–7 mueren tras enfocar un radio

`client/teclas.lua:61-62` hace `if destino.tag == "input" then return end` para
**cualquier** `input`. Es la guarda vieja que `client/ritmo.lua:468-477` ya
corrigió mirando el `type` (radio, checkbox y botón no escriben).

Consecuencia en `guqin.html`: se elige una pieza o un modo con el ratón, el foco
se queda en el `<input type="radio">`, y a partir de ahí `1`–`7` no tocan nada.
Peor: el `keydown` de `ritmo.lua` sí llega, llama `golpear()` (que retorna porque
la partida no está viva) y aun así hace `ev:prevent()`; la tecla queda muerta dos
veces. Es exactamente el fallo que AGENTS.md describe para `ritmo` y que sigue
presente en `teclas`.

Arreglo: extraer la misma comprobación de tipo a un helper compartido, o
duplicar las tres líneas. Añadir caso a `test-dom`: «foco en radio de pieza →
`1` sigue sonando».

### A3 — El botón de la partitura anuncia la acción contraria

`lua/partitura.lua:100` fija
`aria-label="Reproducir <pieza> de principio a fin"`. `client/partitura.lua:60`
cambia el texto visible a «Parar», pero **no** el `aria-label`, que manda sobre
el texto para el lector de pantalla. Durante la reproducción se anuncia
«Reproducir…» sobre un botón que en realidad detiene.

Arreglo: actualizar el `aria-label` en `reproducir()` y `parar()`, o quitar el
`aria-label` y dejar que el texto sea el nombre accesible (el texto ya es
descriptivo). Igual revisar `.rplay` («Empezar o parar» genérico): aceptable,
pero se puede afinar.

### A4 — Un fallo de arranque deja mandos muertos y silenciosos

`src/boot.ts` captura el error de cada programa, lo guarda en `window.__lua` y
sigue. Pero los botones «Sonar» y «Empezar» se pintan porque `client.enabled()`
solo mira que exista `lua/runtime.lua`, no que el programa haya arrancado. Si el
bundle falla en tiempo de ejecución, el visitante ve botones que no hacen nada y
la página no lo dice (solo hay un `console.error`).

Arreglo: en `boot`, si `errors.length`, marcar `document.documentElement` con
una clase (`.sin-programas`), deshabilitar `[data-pieza]`/`.rplay` y mostrar una
frase en el pie del tipo «los programas no arrancaron en este navegador». Es
degradación visible, no solo consola.

---

## 2. Publicación

### B1 — `robots.txt` y favicon no llegan al sitio

`scripts/build-site.mjs:67` copia solo `og.png` y `favicon.svg`, y
`favicon.svg` **no existe** en `public/` (el `for` es un no-op silencioso).
`public/robots.txt` existe pero nunca se copia: `site/` no lo tiene.

Comprobado: `ls site/robots.txt` y `ls site/favicon.svg` fallan; `site/` contiene
`.nojekyll`, `og.png`, 3 HTML y `audio/`.

Además no hay `<link rel="icon">` en `page.head()`, así que el navegador pide
`/favicon.ico` y recibe 404. Arreglo: copiar `robots.txt`, crear un favicon
(mínimo un SVG con la marca) y enlazarlo; comprobar en `check-lua` que
`site/robots.txt` y `site/favicon.*` existen.

### B2 — La maquetación, el contraste y el modo oscuro no se prueban en CI

`pagina-en-navegador.yml` solo lanza `check-client.mjs`. `scripts/audit.mjs`
(3 páginas × 4 anchos, desbordes, solapamientos, contraste) y
`scripts/check-qin.mjs` se ejecutan a mano y no están en ningún workflow ni en
`package.json`.

Peor: `audit.mjs` solo mide el tema claro. No emula
`prefers-color-scheme: dark` ni `prefers-reduced-motion`, que son justo las
ramas donde AGENTS.md avisa de reglas de contraste delicadas (`--pN` pastel,
tinta oscura). Un cambio de color en oscuro no lo caza nada.

Arreglo: job de auditoría en CI con Chromium (ya se instala), `audit.mjs` con
`Emulation.setEmulatedMedia` para claro/oscuro y `Entradas` para audit. Añadir
`"audit": "node scripts/audit.mjs"` y `"check-qin": "node scripts/check-qin.mjs"`
a `package.json`.

### B3 — `check-client` no abre la portada

`scripts/check-client.mjs` arranca en `cantones.html` y navega él a
`guqin.html` (línea 625). `index.html` no se abre nunca en un navegador real; por
eso A1 (teclas y espacio en la portada) pasa desapercibido. Añadir una pasada
corta por la portada: sin tablero, sin guqin, teclado inerte, espacio desplaza.

---

## 3. Accesibilidad

### B9 — Estructura y lectores de pantalla

- **No hay `<main>`** en ninguna de las tres páginas (solo `<header>`, secciones
  y `<footer>`). Tampoco hay enlace «saltar al contenido». Es el landmark que
  espera cualquier lector de pantalla y el atajo de teclado básico.
- **El chino no lleva `lang`**. `class="hanzi"` agrupa 汉字, 古琴, 減字… sin
  `lang="zh"`/`lang="lzh"`, así que un lector con voz española intenta leerlos en
  español. Añadir `lang="zh"` al `<span class="hanzi">` (o a un contenedor) es
  barato y correcto.
- **El marcador del juego no se anuncia**. `.rlectura` cambia aciertos, fallos,
  racha, vidas y combo sin `aria-live`. Un jugador con lector no recibe ningún
  resultado durante la partida. `role="status"` en un resumen (no en cada `<b>`,
  que sería ruidoso) o un `aria-live="polite"` con el último evento.
- **`theme-color` solo claro**: `#eef0ea` fijo (`lua/page.lua:73`) aunque hay
  `prefers-color-scheme: dark`. En Android la barra del navegador se queda clara
  sobre página oscura. Se resuelve con un segundo `<meta>` con `media`.
- **Objetivo táctil de `.pplay`**: `padding: 6px 14px` da ~28–30 px de alto
  (`lua/client.lua:77-91`). Pasa el mínimo AA de 24 px, no el cómodo de 44.
  `.rplay` ya usa `min-height: 32px`; igualar.

### Nota sobre las dos maquetas del guqin

`display: none` en la maqueta que no toca (`lua/page.lua:727-730`) hace que sus
98 enlaces no sean enfocables, así que no hay duplicado en el orden de
tabulación. Eso está bien; no hay que «arreglarlo». Lo que sí pesa es el HTML y
los iframes duplicados (B7).

---

## 4. Calidad de código y DX

### B4 — TypeScript sin comprobación de tipos, sin lint y sin formato

`src/` tiene ~25 archivos `.ts` y **no hay `tsconfig.json`**, ni ESLint, ni
Prettier, ni `.editorconfig`. El build usa `stripTypeScriptTypes`, que **borra**
los tipos: un tipo mal escrito o una firma incoherente no la ve nadie. Hay 20
`console.*` en `src/` sin política.

Riesgo real: `src/jsToLua.ts` (91 KB) y `lua/jsrt.lua` (219 KB) son el corazón
del traductor inverso; un error de tipo ahí solo se detecta por suite, no por
compilador. Arreglo mínimo: `tsconfig.json` con `strict` y un paso
`tsc --noEmit` en CI (aunque el runtime siga usando `strip`). Opcional: Prettier
para eliminar ruido de estilo en los diffs.

### B5 — `src/luaSources.ts` es generado, versionado y no lo usa nadie

`scripts/embed-lua.mjs` lo reescribe (383 KB) y **se commitea**, pero AGENTS.md
dice que hoy ningún script lo importa: todos leen `lua/` del disco. Su propia
cabecera miente («so the build scripts can run the page without a filesystem»).

Coste: 383 KB en el repo, un diff en cada commit que toque un `.lua`, y una
fuente de confusión sobre cuál es la verdad. Dos salidas limpias:
1. dejar de versionarlo e ignorarlo (si nada lo importa), o
2. usarlo de verdad en `build-site`/`check-lua` y borrar la lectura de disco.

Cualquiera de las dos es mejor que el estado actual. Si se quita, actualizar
AGENTS.md (línea 20-25) y `.gitignore`.

### B6 — El arranque del README falla en un clon nuevo

README «Empezar» dice `pnpm install` y `npm run dev`. En un clon limpio
`dev` ejecuta `build-site.mjs --js`, que exige `public/lua/page.js` —generado e
ignorado— y aborta. AGENTS.md lo admite (líneas 47-48) pero el README —lo que lee
quien llega— no.

Además `npm run check` en un clon nuevo también falla (4 problemas) porque
`check-lua` necesita `lua/runtime.lua`; lo verifiqué moviéndolo. En CI no pasa
porque el workflow hace `build-client` antes.

Arreglo: que `dev` y `check` hagan `build-client`/`embed` antes, o documentar el
orden en el README con un comando único (`npm run site:js && npm run check`).

### B7 — 49 `<iframe>` ocultos por página, en dos páginas · **cerrado**

> Resuelto en dos pasos: 7 marcos (uno por cuerda) y luego **cero marcos**, al
> retirar el sonido sin JavaScript. Hoy cada zona es un `<button>` con su WAV en
> `data-nota` y suena por `sound.play`; sin el paquete queda `disabled`. El texto
> de abajo es el diagnóstico original.

`qin.frames()` creaba **49 iframes** (`lua/qin.lua`, ya no existe) y el
instrumento se renderizaba en `guqin.html` y en la portada de entonces (98
`qin-hit` y 49 marcos en cada una). Cada iframe es un contexto de navegación
completo: en un móvil son 98 contextos entre las dos páginas, aunque midan 1×1 y
estén `aria-hidden`.

Es la técnica que permite sonar sin JS (enlaces `target` a un marco), así que no
se puede borrar sin más. Alternativa: **un solo iframe** reutilizado, cambiando
su `name` por JS, y dejar los 49 solo en el modo estático; o cargar los marcos
bajo demanda con `loading="lazy"`. Medir antes con el rendimiento de memoria del
navegador; es candidato a mejora, no a urgencia.

### B8 — 47 KB de CSS repetidos en cada HTML

Cada página lleva el CSS completo en línea (`<style>`): 47 KB en `index.html` y
`cantones.html`, 50 KB en `guqin.html`. No hay hoja compartida ni caché entre
páginas: navegar de una a otra reenvía los mismos 47 KB. Es coherente con «un
solo archivo, sin peticiones», pero el CSS no cambia entre páginas y sí se
duplica.

Opción: extraer `page.styles()` a `site/estilos.css` con `?v=hash` y dejar en
línea solo `client.css()`/`ritmo.css()` (que dependen de JS). Gana caché y
repetibilidad a cambio de una petición bloqueante más; hay que medir LCP antes
de decidir. No lo tocaría sin números.

### B10 — Orden y alcance de `build`

`package.json:28` hace `build-audio → build-client → check-lua → embed`: genera
el audio siempre (≈5 min) aunque los WAV ya estén, comprueba antes de embeber y
**no genera `site/`**. Dos arreglos pequeños: saltar `build-audio` si los 67 WAV
existen y son válidos, y terminar con `build-site --js` para que `build` deje el
entregable.

### B11 — Scripts sueltos sin entrada ni documentación

`scripts/` tiene 20 archivos que no aparecen en `package.json` ni en el README:
`audit`, `build-og`, `check-qin`, `check-audio.py`, `measure-qin`,
`profile-qin`, `sketch-qin`, `shoot`, `shoot-qin` y los cuatro `probe-*`.
Algunos son útiles y se mencionan en AGENTS.md; otros parecen restos de
investigación. Decidir por cada uno: entrada npm + una línea en README, o
moverlos a `scripts/investigacion/`. `check-audio.py` es además el único
script en Python y no corre en CI.

---

## 5. Documentación

### C1 — README dice que `check` corre el navegador; no lo corre

`README.md:149`: «`npm run check` corre todas las suites de arriba y luego la
página». `package.json:15` **no incluye** `check-client.mjs`, y AGENTS.md lo dice
explícito («NO incluye check-client»). El README confunde a quien espera que un
`check` verde cubra lo táctil. Corregir la frase y nombrar `test:page` como el
paso de navegador.

### C2 — Cifras y comentarios desincronizados

- `scripts/check-lua.mjs:433` dice «solo los **cinco** sitios» y acto seguido
  «un **sexto**»; `SOLO_CON_JS` tiene **6** patrones y AGENTS.md habla de seis.
- `scripts/build-client.mjs:306-308` dice «191,8 KiB → ~119 KiB» y «tope de
  200 000 bytes»; el real es 162 841 B y `TOPE_BYTES = 204 000`.
- AGENTS.md:90 dice gzip 38 370; `lua/runtime.lua` anuncia **38 104** (gzip -9).
  La tolerancia del 2 % lo permite, pero el número del documento está viejo.
- README dice «~13 s» para `check`; aquí midió **19 s** (depende de la máquina,
  pero conviene decir «unos 20 s»).

### C3 — El pie dice que el audio lo genera «el servidor»

`lua/page.lua:1394`: «El audio de cada tono lo genera el servidor.» Es falso y
contradice al propio índice («se sintetiza en el build», `lua/indice.lua:134`) y
al README («no hay servidor»). Aparece en las tres páginas. Cambiar por «se
sintetiza en el build».

Además el pie es idéntico en las tres páginas y en `index.html` habla de
«barrido, partitura, ritmo, teclas», programas que la portada no usa. Un pie por
página (o un texto neutro) evita esa incongruencia.

---

## 6. Contenido

### C4 — `og:image` y su `alt` son los mismos en las tres páginas

`lua/page.lua:66-69` fija una sola imagen y un `alt` que describe **los seis
contornos**. En `guqin.html` el enlace compartido enseña el gráfico de tonos y lo
describe como tal. AGENTS.md ya anota que «las otras dos todavía no tienen la
suya». Hacer una imagen por página (el build-og.mjs ya sabe recortar por
geometría) o, como mínimo, un `alt` por página.

### C5 — Sin `sitemap.xml` ni `canonical`

No hay `sitemap.xml`, ni `<link rel="canonical">`, ni referencia al sitemap en
`robots.txt`. Con tres páginas planas es barato: un sitemap generado en el build
y un canonical por página (ya se conoce la URL absoluta por `og:url`).

### C6 — Erratas de contenido

- `lua/indice.lua:99`: «平仄» va como `píngzěng`; es **píngzè**.
- `lua/pagina-guqin.lua:132`: «梧桐, **firul**» — no es una lectura: será
  `wútóng` (o «firmiana»). Revisar.
- `lua/pagina-guqin.lua:201`: «**Cuando子期** murió» — falta el espacio:
  «Cuando 子期 murió».
- Mezcla de tradicional y simplificado en la misma página (近體詩 frente a
  钟子期). Decidir una convención y aplicarla.

---

## 7. Red y dependencias

### Fuentes de Google en el `<head>`

`lua/page.lua:74-76` carga Bricolage Grotesque e Instrument Sans desde
`fonts.googleapis.com`/`fonts.gstatic.com`, con `preconnect` y `display=swap`.
Consecuencias: una dependencia externa en un sitio que presume de no tener
servidor, una petición a un tercero (privacidad), y tipografía distinta si el
usuario está sin red o bloquea Google. Opción: autoalojar los dos WOFF2 en
`public/` (dos archivos, caché propia) y quitar los `preconnect`. Si se queda
como está, conviene decirlo en el README en vez de dejar que sorprenda.

### Audio versionado

`public/audio` está en git (67 WAV, ~9 MB). Es lo que permite publicar sin
regenerar, pero engorda el historial. No es un problema hoy; si el audio crece,
plantear generarlo en CI y publicarlo como artefacto.

---

## 8. Lo que ya está bien y no hay que «arreglar»

Para no repetir trabajo ni deshacer decisiones deliberadas:

- **Un solo `<script defer>`**, sin JS en línea ni `on*=`, y los dos modos
  comparados byte a byte. No partirlo en módulos.
- **Presupuestos explícitos** (212 KB de bundle, 90 WAV/12 MiB, 98 zonas
  tocables, 0 marcos). Mantenerlos; subirlos solo diciéndolo en el commit.
- **`timer.frame` y una escritura de `--reloj` por cuadro**, no una por nota.
- **El CSS del tablero lo aporta `ritmo.css()`** y se pasa en
  `guqin.render({ css = ... })`; quitarlo rompe el tablero (ya pasó).
- **Las dos maquetas con `display:none`** no duplican el foco: correcto.
- La cobertura táctil acordada es emulación de navegador; la validación en hardware
  físico no es un criterio pendiente ni un hallazgo nuevo.
- **`<close>` que cede en la frontera de `pcall`**: divergencia conocida y
  documentada del traductor; no es una regresión.

---

## 9. Orden sugerido

**Hito 1 — corrección visible (medio día).** A1, A2, A3 y C3. Son fallos que se
notan al usar la página; tres son de pocas líneas y uno (el pie) es texto.

**Hito 2 — que las pruebas los cacen (un día).** B3 (abrir la portada), casos
nuevos en `test-dom` para A1/A2, B1 (robots/favicon) y C1/C2 (documentación).
Sin esto, lo del hito 1 puede volver.

**Hito 3 — deuda estructural (a decidir).** B2 (auditoría y modo oscuro en CI),
B4 (tipos/lint), B5 (futuro de `luaSources.ts`), B7/B8 solo con mediciones.

Lo de B7 y B8 no lo haría sin un perfil de rendimiento real: son cambios de
arquitectura con un coste claro y un beneficio que hay que demostrar, no suponer.

---

## Anexo — cómo reproducir los hallazgos principales

```bash
# A1: la portada suena y bloquea el espacio
node scripts/build-site.mjs --js && node scripts/serve.mjs &
# abrir http://127.0.0.1:8123/index.html, pulsar 1 y luego espacio

# A2: tras enfocar un radio, 1–7 no suenan (guqin.html)
# A3: pulsar «Sonar» y leer el nombre accesible del botón

# B1: lo que falta en site/
ls site/robots.txt site/favicon.svg

# B6: clon nuevo
mv public/lua /tmp/lua.bak && npm run check:rapida; mv /tmp/lua.bak public/lua
mv lua/runtime.lua /tmp/runtime.bak && node scripts/check-lua.mjs; mv /tmp/runtime.bak lua/runtime.lua
```

---

## Estado tras la implementación (2026-12-05)

Todo lo de esta lista se hizo en el mismo árbol, verificado con `npm run check`,
`tsc`, `check-client` en Chromium real y `audit.mjs` (3 páginas × 2 temas × 4 anchos).

### Hecho

- **A1** `client/teclas.lua` se sale si no hay `.qin`. En la portada ya no suena ni
  se come el espacio. Caso nuevo en `test-dom` y pasada de la portada en `check-client`.
- **A2** La guarda de `teclas.lua` mira el `type` del `input` (radio y casilla no
  escriben). Caso nuevo en `test-dom`.
- **A3** El `aria-label` del botón de la partitura pasa a «Parar …» y vuelve a
  «Reproducir …». El botón lleva `data-nombre`.
- **A4** `src/boot.ts` marca `.sin-programas`, deshabilita `.pplay`/`.rplay` y añade
  un aviso con `role="status"`; hay estilo y se comprobó en el navegador.
- **B1** `robots.txt` y `favicon.svg` llegan a `site/`, hay `<link rel="icon">` y un
  favicon SVG propio; `check-lua` lo exige.
- **B2** `audit.mjs` audita claro y oscuro y corre en CI; `check-qin`, `audit` y
  `check-audio` tienen entrada npm.
- **B3** `check-client` abre la portada y comprueba que allí el teclado es inerte.
- **B4** `tsconfig.json` (strict desactivado por la deuda histórica, `noEmit`),
  **0 errores** de tipos, `npm run typecheck` y paso en CI. TypeScript 5.9.2 como
  `devDependency`.
- **B5** `src/luaSources.ts` ya no se versiona (`.gitignore`), con el motivo escrito.
- **B6** `dev` y `check` generan antes el paquete; el README lo explica y ya no
  promete que `check` prueba el navegador.
- **B9** `<main id="contenido">`, enlace «Saltar al contenido», `lang="zh"` en los
  `.hanzi` (verificado en las tres páginas), `theme-color` para oscuro, `aria-live`
  breve en el marcador (`.rsilencio`, `role="status"`) y `.pplay` a 32 px como `.rplay`.
- **B10** `npm run build` salta el audio si los 67 WAV existen y termina generando
  `site/`.
- **B11** `audit`, `check-qin` y `check-audio` tienen script npm.
- **C1/C2** README y comentarios corregidos (5→6 sitios, cifras del paquete, ~20 s).
- **C3** El pie dice «se sintetiza en el build» y ya no habla de programas que la
  portada no tiene.
- **C4** `og:image:alt` distinto en portada y guqin.
- **C5** `sitemap.xml` generado con las páginas reales, `canonical` por página y
  referencia al sitemap en `robots.txt`.
- **C6** Erratas: `píngzè`, `wútóng`, «Cuando 子期».
- **Fuentes** Autoalojadas en `public/fonts` (dos WOFF2, `@font-face` con
  `font-display: swap` y `unicode-range`), sin `preconnect` ni peticiones a Google;
  `check-lua` falla si vuelven a aparecer.

### Decisiones deliberadas (sin trabajo pendiente)

- **B7** cerrado del todo: primero 7 marcos (uno por cuerda) en vez de 49 por punto
  (−8 MiB, −218 ms de DOMContentLoaded), y después se retiró el sonido sin JavaScript:
  **cero marcos**, 98 botones con `data-nota` y `sound.play`. Sin el paquete quedan
  `disabled`. `check-qin` verifica el contrato en cualquiera de las dos variantes.
- **B8** medido y **no** se cambia: sacar el CSS a `estilos.css` ahorra 40 % de bytes
  por visita pero retrasa el primer pintado en frío (FCP 712 → 1120 ms a 1,6 Mbps)
  porque añade una petición bloqueante; en caliente gana (FCP 388 → 400 ms y 0 bytes
  de HTML). Se queda en línea, que es la decisión «un archivo, sin peticiones».
- **B4** cerrado: `tsc` en `strict` con 0 errores.
- Las pruebas táctiles del proyecto usan emulación de navegador; hardware físico no
  forma parte de los criterios de validación.
- El runtime de las páginas DOM/audio sigue en el hilo principal. Hay un backend Worker
  Lua/WASM optativo para ejecución CPU-only y un playground estático separado; no se atribuye
  mejora de rendimiento a un workload de producto no medido, y el Worker no es sandbox. Los
  módulos C admitidos son `SIDE_MODULE` WASM confiables, no ELF ni addons `.node`.
- Los scripts de `scripts/investigacion/` son sondas manuales para mediciones y decisiones
  de diseño, no parte del build ni de CI. Las verificaciones automatizadas vigentes son
  `check-qin`, `check-client` y `audit`.
- El CSS permanece dentro del HTML: la medición encontró peor FCP en frío al externalizarlo
  (712 → 1120 ms), a cambio de menos bytes repetidos en visitas posteriores. Se prioriza
  el primer pintado y evitar una petición bloqueante; esto no significa JavaScript en línea.

## Implementación de consola, fuentes, userdata y asincronía web (2026-12-08)

- `LuaUserdata` ahora es un valor de primera clase con identidad, metatabla, `__index`, `__newindex`,
  `__call`, `__len`, `__tostring`, igualdad y uservalues accesibles por `debug.*`. Los file handles y
  los nodos DOM se representan como userdata opacos; la semántica HTML quedó cubierta por `test:dom`.
- `LuaConsole` enruta `print`/`io.write` a `stdout` y `stderr`. `createNodeConsole()` conecta el
  intérprete con stdin/stdout/stderr de Node; el arranque web usa `console.log`/`console.error` y
  acepta adaptadores de entrada/evaluación en `boot(programs, { host })`.
- `LuaHost` combina `files`, `vfs`, `loader`, `asyncLoader` y `remote` por orden de precedencia.
  El fetch HTTP es bajo demanda, evita duplicar lecturas concurrentes, se limita al prefijo de URL,
  no envía credenciales ni sigue redirecciones; `io.openAsync` permite leer y anexar tras cargar el
  contenido previo. Convierte el UTF-8 recibido a bytes Lua y empieza el callback con un presupuesto
  nuevo; un fallo del callback se registra sin una segunda invocación.
- Las tareas gestionadas añaden `task.spawn`, `task.await`, consulta de estado/resultado y cancelación,
  con Futures userdata opacos. `task.await` se propaga transitivamente sin alterar
  `coroutine.resume`/`coroutine.yield`; errores entran por la pila Lua para `pcall`, y `<close>` se
  ejecuta al fallar o cancelar. Cada reanudación obtiene un presupuesto nuevo sin reiniciar `H.steps`.
- `web.fetch` es una capacidad separada y configurable (`web=false` o `fetcher`/`allow`/redirects).
  Respuestas HTTP no exitosas siguen siendo respuestas; rechazos de red/CORS llegan a Lua. La
  respuesta opaca expone `status`, `ok`, `url`, `:text()` y `:bytes()`; cancelar una tarea aborta el
  request pendiente. `io.openAsync` también devuelve Future si se omite su callback legado.
- El análisis marca como taskables sólo funciones capaces de `task.await`; `dom.on`, `dom.ready` y
  temporizadores las despachan en tareas, mientras los callbacks ordinarios siguen síncronos. El
  minificador acorta bindings locales con el binder de TypeScript y asigna los nombres de un carácter
  a los bindings más usados; el build valida huella de tokens por cuerpo y el CLI compara ejecución
  en VM antes de escribir.
- El minificador conserva saltos que afectan ASI (sentencias consecutivas, `async`, `yield` y
  comentarios multilínea); el lexer separa U+2028/U+2029 en identificadores, admite continuaciones
  escapadas de strings y rechaza terminadores crudos en strings/regex. Los smoke tests comparan VM.
- El lexer común usa `ID_Start`/`ID_Continue` por puntos de código. JS→Lua rechaza bindings que Lua
  no puede representar, pero conserva propiedades Unicode como claves de tabla; `test:j2l` verifica
  el rechazo de emoji/letra astral y el acceso a la propiedad `ñ`.
- `debug.debug()` evalúa líneas en el walk-AST de Node. En navegador necesita un `evaluate` configurado;
  el paquete de producción sí incluye parser e intérprete para `load`/`loadfile`/`dofile` dinámicos.
  `io.open` no inicia red: para
  archivos remotos en ejecución se usa `io.openAsync` o se precargan con `fetchLuaFiles`.
- El CLI fija la raíz de la VFS desde un descriptor antes de importar chunks dinámicos; una prueba
  sustituye el nombre del CWD en esa ventana y verifica que se sigue leyendo/escribiendo en el
  directorio original. La VFS confina rutas y no sigue symlinks, pero no separa hardlinks del inode
  externo; el directorio de trabajo debe ser confiable y no es una sandbox. `os.getenv` solo acepta
  propiedades propias; también se prueba con un mapa heredado que contiene claves señuelo.
- `npm run test:fuzz-lua` compara 100 programas reproducibles en Lua 5.4, el walk-AST y el emisor
  (12–13 por familia: aritmética, control, tablas, closures, coroutines, metamethods, `<close>` y UTF-8;
  semilla `0x5E1570A5`); forma parte de `npm run check` y CI.
- Validación de aquel conjunto: `npm run check`, `npm run typecheck`, `npm run site:js`, `test:page`
  (13/13) y `test:async-page` (16/16 en Chromium/CDP) pasaron. Las cifras actuales se registran
  en la tabla superior y en la sección siguiente.

## Cierre de brechas Lua, bundle y audio (2026-12-08)

- El walk-AST propaga yields de `__index` normal y de búsqueda de métodos, `__newindex`, operadores,
  comparaciones y concatenación mediante las rutas generadoras existentes. Se añadieron casos
  diferenciales y smoke tests para `BrowserInterpreter`.
- `compile()` valida etiquetas visibles y saltos que entrarían en el ámbito de un local, también
  dentro de funciones anidadas y chunks recibidos por `load`. La suite diferencial creció a 286
  casos: 277 pasaron y 9 siguen reservados con motivos documentados; el traductor compara 279 casos
  y conserva 7 rechazos declarados.
- El enlazado verifica cabeceras completas por módulo antes de compactar. El paquete final conserva
  el manifiesto compacto de los 21 IDs en orden y `minificarEnlazado` comprueba la huella de tokens;
  `check-lua` valida el manifiesto y aplica topes de 212 000 bytes raw y 55 173 bytes gzip (`node:zlib`).
  Medición actual: 211 993 / 55 048 bytes.
- `check-audio.py` valida ataque, sustain, release y cola en los seis contornos vocales. Los WAV
  medidos dan ratios ataque/sustain 0,57–0,61, release 0,08–0,09 y cola 0,0013–0,0015. Es una
  medida objetiva de envolvente, no una evaluación de naturalidad perceptual.
- Las capacidades siguen siendo explícitas: no se añadieron `process`, `os.execute`, módulos C,
  filesystem fuera de la VFS ni `Worker`; el objetivo es portar Lua de forma segura al host, no
  convertir el traductor en una sandbox ni exponer Node completo.
- `test:j2l` mantiene comparación exacta salvo el caso explícito `2.5 ** 2.5`, que difiere un ULP
  entre V8 y la libm de Lua 5.4; `fuzz:j2l:smoke` reconoce solo una salida numérica única de una
  potencia no entera con diferencia exacta de 1 ULP. El smoke de CI da 0 divergencias nuevas.

## Búsqueda de módulos y optimización final (2026-12-09)

- `src/stdlib.ts` implementa `package.searchpath` (`sep`, `rep`, varios templates y mensajes de error) y hace que `require` respete `package.path`; las lecturas siguen pasando por `I.readFile` y la VFS. `scripts/lua-cases.mjs` contrasta el comportamiento con Lua 5.4 y `scripts/test-lua-runner.mjs` cubre carga desde el CLI y rechazo de traversal.
- El build conserva la compactación, manifiesto y huellas existentes y aplica Terser `5.51.4` con nombres observables, propiedades y bindings superiores preservados. `build-client` compara arranque y carga Lua dinámica en VM antes/después, y comprueba `Function.name`/`Class.name`.
- Bundle local: **194 382 bytes raw / 50 233 gzip** (nivel 9), 5 618 bytes por debajo de la meta aspiracional de 200 000; los topes obligatorios siguen en 212 000 / 55 173. Hash `e370b0f6d1`. No se empujó una nueva publicación: `gh-pages` continúa en `227d895`.
- Verificación ejecutada: `LUA_BIN=/usr/bin/lua5.4 tcr npm run check` (Lua 285/287 con 2 skips declarados, JS 280/280 + 7 rechazos, runner 18/18 y fuzz 100/100), `tcr npm run typecheck`, `tcr npm run site:js`, Chromium `test:page` 13/13 y `test:async-page` 16/16.
- Se usaron cinco perspectivas simuladas (alumna principiante, estudiante de Lua, docente, especialista web y sistemas) para descubrir hipótesis, no para afirmar validación con estudiantes reales. La sesión actual implementa la opción nativa como backend separado y mantiene el Worker fuera de las páginas DOM/audio.

## Runtime Lua nativo optativo y perfil Node acotado (2026-12-09)

- `scripts/build-native-lua.mjs` descarga Lua 5.4.9 y valida SHA-256; compila objetos PIC con warnings como errores en la imagen Emscripten 4.0.10 fijada por digest. Produce dos perfiles del mismo ABI: `lua-web` (`ENVIRONMENT=web,worker`) y `lua-node` (`ENVIRONMENT=node`), más el módulo C fixture como `SIDE_MODULE=1`.
- `native/lua-main.c` fija `package.cpath` en `/modules/?.so`, captura `print`/`io.write` a 64 KiB, conserva `io.output(file)` sobre VFS, deja el entorno C vacío antes de Lua, niega `os.exit`, mantiene `os.execute` como stub y oculta `os.getenv`. Las funciones C que montan/eliminan módulos validan que las rutas queden dentro de `/modules`.
- `native/lua-worker.mjs` y `native/lua-worker-client.mjs` ejecutan en un Worker nuevo por llamada; verifican mensajes, nombres (128 chars) y tamaños (64 KiB de fuente, 16 módulos, 4 MiB por módulo/16 MiB total), con deadline 5 s por defecto/30 s máximo que incluye inicialización y memoria Wasm limitada a 256 MiB. Se probó que ni el módulo C lee `SEIS_TONOS_PRIVATE` ni `/etc/passwd`. **No es una sandbox**: solo módulos confiables.
- `scripts/lua-wasm.mjs` ejecuta la misma VM en un Worker Thread Node con deadline. El runner existente añade `--node` optativo (`process.argv/env/cwd/exit`, `node:path` y un subconjunto de `node:fs` confinado a la VFS); no es paridad con Node ni expone `child_process`, `process.binding` o addons `.node`.
- `npm run site:native` copia al sitio solo `lua-web`, Worker, fixture y avisos legales; no publica `lua-node`. El build normal `npm run site:js` elimina `site/native-lua`, comprobado localmente. `npm run publish:native` es la vía explícita de publicación; no se ejecutó ni se hizo push.
- Verificación local: `LUA_BIN=/usr/bin/lua5.4 tcr npm run check` (código 0), `tcr npm run typecheck`, `tcr npm run test:native-lua` (29/29), `tcr npm run site:native` y `npm run test:native-page` (11/11 en Chromium con CSP). El CLI release `lua-node` pasó también (4/4). El bundle existente sigue en 194 382/50 233 bytes, hash `e370b0f6d1`. El workflow de navegador ahora incluye estas pruebas; no se ejecutó GitHub Actions en remoto.

## Intérprete dinámico web y presupuesto del paquete (2026-12-09)

- `Scope.declare` ahora conserva la celda de una local capturada cuando se redeclara el mismo nombre; las closures anteriores y nuevas observan sus bindings respectivos. `interp.ts` pasa el índice de sentencia al ejecutar cada bloque y elimina el estado global mutable; `runStatsIn` se retiró porque duplicaba `runStats`. `task.cancel` reutiliza el scheduler para esperar los `<close>` awaitables; un cierre rechazado deja el estado `failed` y el error disponible en `task.result`.
- Se reactivaron tres casos diferenciales de `goto`/`<close>` y se añadió la regresión de closures con una local sombreada. `check-client.mjs` ejecuta cinco fixtures por `load()` en Chromium y cancela un callback awaitable para comprobar cierre único y que una resolución tardía no lo reanude. Resultado de aquel lote: `test:lua` 281/287 (6 exclusiones), `test:js` 280/280 más 7 rechazos, `test:dom` 29/29, `test:page` 13/13 y `test:async-page` 16/16; la carga dinámica midió 278/1300 pasos.
- La matriz diferencial vigente es `test:lua` 284/286 y `test:js` 279/279 más 7 rechazos. Se quitaron del walk-AST las exclusiones válidas de `<const>` y recursión mutua acotada; el placeholder de HTML salió del corpus. La profundidad 1200 y el bucle de tres millones siguen siendo casos solo del emisor.
- El build y `check-lua` miden gzip con `node:zlib` nivel 9 y exigen igualdad exacta; se eliminó el fallback a `gzip -9` del sistema, que producía otra cifra. El mangle seguro de declaraciones locales de función y clase conserva los nombres de los exports y deja el bundle en 209 280 bytes raw / 54 675 gzip (2 020/414 bytes menos que antes del mangle; 2 720/498 bajo los topes, sin elevarlos); la meta aspiracional de 200 000 raw sigue sin alcanzarse.
- Decisión de alcance: no se añade global `process`, `os.execute`, módulos C ni un Worker sin workload CPU-bound real medido. El CLI conserva `arg`, E/S estándar y `--env` optativo; el código Lua comparte capacidades y no debe tratarse como no confiable. Un Worker tampoco sería sandbox.
- Verificación: `LUA_BIN=/usr/bin/lua5.4 tcr npm run check`, `tcr npm run typecheck`, `tcr npm run site:js`, `tcr npm run test:page` y `tcr npm run test:async-page` pasaron. `audit.mjs` dio 0 problemas en 24 variantes y `check-qin` verificó 98 zonas, cero marcos. `build-site.mjs` informa bytes UTF-8 reales con `Buffer.byteLength`; los tres HTML públicos y `lua/page.js` coinciden byte a byte con el build local, y un WAV responde 200 y coincide. `gh-pages` está en `227d895`; `main` está sincronizada con `origin/main` en `a7aab5b`. Sin `LUA_BIN`, la ruta Lua por defecto de esta máquina no existe; `/usr/bin/lua5.4` sí existe. Se dejaron fuera los planes locales de `.junie`.

## Proyectos Lua nativos, demo y distribución (2026-12-09)

- `native/lua-input.mjs` define el manifiesto común `files: [{ path, bytes }]` para Node y navegador. Valida UTF-8, rutas relativas, traversal, duplicados, conflictos archivo/directorio, hasta 256 ficheros, 4 MiB por archivo y 16 MiB agregados junto a C modules. `files: []` es modo proyecto válido y restringe `package.path`; omitir `files` preserva el API anterior.
- `native/lua-main.c` monta `/project`, separa `package.path` de `/modules/?.so` y escribe inputs por chunks de 16 KiB. El CLI `--project-root` escanea solo `.lua`, excluye `.git`/`node_modules`, ancla aperturas con descriptores y `O_NOFOLLOW`, rechaza symlinks/FIFO, acepta assets `--project-file` y limita recorrido a 8.192 entradas, 1.024 directorios y 32 niveles.
- `native/demo.html`/`demo.js`/`demo.css` forman una página independiente bajo `native-lua/demo.html`, se añaden al sitemap solo en el build nativo y prueban archivos de proyecto y ejecución en navegador; las tres páginas Lua y su bundle no cambian.
- `npm run native:package` crea en `dist/` el tarball privado `seis-tonos-native-lua` con exports `./node` y `./browser`, CLI, ambos WASM, demo y licencias. La instalación no requiere Docker; la creación sí. No se publica automáticamente en npm. CI está configurada para Node 22.18/24 y para probar el tarball extraído en Node/Chromium; el workflow de Release añade tarball+SHA-256 solo a tags estables versionados, sin clobber.
- Verificación local: `npm run test:native-lua` (13 VM, 16 Worker, CLI y límites), `npm run site:native`, `npm run test:native-page` (15/15), `npm run test:native-package`, `npm run test:native-package-page`, `npm run typecheck`, `npm run check:rapida` y `LUA_BIN=/usr/bin/lua5.4 npm run check` pasaron. No se ejecutó GitHub Actions ni se publicó `site:native`; el workflow de Release y la descarga pública requieren una Release/tag en el commit versionado.
