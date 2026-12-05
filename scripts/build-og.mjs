/**
 * Las imágenes que salen cuando alguien comparte un enlace.
 *
 * No se diseñan a ojo — quien las genera no ve imágenes —, se **eligen por
 * geometría** sobre la página real y se comprueban antes de escribir: 1200×630
 * (1.91:1, lo que piden las tarjetas de redes), la sección elegida **entera**
 * dentro del recorte, con aire arriba y abajo, y el archivo por debajo de 1 MB.
 * Si algo de eso cambia (un estilo, un ancho, una sección que desaparece), el
 * script se niega en vez de recortar el contenido por la mitad.
 *
 * Una imagen por página, porque cada enlace es una cosa distinta:
 *
 *   og.png        portada            #inicio
 *   og-tonos.png  cantonés           #contornos
 *   og-guqin.png  guqin              #guqin
 *
 * Uso:  node scripts/build-og.mjs [base]
 *       CDP_PORT=9231 node scripts/build-og.mjs http://127.0.0.1:8123/
 *
 * `base` es la raíz del sitio (con barra final) o el origen; el script sirve el
 * sitio si hace falta, como el resto de scripts de navegador.
 */
import fs from "node:fs";
import path from "node:path";
import { openPage, evaluate } from "./cdp.mjs";

const ANCHO = 1200;
const ALTO = 630;
const LIMITE_BYTES = 1024 * 1024;
const AIRE = 24; // margen mínimo de seguridad dentro del recorte

const DESTINOS = [
  { salida: "public/og.png", pagina: "index.html", seccion: "#inicio", titulo: "la portada" },
  { salida: "public/og-tonos.png", pagina: "cantones.html", seccion: "#contornos", titulo: "los tonos" },
  { salida: "public/og-guqin.png", pagina: "guqin.html", seccion: "#guqin", titulo: "el guqin" },
];

const raiz = process.argv[2] ?? "http://127.0.0.1:8123/";
const base = raiz.endsWith("/") ? raiz : raiz + "/";

function falla(que, mensaje) {
  console.error(`${que}: ${mensaje}`);
  process.exit(1);
}

const margen = (e) => {
  const r = e.getBoundingClientRect();
  return { y: Math.round(r.top + scrollY), h: Math.round(r.height), w: Math.round(r.width) };
};

/* Caja de la sección y de su título; el "contenido" que no puede salirse es la
 * sección, y el título tiene que quedar con un poco de aire arriba. */
function sonda(selector) {
  return `(() => {
    const s = document.querySelector(${JSON.stringify(selector)});
    if (!s) return JSON.stringify({error: "no existe " + ${JSON.stringify(selector)}});
    const caja = (e) => { const r = e.getBoundingClientRect();
      return {y: Math.round(r.top + scrollY), h: Math.round(r.height), w: Math.round(r.width)}; };
    const titulo = s.querySelector("h1, h2");
    return JSON.stringify({
      seccion: caja(s), titulo: titulo ? caja(titulo) : null,
      docH: document.documentElement.scrollHeight,
      fondo: getComputedStyle(document.body).backgroundColor,
    });
  })()`;
}

let fallos = 0;

for (const { salida, pagina, seccion, titulo } of DESTINOS) {  const url = base + pagina;
  const p = await openPage(url, { width: ANCHO, height: 900, scale: 1 });
  const geo = JSON.parse(await evaluate(p, sonda(seccion)));
  await p.close();

  if (geo.error) {
    falla(titulo, geo.error);
  }

  /* El recorte centra la sección: si mide menos que ALTO, se reparte el sobrante
   * arriba y abajo; si mide más, se ancla arriba y se exige que el contenido
   * entre igual (si no, mejor negarse). */
  const sobrante = ALTO - geo.seccion.h;
  let y = sobrante >= 0 ? geo.seccion.y - Math.floor(sobrante / 2) : geo.seccion.y;
  if (y < 0) y = 0;

  const fondo = geo.seccion.y + geo.seccion.h;
  const dentro = geo.seccion.y - y >= AIRE && y + ALTO - fondo >= AIRE;
  if (!dentro) {
    falla(
      titulo,
      `la sección no cabe con ${AIRE}px de aire en el recorte ` +
        `(${geo.seccion.y}..${fondo}, recorte ${y}..${y + ALTO}); ` +
        "ajusta el alto de la sección o cambia de candidato",
    );
  }
  if (geo.seccion.w > ANCHO) falla(titulo, `la sección mide ${geo.seccion.w}px y el recorte ${ANCHO}`);
  if (geo.titulo && geo.titulo.y - y < 4) falla(titulo, "el título quedaría pegado al borde superior");

  /* Fondo: la página sigue `prefers-color-scheme`; sin forzar, la tarjeta saldría
   * de un color u otro según el navegador. Se fija claro (es el `theme-color`). */
  const p2 = await openPage(url, { width: ANCHO, height: 900, scale: 1 });
  await p2.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: "light" }],
  });
  await new Promise((r) => setTimeout(r, 400));
  const fondoMedido = await evaluate(p2, `getComputedStyle(document.body).backgroundColor`);
  if (fondoMedido !== geo.fondo) {
    falla(
      titulo,
      `el fondo medido (${geo.fondo}) no coincide con el de la captura (${fondoMedido}): ` +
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
  fs.mkdirSync(path.dirname(salida), { recursive: true });
  fs.writeFileSync(salida, png);

  /* Se comprueba el archivo escrito, no lo que devolvió el navegador:
   * dimensiones reales leídas del IHDR (ancho en 16, alto en 20) y peso. */
  if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47) falla(titulo, "no salió un PNG");
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  if (w !== ANCHO || h !== ALTO) falla(titulo, `salió ${w}×${h}, se pedía ${ANCHO}×${ALTO}`);
  if (png.length > LIMITE_BYTES) falla(titulo, `pesa ${(png.length / 1024).toFixed(0)} KiB (tope 1024)`);

  console.log(
    `${salida}: ${w}×${h} · ${(w / h).toFixed(2)}:1 · ${(png.length / 1024).toFixed(1)} KiB · ` +
      `recorte y=${y}..${y + ALTO} (sección ${geo.seccion.y}..${fondo}, ` +
      `aire ${geo.seccion.y - y}/${y + ALTO - fondo})`,
  );
  fallos += 0;
}

process.exit(fallos ? 1 : 0);
