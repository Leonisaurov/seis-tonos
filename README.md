# Seis tonos — cultura china, empezando por el cantonés

Un sitio de tres páginas escrito **entera en Lua**. El intérprete de `src/` ejecuta los
`lua/*.lua` y escribe el HTML; el resultado son archivos estáticos que se pueden servir
en cualquier sitio.

- `index.html` — la portada: qué hay, en qué orden verlo y qué falta.
- `cantones.html` — los seis tonos del cantonés: contornos, audio, familias, práctica.
- `guqin.html` — el <span>古琴</span> tocable y su escuela: los tres timbres, la afinación,
  las dos manos, las partes del instrumento, cómo se lee un 減字谱, tres mil años de
  historia y seis piezas que hay que oír.

Se llama «Seis tonos» porque empezó siendo una sola página de tonos; el nombre se quedó
y el sitio se abrió.

Que esté escrita en Lua no significa que la página no pueda llevar JavaScript: los
programas de la página se escriben también en Lua (`client/*.lua`) y se **traducen a
JavaScript** en el build (`src/emit.ts`). Así el guqin suena al barrerlo con el dedo, la
partitura se reproduce sola y las teclas `1`–`7` tocan las cuerdas (y las notas del
juego caen por su calle). La versión **sin**
JavaScript sigue existiendo y es idéntica byte a byte salvo los seis sitios que preguntan
si el paquete está activo: se apaga con `SEIS_TONOS_STATIC=1` en el build (o
`node scripts/publish-pages.mjs --static`, que es justo lo que comprueba `check-lua.mjs` en
cada una de las tres páginas).

- Gráfico de los seis contornos, con el color ligado a la altura de la voz.
- Guqin de siete cuerdas dibujado con Lua y tocable: 49 puntos, cada uno su WAV, en su propia página.
- Partitura de tres piezas cortas que te sigue mientras las tocas.
- Juego de notas sobre el guqin, en dos modos: Práctica (no se pierde) y Concierto
  (tres vidas, combo y récord por pieza).
- Práctica con respuestas plegables, sin JavaScript: usa `<details>` y `<summary>`.
- Audio de cada tono generado con Lua y servido como WAV estático.
- Modo claro y oscuro según la preferencia del sistema.

## Cómo funciona

```
lua/data.lua       los tonos, las familias, las palabras y las preguntas
lua/chart.lua      el gráfico SVG y las miniaturas de cada ficha
lua/audio.lua      síntesis del WAV de cada tono (22 050 Hz, 16 bits, mono)
lua/qin.lua        el guqin: perfil, cuerdas, 49 puntos y sus enlaces
lua/partitura.lua  las tres piezas y el modo práctica
lua/ritmo.lua      el juego de notas: tablero, modos y marcadores
lua/client.lua     la llave: si la página lleva el paquete traducido o no
lua/page.lua       el armazón (cabecera, estilos, mapa, page.doc) + la página del cantonés
lua/indice.lua     la portada del sitio
lua/pagina-guqin.lua  la página del guqin: timbres, afinación, manos, partes, historia
client/*.lua       los cuatro programas de la página (barrido, partitura, teclas, juego)

src/lexer.ts       analizador léxico de Lua
src/parser.ts      analizador sintáctico
src/luaHost.ts     el mundo de valores: tablas, metatablas, operadores, stdlib
src/interp.ts      intérprete de árbol sobre el host, con dofile y corrutinas
src/emit.ts        traductor de Lua a JavaScript
src/emitYield.ts   análisis de alcanzabilidad de `coroutine.yield` para ese traductor
src/domLib.ts      puente de DOM, temporizadores, audio y localStorage
src/boot.ts        arranca los programas traducidos en el navegador

src/jsLexer.ts     analizador léxico de JavaScript (ASI, división vs regex)
src/jsParser.ts    analizador sintáctico de JavaScript, AST propio
src/jsToLua.ts     traductor de JavaScript a Lua (el camino inverso)
lua/jsrt.lua       el prelude `J`: la semántica de JavaScript en Lua 5.4 puro

scripts/           generación y comprobaciones
site/              el entregable: HTML, WAV y el paquete traducido
public/audio/      los 67 WAV
public/lua/        el paquete traducido, enlazado en un solo archivo (generado)
```

No hay servidor propio: **no hace falta**. `scripts/build-site.mjs` renderiza la página
ejecutando el Lua —leyendo `lua/` del disco— y deja en `site/` exactamente lo que se
sirve. `src/luaSources.ts` es una copia **generada** del texto de `lua/*.lua` que hoy
**no importa ningún script**: se deja como puente para un build sin sistema de
archivos, pero no se versiona (está en `.gitignore`), así que nunca se queda vieja en
el repo. Lo que sí se produce en cada build es `lua/runtime.lua` y `public/lua/page.js`,
que genera `npm run client`; los dos también están ignorados y se reconstruyen.

Y hay **dos traductores**, no uno. `src/emit.ts` va de Lua a JavaScript (es el
que produce el paquete de la página); `src/jsToLua.ts` va de JavaScript a Lua, sobre
el prelude `lua/jsrt.lua`, para que un proyecto escrito en JavaScript pueda pasarse a
Lua y trabajarse desde ahí. Los dos se niegan ante lo que no saben traducir exacto:
`emit.ts` traduce el lenguaje entero —incluidos `goto`, `<close>` y `coroutine`— y
sólo rechaza `load`/`require`; el inverso rechaza `async`, `function*`,
`import`, regex o `this` fuera de método, siempre con la línea y una salida sugerida.
La prueba del inverso (`npm run test:j2l`) ejecuta cada caso con Node y el Lua
traducido con el **binario oficial** de Lua 5.4, y compara byte a byte: eso comprueba
a la vez la semántica y que el generado sea Lua estándar.

El paquete del navegador es **un archivo**: `scripts/bundle.mjs` enlaza los 19
módulos (el motor copiado y el Lua traducido) en `public/lua/page.js`, un script
clásico con una IIFE por módulo en orden de dependencias. Eran 19 peticiones al
cargar la página; ahora es una, con un solo hash de caché. El enlazador se niega
si un `import` no resuelve, si se exporta algo que no existe, si aparece una forma
que no maneja (`import * as`, `export default`) o si hay círculos: no enlaza a
medias.

## Empezar

Necesitas Node 22.18 o superior (los scripts importan `src/*.ts` directamente, y eso
requiere que Node sepa quitar los tipos).

```bash
pnpm install
npm run dev        # genera site/ y lo sirve en http://127.0.0.1:8123/
```

`dev` y `check` generan antes el paquete traducido (`public/lua/page.js` y
`lua/runtime.lua`), así que funcionan en un clon recién hecho. Los dos archivos
están ignorados por git: se reconstruyen, no se copian.

Otros comandos:

```bash
npm run check        # analiza los Lua y comprueba el HTML en los dos modos
npm run typecheck    # tipos de src/*.ts (tsc --noEmit)
npm run embed        # regenera src/luaSources.ts desde lua/ (ignorado)
npm run audio        # reescribe public/audio/*.wav (unos 5 min)
npm run client       # traduce client/*.lua y enlaza public/lua/page.js
npm run build        # audio si falta, paquete, comprobación y site/ listo
npm run serve        # sirve site/ sin regenerarlo
```

Para generar las dos variantes a mano:

```bash
npm run site       # sin JavaScript
npm run site:js    # con el Lua traducido
```

## Probar

```bash
npm run test:lua   # 228 casos diferenciales contra el Lua 5.4 oficial (13 omitidas)
npm run test:js    # los mismos casos, traducidos a JavaScript (223/223)
npm run test:dom   # el puente de DOM contra un DOM de juguete, sin navegador
npm run test:jsrt  # el prelude `J`: los mismos programas, en Node y en Lua
npm run test:j2l   # 36 casos JS → Lua (rechazos comprobados + salida idéntica)
npm run fuzz:j2l   # fuzzador diferencial JS → Lua (semilla, delta-debugging)
npm run test:page  # Chromium real, con gestos que el navegador acepta
npm run audit      # maquetación y contraste: 3 páginas × 4 anchos × 2 temas
npm run check      # todas las suites sin navegador (~20 s)
npm run check:rapida  # sólo la página, en los dos modos
```

`test:lua` y `test:js` comparan la salida con el binario de Lua 5.4 oficial; hacen
falta compilado (`cd ~/.cache/lua/lua-5.4.7 && make linux`) o con `LUA_BIN=/usr/bin/lua5.4`.
`test:dom` no necesita nada más: monta un DOM pequeño y le pasa los programas de
`client/` traducidos. Cada caso y cada interacción de `test:page` llevan además un
**presupuesto de pasos** de Lua: si alguien escribe un bucle cuadrático en
`client/`, la prueba lo dice con el número medido y el tope, no dentro de un mes
en el dedo de alguien. Los topes están a ~5× sobre lo medido.

`test:page` es el único que necesita un navegador: un Chromium con
`--remote-debugging-port=9231` y el sitio servido en `8123`. Es la única forma de
comprobar que el barrido suena, porque el navegador solo deja reproducir audio tras
un gesto verdadero.

`npm run check` corre todas las suites de arriba **sin navegador** (la de la
página es `test:page`) y comprueba el HTML de las tres páginas en los dos modos.
Falla si la versión estática lleva una etiqueta `<script>`, si la
versión en vivo lleva más de una, si faltan los seis tonos o los doce contornos, si
el paquete traducido pasa de su presupuesto, o si las dos variantes dejan de ser
**la misma página** fuera de los seis sitios que preguntan a `client.enabled()`.
Comprueba también el presupuesto del paquete (un archivo, con gzip medido), que el
enlazado no deje `import`/`export` sueltos, y que los nombres de paso de
`.github/workflows` no rompan el YAML con un dos puntos sin comillas —error que sube
a GitHub y falla en 0 s, sin log.

Dos trabajos de GitHub Actions hacen todo eso en cada push: `comprobaciones.yml`
(sin navegador) y `pagina-en-navegador.yml` (Chromium instalado en el runner).

## Publicar

```bash
npm run publish          # genera site/ con el Lua traducido y lo sube a gh-pages
npm run publish:static   # la variante sin JavaScript
```

El script usa un worktree en `.gh-pages/` (ignorado) para no tocar el árbol de
trabajo, y empuja la rama `gh-pages`, que es lo que sirve
<https://leonisaurov.github.io/seis-tonos/>. Las rutas de audio y del paquete son
relativas porque Pages sirve el sitio bajo `/seis-tonos/`.

Para otro alojamiento estático basta con copiar `site/` a donde quieras: Netlify,
Caddy, `python3 -m http.server`, un cubo de S3. No hay nada que ejecutar.

## Licencia

MIT, en `LICENSE`.

## Notas

Los audios son tonos sintéticos pensados para reconocer el contorno, no
grabaciones de voz humana. Las sílabas van en jyutping (`si1`…`si6`) para que se
puedan leer sin conocer los caracteres.
