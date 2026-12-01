# Seis tonos del cantonés

Una página que enseña los seis tonos del cantonés y que está escrita **entera en Lua**.
El intérprete de `src/` corre `lua/page.lua` en el servidor y devuelve el HTML ya montado.

Que esté escrita en Lua no significa que la página no pueda llevar JavaScript: los
programas de la página se escriben también en Lua (`client/*.lua`) y se **traducen a
JavaScript** en el build (`src/emit.ts`). Así el guqin suena al barrerlo con el dedo, la
partitura se reproduce sola y las teclas `1`–`7` tocan las cuerdas. La versión estática
—sin una línea de JavaScript— sigue existiendo y es la que se publica: se apaga con
`SEIS_TONOS_STATIC=1`.

- Gráfico de los seis contornos, con el color ligado a la altura de la voz.
- Guqin de siete cuerdas dibujado con Lua y tocable: 49 puntos, cada uno su WAV.
- Partitura de tres piezas cortas que te sigue mientras las tocas.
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
lua/client.lua     la llave: si la página lleva el paquete traducido o no
lua/page.lua       el documento: cabecera, estilos, secciones y page.render()
client/*.lua       los tres programas de la página (barrido, partitura, teclas)

src/lexer.ts       analizador léxico de Lua
src/parser.ts      analizador sintáctico
src/luaHost.ts     el mundo de valores: tablas, metatablas, operadores, stdlib
src/interp.ts      intérprete de árbol sobre el host, con dofile y corrutinas
src/emit.ts        traductor de Lua a JavaScript
src/domLib.ts      puente de DOM, temporizadores, audio y localStorage
src/boot.ts        arranca los programas traducidos en el navegador
src/worker.ts      atiende la petición y ejecuta page.render()

scripts/           utilidades de comprobación y de generación
public/audio/      los 67 WAV ya generados
public/lua/        el paquete traducido (generado, no se guarda en git)
```

`src/luaSources.ts` es un archivo **generado**: copia el texto de `lua/*.lua` para
que el Worker no necesite sistema de archivos. Si editas un `.lua`, vuelve a
ejecutar `npm run embed`. Lo mismo `lua/runtime.lua` y `public/lua/`, que produce
`npm run client`.

## Empezar

Necesitas Node 22.18 o superior (los scripts importan `src/*.ts` directamente, y eso
requiere que Node sepa quitar los tipos).

```bash
npm install
npm run dev        # servidor local en http://localhost:8787
```

Otros comandos:

```bash
npm run check      # analiza los Lua y comprueba el HTML en los dos modos
npm run embed      # regenera src/luaSources.ts desde lua/
npm run audio      # reescribe public/audio/*.wav (unos 5 min)
npm run client     # traduce client/*.lua a public/lua/
```

Para mirar la página en un navegador de verdad:

```bash
npm run site:js                                    # o npm run site, sin JavaScript
python3 -m http.server 8123 -d site
```

## Probar

```bash
npm run test:lua   # 142 casos diferenciales contra el Lua 5.4 oficial
npm run test:js    # los mismos casos, traducidos a JavaScript
npm run test:page  # Chromium real, con gestos que el navegador acepta
```

`test:lua` y `test:js` comparan la salida con el binario de Lua 5.4 oficial; hacen
falta compilado (`cd ~/.cache/lua/lua-5.4.7 && make linux`). `test:page` necesita un
Chromium arrancado con `--remote-debugging-port=9231` y el sitio servido en `8123`:
es el único modo de comprobar que el barrido suena, porque el navegador solo deja
reproducir audio tras un gesto verdadero.

`npm run check` falla si la versión estática lleva una etiqueta `<script>`, si la
versión en vivo lleva más de una, si faltan los seis tonos o los doce contornos, o
si algún gráfico sale incompleto.

## Publicar

En GitHub Pages (la variante estática, que es la que vive en la rama `gh-pages`):

```bash
npm run site       # escribe site/ con index.html sin JavaScript
```

Luego se sube el contenido de `site/` a la rama `gh-pages`. Las rutas de audio son
relativas porque Pages sirve el sitio bajo `/seis-tonos/`.

En Cloudflare Workers:

```bash
npx wrangler deploy
```

Los archivos de `public/` se sirven como estáticos y `src/worker.ts` atiende la
página. No hay variables de entorno ni secretos, salvo `SEIS_TONOS_STATIC=1` si se
quiere la versión sin JavaScript. **Ojo:** montar la página cuesta ~100 ms de CPU y
el plan gratuito corta a 10 ms por invocación, así que el Worker necesita el plan
de pago (o servir el HTML ya generado desde `public/`).

## Notas

Los audios son tonos sintéticos pensados para reconocer el contorno, no
grabaciones de voz humana. Las sílabas van en jyutping (`si1`…`si6`) para que se
puedan leer sin conocer los caracteres.
