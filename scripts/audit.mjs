/**
 * Auditoría de maquetación por CDP: mide elementos reales en el navegador y
 * avisa de desbordes, recortes y solapamientos. No necesita capturas.
 *
 * Uso: node scripts/audit.mjs [url]
 */
import { openPage, evaluate } from "./cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:3000/";

const probe = `(() => {
  const round = (n) => Math.round(n * 10) / 10;
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { x: round(r.x), y: round(r.y), w: round(r.width), h: round(r.height) };
  };
  const problems = [];

  // 1. desborde horizontal
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) {
    problems.push(\`desborde horizontal: \${document.documentElement.scrollWidth} > \${vw}\`);
  }

  // 2. algo que se salga de la ventana
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > vw + 1.5 || r.left < -1.5) {
      const id = el.className && typeof el.className === "string" ? "." + el.className.split(" ")[0] : el.tagName;
      problems.push(\`fuera de la ventana: \${id} [\${round(r.left)}, \${round(r.right)}] vs 0..\${vw}\`);
    }
  }

  // 3. texto recortado: solo cuenta si la caja recorta de verdad (overflow
  //    oculto o altura fija) y el contenido no cabe.
  for (const el of document.querySelectorAll("h1,h2,h3,p,b,em,span,a,li,div")) {
    const cs = getComputedStyle(el);
    const clipsY = cs.overflowY !== "visible" || cs.maxHeight !== "none" || cs.webkitLineClamp !== "none";
    const clipsX = cs.overflowX !== "visible";
    if (!clipsX && !clipsY) continue;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!hasText) continue;
    if (clipsY && el.scrollHeight > el.clientHeight + 2) {
      problems.push(\`texto cortado en vertical: <\${el.tagName.toLowerCase()}> "\${el.textContent.trim().slice(0, 24)}"\`);
    }
    if (clipsX && el.scrollWidth > el.clientWidth + 2) {
      problems.push(\`texto cortado en horizontal: <\${el.tagName.toLowerCase()}> "\${el.textContent.trim().slice(0, 24)}"\`);
    }
  }

  // 4. reproductores demasiado bajos o sin ancho
  for (const a of document.querySelectorAll("audio")) {
    const r = a.getBoundingClientRect();
    if (r.height < 28) problems.push(\`audio muy bajo (\${round(r.height)}px) en \${a.getAttribute("src")}\`);
    if (r.width < 120) problems.push(\`audio muy estrecho (\${round(r.width)}px) en \${a.getAttribute("src")}\`);
  }

  // 5. solapamientos dentro de una misma rejilla
  const grids = [".holds", ".guqin", ".words", ".tones", ".piece"];
  const overlaps = [];
  for (const sel of grids) {
    const parent = document.querySelector(sel);
    if (!parent) continue;
    const kids = [...parent.children].map((el) => ({ el, r: el.getBoundingClientRect() }));
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].r, b = kids[j].r;
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 1 && oy > 1) overlaps.push(sel + " hijos " + i + "," + j);
      }
    }
  }
  if (overlaps.length) problems.push("solapamientos: " + overlaps.join("; "));

  // 6. contraste del texto principal (aproximado)
  const parse = (c) => (c.match(/[\\d.]+/g) || []).map(Number);
  const lum = (rgb) => {
    const [r, g, b] = rgb.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
  const lowContrast = [];
  for (const el of document.querySelectorAll("p, li, .tone-meta, .audio-note, .listen-note, .hold-top span")) {
    const cs = getComputedStyle(el);
    const fg = parse(cs.color);
    if (fg.length < 3 || bodyBg.length < 3) continue;
    const l1 = lum(fg), l2 = lum(bodyBg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const size = parseFloat(cs.fontSize);
    const large = size >= 18.66 || (size >= 14 && parseInt(cs.fontWeight, 10) >= 700);
    const need = large ? 3 : 4.5;
    if (ratio < need) lowContrast.push(\`\${el.className || el.tagName} \${ratio.toFixed(2)}:1 (necesita \${need})\`);
  }
  if (lowContrast.length) problems.push("contraste bajo: " + [...new Set(lowContrast)].join("; "));

  return {
    problems: [...new Set(problems)].slice(0, 24),
    counts: {
      audio: document.querySelectorAll("audio").length,
      holds: document.querySelectorAll(".hold").length,
      guqin: document.querySelectorAll(".guqin-row").length,
      words: document.querySelectorAll(".word").length,
      navLinks: document.querySelectorAll(".nav a").length,
    },
    boxes: {
      piece: box(document.querySelector(".piece")),
      people: null,
      hold: box(document.querySelector(".hold")),
      guqinRow: box(document.querySelector(".guqin-row")),
      listen: box(document.querySelector("#escucha")),
    },
    page: { height: document.documentElement.scrollHeight, width: vw },
    fonts: {
      body: getComputedStyle(document.body).fontFamily.split(",")[0],
      h2: getComputedStyle(document.querySelector("#escucha h2")).fontSize,
    },
  };
})()`;

for (const [label, opts] of [
  ["escritorio 1280", { width: 1280, height: 1000, scale: 1 }],
  ["tableta 820", { width: 820, height: 1000, scale: 1 }],
  ["móvil 390", { width: 390, height: 844, scale: 1, mobile: true }],
  ["móvil 320", { width: 320, height: 700, scale: 1, mobile: true }],
]) {
  const cdp = await openPage(url, opts);
  const report = await evaluate(cdp, probe);
  console.log(`\n=== ${label} ===`);
  console.log("  recuentos:", JSON.stringify(report.counts));
  console.log("  página:", JSON.stringify(report.page));
  console.log("  alto de #escucha:", report.boxes.listen.h, " guqin fila:", report.boxes.guqinRow.h);
  if (report.problems.length === 0) console.log("  sin problemas de maquetación");
  else for (const p of report.problems) console.log("  ✗", p);
  await cdp.close();
}
