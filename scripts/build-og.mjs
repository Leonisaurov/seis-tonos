/**
 * `public/og.png`: la imagen que sale cuando alguien comparte el enlace.
 *
 * No se diseña a ojo — quien la genera no ve imágenes —, se **elige por geometría**
 * sobre la página real y se comprueba antes de escribir: 1200×630 (1.91:1, lo que
 * piden las tarjetas de redes), el gráfico de los seis contornos **entero** dentro
 * del recorte, con aire arriba y abajo, y el archivo por debajo de 1 MB. Si algo de
 * eso cambia (un estilo, un ancho), el script se niega en vez de recortar el gráfico
 * por la mitad.
 *
 * Uso: node scripts/build-og.mjs [url]   (necesita Chromium por CDP y el sitio servido)
 *      CDP_PORT=9231 node scripts/build-og.mjs http://127.0.0.1:8123/
 */
import fs from "node:fs";
import { openPage, evaluate } from "./cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:8123/cantones.html";
const salida = "public/og.png";
const ANCHO = 1200;
const ALTO = 630;
const LIMITE_BYTES = 1024 * 1024;
const AIRE = 24; // margen mínimo de seguridad dentro del recorte

function falla(mensaje) {
  console.error("og-image: " + mensaje);
  process.exit(1);
}

const p = await openPage(url, { width: ANCHO, height: 900, scale: 1 });

const geo = JSON.parse(
  await evaluate(
    p,
    `(() => {
      const s = document.querySelector("#contornos");
      const svg = document.querySelector("#contornos svg");
      const h2 = document.querySelector("#contornos h2");
      if (!s || !svg) return JSON.stringify({error: "falta #contornos o su svg"});
      const caja = (e) => { const r = e.getBoundingClientRect();
        return {y: Math.round(r.top + scrollY), h: Math.round(r.height), w: Math.round(r.width)}; };
      return JSON.stringify({
        seccion: caja(s), svg: caja(svg), h2: caja(h2),
        docH: document.documentElement.scrollHeight,
        fondo: getComputedStyle(document.body).backgroundColor,
        filas: document.querySelectorAll("#contornos .contorno, #contornos g[class*=contorno]").length,
      });
    })()`,
  ),
);

await p.close();

if (geo.error) falla(geo.error);
console.log(
  `página ${geo.docH}px · sección #contornos y=${geo.seccion.y} h=${geo.seccion.h} · ` +
    `svg y=${geo.svg.y} h=${geo.svg.h} w=${geo.svg.w}`,
);

/* El recorte centra la sección: si la sección mide menos que ALTO, se reparte el
 * sobrante arriba y abajo; si mide más, se ancla arriba y se exige que el gráfico
 * entre igual (si no, mejor negarse). */
const sobrante = ALTO - geo.seccion.h;
let y = sobrante >= 0 ? geo.seccion.y - Math.floor(sobrante / 2) : geo.seccion.y;
if (y < 0) y = 0;

const fondoSvg = geo.svg.y + geo.svg.h;
const dentro = geo.svg.y - y >= AIRE && y + ALTO - fondoSvg >= AIRE;
if (!dentro) {
  falla(
    `el gráfico no cabe con ${AIRE}px de aire en el recorte ` +
      `(svg ${geo.svg.y}..${fondoSvg}, recorte ${y}..${y + ALTO}); ` +
      "ajusta el alto de la sección o cambia de candidato",
  );
}
if (geo.svg.w > ANCHO) falla(`el svg mide ${geo.svg.w}px y el recorte es de ${ANCHO}`);
if (geo.h2.y - y < 4) falla("el título de la sección quedaría pegado al borde superior");

/* Fondo: la página sigue `prefers-color-scheme`; sin forzar, la tarjeta saldría de
 * un color u otro según el navegador. Se fija claro (es el `theme-color` del head). */
const p2 = await openPage(url, { width: ANCHO, height: 900, scale: 1 });
await p2.send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-color-scheme", value: "light" }],
});
await new Promise((r) => setTimeout(r, 400));
const fondo = await evaluate(p2, `getComputedStyle(document.body).backgroundColor`);
if (fondo !== geo.fondo) {
  falla(
    `el fondo medido (${geo.fondo}) no coincide con el de la captura (${fondo}): ` +
      "la tarjeta saldría con otro color del que se comprobó",
  );
}

const { data } = await p2.send("Page.captureScreenshot", {
  format: "png",
  captureBeyondViewport: true,
  clip: { x: 0, y, width: ANCHO, height: ALTO, scale: 1 },
});
await p2.close();

const png = Buffer.from(data, "base64");
fs.writeFileSync(salida, png);

/* Se comprueba el archivo escrito, no lo que devolvió el navegador: dimensiones
 * reales leídas del IHDR (ancho en 16, alto en 20) y peso. */
if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47) falla("no salió un PNG");
const w = png.readUInt32BE(16);
const h = png.readUInt32BE(20);
if (w !== ANCHO || h !== ALTO) falla(`salió ${w}×${h}, se pedía ${ANCHO}×${ALTO}`);
if (png.length > LIMITE_BYTES) falla(`pesa ${(png.length / 1024).toFixed(0)} KiB (tope 1024)`);

console.log(
  `${salida}: ${w}×${h} · ${(w / h).toFixed(2)}:1 · ${(png.length / 1024).toFixed(1)} KiB · ` +
    `recorte y=${y}..${y + ALTO} (gráfico ${geo.svg.y}..${fondoSvg}, ` +
    `aire ${geo.svg.y - y}/${y + ALTO - fondoSvg})`,
);
