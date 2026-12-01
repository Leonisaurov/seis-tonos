/**
 * Dibuja en ASCII el contorno real del guqin, leyendo el trazado que genera
 * Lua. Sirve para juzgar la silueta sin depender de una captura de pantalla.
 *
 * Uso: node scripts/sketch-qin.mjs [url] [--narrow]
 */
import { openPage, evaluate } from "./cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:3000/";
const narrow = process.argv.includes("--narrow");

const cdp = await openPage(url, { width: narrow ? 390 : 1280, height: 1000, scale: 1, mobile: narrow });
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
      const body = svg.querySelector('path[fill^="url(#qinWood"]');
      const d = body.getAttribute("d");
      const nums = (d.match(/-?[\\d.]+/g) || []).map(Number);
      const vb = svg.getAttribute("viewBox").split(" ").map(Number);
      const hits = [...document.querySelectorAll(sel + " .qin-hit")].map((h) => {
        const dot = h.querySelector(".qin-dot").getBoundingClientRect();
        const b = svg.getBoundingClientRect();
        return {
          x: Math.round(dot.x + dot.width / 2 - b.x),
          y: Math.round(dot.y + dot.height / 2 - b.y),
        };
      });
      const box = svg.getBoundingClientRect();
      return JSON.stringify({ d, nums, vb, hits, box: { w: box.width, h: box.height } });
    })()`,
  ),
);

// El trazado es "M x y L x y ... Q cx cy x y ... Z": los dos primeros números
// son el punto de partida y el resto van de dos en dos.
const pts = [];
for (let i = 0; i + 1 < data.nums.length; i += 2) pts.push([data.nums[i], data.nums[i + 1]]);

const W = narrow ? 56 : 122;
const H = narrow ? 46 : 34;
const [vx, vy, vw, vh] = data.vb;
const sx = W / vw;
const sy = H / vh;

// Rasteriza el polígono con relleno por cruces.
const grid = Array.from({ length: H }, () => Array(W).fill(" "));
const poly = pts.map(([x, y]) => [x * sx, y * sy]);
for (let row = 0; row < H; row++) {
  const y = row + 0.5;
  const xs = [];
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    if (y1 === y2) continue;
    if ((y >= y1 && y < y2) || (y >= y2 && y < y1)) {
      xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
  }
  xs.sort((a, b) => a - b);
  for (let k = 0; k + 1 < xs.length; k += 2) {
    for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) {
      if (x >= 0 && x < W) grid[row][x] = "█";
    }
  }
}

// Marca los 49 puntos de la cuerda, convertidos desde la página al lienzo.
const svgBox = data.box;
for (const h of data.hits) {
  const gx = Math.round((h.x / svgBox.w) * W);
  const gy = Math.round((h.y / svgBox.h) * H);
  if (grid[gy] && grid[gy][gx] !== undefined) grid[gy][gx] = grid[gy][gx] === "█" ? "●" : "○";
}

console.log(`lienzo ${vw}x${vh}, cuerpo en pantalla ${Math.round(svgBox.w)}x${Math.round(svgBox.h)}`);
console.log("█ madera  ● punto de cuerda  ○ punto fuera del cuerpo");
console.log("");
for (const row of grid) console.log(row.join("").replace(/\s+$/, ""));

await cdp.close();
process.exit(0);
