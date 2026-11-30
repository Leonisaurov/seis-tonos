# Seis tonos del cantonés

Una página que enseña los seis tonos del cantonés y que está escrita **entera en Lua**.
El navegador no ejecuta ni una línea de JavaScript: el Worker corre un intérprete
de Lua en el servidor y devuelve el HTML ya montado.

- Gráfico de los seis contornos, con el color ligado a la altura de la voz.
- Audio de cada tono generado con Lua y servido como WAV estático.
- Práctica con respuestas plegables, sin JavaScript: usa `<details>` y `<summary>`.
- Modo claro y oscuro según la preferencia del sistema.

## Cómo funciona

```
lua/data.lua      los tonos, las familias, las palabras y las preguntas
lua/chart.lua     el gráfico SVG y las miniaturas de cada ficha
lua/audio.lua     síntesis del WAV de cada tono (8 kHz, 8 bits, mono)
lua/page.lua      el documento: cabecera, estilos, secciones y page.render()
src/lexer.ts      analizador léxico de Lua
src/parser.ts     analizador sintáctico
src/interp.ts     intérprete de árbol, con dofile y la librería estándar
src/worker.ts     atiende la petición y ejecuta page.render()
scripts/          utilidades de comprobación y de generación
public/audio/     los seis WAV ya generados
```

`src/luaSources.ts` es un archivo **generado**: copia el texto de `lua/*.lua` para
que el Worker no necesite sistema de archivos. Si editas un `.lua`, vuelve a
ejecutar `npm run embed`.

## Empezar

Necesitas Node 22.18 o superior (los scripts importan `src/*.ts` directamente, y eso
requiere que Node sepa quitar los tipos).

```bash
npm install
npm run dev        # servidor local en http://localhost:8787
```

Otros comandos:

```bash
npm run check      # analiza los Lua y comprueba el HTML resultante
npm run embed      # regenera src/luaSources.ts desde lua/
npm run audio      # reescribe public/audio/*.wav
```

`npm run check` falla si aparece una etiqueta `<script>`, si faltan los seis
tonos o si alguno de los gráficos sale incompleto.

## Publicar

El proyecto ya está listo para Cloudflare Workers:

```bash
npx wrangler deploy
```

Los archivos de `public/` se sirven como estáticos y `src/worker.ts` atiende la
página. No hay variables de entorno ni secretos.

## Subirlo a GitHub

```bash
git init
git add .
git commit -m "Página de los seis tonos del cantonés, escrita en Lua"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/TU-REPO.git
git push -u origin main
```

## Notas

Los audios son tonos sintéticos pensados para reconocer el contorno, no
grabaciones de voz humana. Las sílabas van en jyutping (`si1`…`si6`) para que se
puedan leer sin conocer los caracteres.
