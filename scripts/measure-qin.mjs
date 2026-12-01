/**
 * Mide el dibujo del guqin en el navegador: proporción del cuerpo, si los
 * nombres pisan la madera, y cómo quedan repartidos los 49 puntos.
 *
 * Uso: node scripts/measure-qin.mjs [url]
 * Requiere Chromium en CDP_PORT (9222 por defecto).
 */
import { openPage, evaluate } from "./cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:3000/";

const cdp = await openPage(url, { width: 1280, height: 1000, scale: 1 });

const report = async (mode, sel) =>
  JSON.parse(
    await evaluate(
      cdp,
      `(() => {
        const svg = document.querySelector(${JSON.stringify(sel)} + " .qin-svg");
        if (!svg) return JSON.stringify({ falta: true });
        const body = svg.querySelector('path[fill^="url(#qinWood"]');
        const bb = body.getBBox();
        const names = [...svg.querySelectorAll(".qin-name")].map((t) => t.getBBox());
        const hits = [...document.querySelectorAll(${JSON.stringify(sel)} + " .qin-hit")];
        const dots = hits.map((h) => {
          const r = h.querySelector(".qin-dot").getBoundingClientRect();
          return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
        });
        const uniq = (list) => [...new Set(list)].sort((a, b) => a - b);
        const box = hits[0].getBoundingClientRect();
        return JSON.stringify({
          cuerpo: { w: Math.round(bb.width), h: Math.round(bb.height) },
          ratio: +(bb.width / bb.height).toFixed(2),
          puntos: hits.length,
          nombres: names.length,
          nombresQuePisan: names.filter((n) => n.x + n.width > bb.x + 2).length,
          columnas: uniq(dots.map((d) => d.x)).length,
          filas: uniq(dots.map((d) => d.y)).length,
          caja: { w: Math.round(box.width), h: Math.round(box.height) },
        });
      })()`,
    ),
  );

const wide = await report("wide", ".qin-wide");

// La maqueta vertical solo se muestra en pantallas estrechas: hay que cambiar
// el tamaño de la ventana para que el navegador la maquete de verdad.
await cdp.send("Emulation.setDeviceMetricsOverride", {
  width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
});
await new Promise((r) => setTimeout(r, 400));
const narrow = await report("narrow", ".qin-narrow");

console.log("ancha  ", JSON.stringify(wide));
console.log("vertical", JSON.stringify(narrow));

const problems = [];
if (wide.falta) problems.push("no se dibuja la maqueta ancha");
if (narrow.falta) problems.push("no se dibuja la maqueta vertical");
if (wide.puntos !== 49) problems.push(`la maqueta ancha tiene ${wide.puntos} puntos`);
if (narrow.puntos !== 49) problems.push(`la vertical tiene ${narrow.puntos} puntos`);
if (wide.nombresQuePisan) problems.push(`${wide.nombresQuePisan} nombres pisan la madera`);
if (wide.ratio < 2.6) problems.push(`el cuerpo es rechoncho: ${wide.ratio}:1`);
if (Math.min(wide.caja.h, wide.caja.w) < 24) problems.push(`punto pequeño en escritorio: ${wide.caja.w}x${wide.caja.h}`);
if (Math.min(narrow.caja.h, narrow.caja.w) < 30) problems.push(`punto pequeño en móvil: ${narrow.caja.w}x${narrow.caja.h}`);

console.log(problems.length ? problems.map((p) => "✗ " + p).join("\n") : "geometría correcta");

await cdp.close();
process.exit(problems.length ? 1 : 0);
