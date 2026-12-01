/**
 * Muestra el perfil del guqin: para cada columna del dibujo, el borde de
 * arriba y el de abajo. Así se ve el estrechamiento del instrumento, cosa que
 * una captura rellena por filas no enseña.
 *
 * Uso: node scripts/profile-qin.mjs [url] [--narrow]
 */
import { openPage, evaluate } from "./cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:3000/";
const narrow = process.argv.includes("--narrow");

const cdp = await openPage(url, {
  width: narrow ? 390 : 1280,
  height: 1000,
  scale: 1,
  mobile: narrow,
});
if (narrow) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await new Promise((r) => setTimeout(r, 400));
}

const data = JSON.parse(
  await evaluate(
    cdp,
    `(() => {
      const sel = ${narrow ? '".qin-narrow"' : '".qin-wide"'};
      const svg = document.querySelector(sel + " .qin-svg");
      const box = svg.getBoundingClientRect();
      const read = (path) => {
        const nums = (path.getAttribute("d").match(/-?[\\d.]+/g) || []).map(Number);
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
        return pts;
      };
      const body = svg.querySelector('path[fill^="url(#qinWood"]');
      const hui = [...svg.querySelectorAll('path[fill="var(--qin-hui)"]')];
      const hits = [...document.querySelectorAll(sel + " .qin-hit")].map((h) => {
        const d = h.querySelector(".qin-dot").getBoundingClientRect();
        return {
          x: Math.round(d.x + d.width / 2 - box.x),
          y: Math.round(d.y + d.height / 2 - box.y),
        };
      });
      return JSON.stringify({
        pts: read(body),
        vb: svg.getAttribute("viewBox").split(" ").map(Number),
        box: { w: Math.round(box.width), h: Math.round(box.height) },
        hui: hui.length,
        hits,
        hitBox: (() => { const r = document.querySelector(sel + " .qin-hit").getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height) }; })(),
      });
    })()`,
  ),
);

const [vx, vy, vw, vh] = data.vb;
// En vertical el instrumento corre de arriba abajo: el largo es la y.
const axis = narrow ? 1 : 0;
const cross = narrow ? 0 : 1;
const along = (p) => p[axis];
const across = (p) => p[cross];
const bodyLen = Math.max(...data.pts.map(along)) - Math.min(...data.pts.map(along));
const top = Math.min(...data.pts.map(across));
const bottom = Math.max(...data.pts.map(across));

console.log(`lienzo ${vw}x${vh} · cuerpo ${Math.round(bodyLen)}x${Math.round(bottom - top)} unidades · ${data.hui} incrustaciones · punto ${data.hitBox.w}x${data.hitBox.h}px`);

// Perfil: el ancho del cuerpo en diez tramos de su largo.
const start = Math.min(...data.pts.map(along));
console.log("\nperfil (fracción del largo → ancho del cuerpo en unidades)");
for (let k = 0; k <= 10; k++) {
  const x = start + (bodyLen * k) / 10;
  // Puntos cercanos a esa altura: se toma el mínimo y el máximo transversal.
  const near = data.pts.filter((p) => Math.abs(along(p) - x) <= bodyLen * 0.045);
  if (!near.length) continue;
  const hi = Math.min(...near.map(across));
  const lo = Math.max(...near.map(across));
  const ancho = lo - hi;
  const barra = "█".repeat(Math.max(1, Math.round(ancho / 4)));
  console.log(`  ${String(k / 10).padEnd(4)} ${String(Math.round(ancho)).padStart(4)}  ${barra}`);
}

// Y un dibujo por columnas: solo los bordes y los puntos.
const W = narrow ? 46 : 112;
const H = narrow ? 56 : 30;
const sx = W / vw;
const sy = H / vh;
const grid = Array.from({ length: H }, () => Array(W).fill(" "));

const poly = data.pts.map(([x, y]) => [x * sx, y * sy]);
for (let x = 0; x < W; x++) {
  const cx = x + 0.5;
  const ys = [];
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    if (x1 === x2) continue;
    if ((cx >= x1 && cx < x2) || (cx >= x2 && cx < x1)) {
      ys.push(y1 + ((cx - x1) / (x2 - x1)) * (y2 - y1));
    }
  }
  ys.sort((a, b) => a - b);
  if (ys.length >= 2) {
    const a = Math.round(ys[0]);
    const b = Math.round(ys[ys.length - 1]);
    if (grid[a]) grid[a][x] = "▀";
    if (grid[b]) grid[b][x] = "▄";
  }
}

for (const h of data.hits) {
  const gx = Math.round((h.x / data.box.w) * (W - 1));
  const gy = Math.round((h.y / data.box.h) * (H - 1));
  if (grid[gy] && grid[gy][gx] !== undefined) grid[gy][gx] = "●";
}

console.log("\n▀ borde de arriba   ▄ borde de abajo   ● punto de cuerda");
for (const row of grid) console.log(row.join("").replace(/\s+$/, ""));

await cdp.close();
process.exit(0);
