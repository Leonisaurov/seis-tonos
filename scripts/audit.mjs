/**
 * Auditoría de maquetación por CDP: mide elementos reales en el navegador y
 * avisa de desbordes, recortes y solapamientos. No necesita capturas.
 *
 * Uso: node scripts/audit.mjs [url]
 */
import { openPage, evaluate } from "./cdp.mjs";

// Se auditan las tres páginas: la portada es nueva y el guqin lleva el texto
// largo, que es donde se ven los desbordes de un párrafo mal contenido.
const PAGINAS = ["", "cantones.html", "guqin.html"];
const url = process.argv[2] ?? "http://127.0.0.1:8123/";

const probe = `(() => {
  const round = (n) => Math.round(n * 10) / 10;
  const box = (el) => {
    if (!el) return null; // la portada no tiene #escucha ni guqin
    const r = el.getBoundingClientRect();
    return { x: round(r.x), y: round(r.y), w: round(r.width), h: round(r.height) };
  };
  const problems = [];

  // 1. desborde horizontal
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) {
    problems.push(\`desborde horizontal: \${document.documentElement.scrollWidth} > \${vw}\`);
  }

  // 2. algo que se salga de la ventana. Se perdona lo que vive dentro de un
  //    contenedor desplazable (overflow-x auto/scroll): ahí el contenido
  //    sobrante se alcanza deslizando, que es como funciona una partitura
  //    larga en un móvil.
  const scrollable = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > vw + 1.5 || r.left < -1.5) {
      if (scrollable(el)) continue;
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
  const grids = [".holds", ".words", ".tones", ".piece"];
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

  // 5b. el guqin: las zonas táctiles caen dentro del dibujo y no se pisan
  for (const holder of document.querySelectorAll(".qin")) {
    if (!holder.offsetParent && getComputedStyle(holder).display === "none") continue;
    const keys = holder.querySelector(".qin-keys");
    const draw = holder.querySelector(".qin-svg");
    if (!keys || !draw) {
      problems.push("guqin sin dibujo o sin zonas táctiles");
      continue;
    }
    const kb = keys.getBoundingClientRect();
    const hits = [...keys.querySelectorAll(".qin-hit")].map((el) => ({
      r: el.getBoundingClientRect(),
      label: el.getAttribute("aria-label"),
    }));
    if (hits.length !== 49) problems.push(\`guqin con \${hits.length} zonas táctiles\`);
    for (const h of hits) {
      if (h.r.width < 22 || h.r.height < 22) {
        problems.push(\`zona táctil pequeña (\${round(h.r.width)}x\${round(h.r.height)}px): \${h.label}\`);
        break;
      }
      if (h.r.left < kb.left - 1 || h.r.right > kb.right + 1 ||
          h.r.top < kb.top - 1 || h.r.bottom > kb.bottom + 1) {
        problems.push(\`zona táctil fuera del dibujo: \${h.label}\`);
        break;
      }
    }
    if (draw.getBoundingClientRect().width < 200) problems.push("el guqin se ve demasiado pequeño");
  }

  // 6. contraste del texto principal
  //
  // getComputedStyle devuelve dos sintaxis: rgb(1, 2, 3) y, en cuanto hay
  // color-mix o un color de oklch, color(srgb 0.15 0.25 0.32). La regex de
  // números de antes leía la segunda como si fueran 0-255 (0.15 -> 0.15) y daba
  // una luminancia falsa: fichas y títulos no se auditaban de verdad. Aquí las
  // dos se pasan a 0-255.
  const canales = (c) => {
    const nums = (c.match(/-?[\\d.]+(?:e-?\\d+)?/gi) || []).map(Number);
    if (nums.length < 3) return null;
    const rgb = c.startsWith("color(") ? nums.slice(0, 3).map((v) => v * 255) : nums.slice(0, 3);
    const alfa = c.startsWith("color(") ? (nums.length > 3 ? nums[3] : 1) : (nums[3] ?? 1);
    return [...rgb, alfa];
  };
  const lum = (rgb) => {
    const [r, g, b] = rgb.slice(0, 3).map((v) => {
      const s = Math.min(255, Math.max(0, v)) / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // Si el color no es opaco, se mezcla sobre el fondo antes de comparar.
  const sobre = (f, fondo) => {
    if (!f || f[3] === undefined || f[3] >= 1) return f;
    const a = f[3];
    return [f[0] * a + fondo[0] * (1 - a), f[1] * a + fondo[1] * (1 - a), f[2] * a + fondo[2] * (1 - a), 1];
  };
  // El fondo que se ve DETRÁS del elemento: no siempre es el del body. Una ficha
  // de la partitura lleva su propio fondo de color, y comparar su tinta blanca
  // contra el papel del body daba 1:1 falso. Se sube por los ancestros hasta el
  // primer fondo que no sea transparente.
  const fondoDe = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const c = canales(getComputedStyle(n).backgroundColor);
      if (c && (c[3] === undefined || c[3] > 0.01)) return c;
    }
    return [255, 255, 255, 1];
  };
  // Lo que de verdad lleva texto: párrafos, listas, fichas de los tonos, títulos
  // de sección, botones y notas del juego. Antes se miraban cinco selectores y
  // las fichas y los títulos no entraban.
  const lowContrast = [];
  const muestra = document.querySelectorAll(
    "p, li, .tone-meta, .audio-note, .listen-note, .hold-top span, .tarjeta, .ficha, " +
    ".tone-num, .tone-name, h1, h2, h3, .rk, .name, .pplay, .rplay, .rn, .word",
  );
  for (const el of muestra) {
    if (!(el.textContent || "").trim()) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
    const fondo = fondoDe(el);
    const fg = sobre(canales(cs.color), fondo);
    if (!fg) continue;
    const l1 = lum(fg), l2 = lum(fondo);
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
      qin: document.querySelectorAll(".qin-hit").length,
      qinFrames: document.querySelectorAll(".qin-frames iframe").length,
      words: document.querySelectorAll(".word").length,
      navLinks: document.querySelectorAll(".nav a").length,
    },
    boxes: {
      piece: box(document.querySelector(".piece")),
      people: null,
      hold: box(document.querySelector(".hold")),
      qin: box(document.querySelector(".qin-wide")),
      qinNarrow: box(document.querySelector(".qin-narrow")),
      listen: box(document.querySelector("#escucha")),
    },
    page: { height: document.documentElement.scrollHeight, width: vw },
    fonts: {
      body: getComputedStyle(document.body).fontFamily.split(",")[0],
      h2: (() => {
      const h = document.querySelector("#escucha h2") || document.querySelector("h2");
      return h ? getComputedStyle(h).fontSize : null;
    })(),
    },
  };
})()`;

// Las tres páginas por los cuatro anchos, en los dos temas. El tema importa: el
// oscuro cambia los `--pN` a pastel y la tinta a oscura, y el contraste de las
// fichas del juego se calcula justo ahí. `prefers-reduced-motion` no se audita
// porque lo único que cambia es que no hay transición, y el auditor no mide
// animaciones.
const ANCHOS = [
  ["escritorio 1280", { width: 1280, height: 1000, scale: 1 }],
  ["tableta 820", { width: 820, height: 1000, scale: 1 }],
  ["móvil 390", { width: 390, height: 844, scale: 1, mobile: true }],
  ["móvil 320", { width: 320, height: 700, scale: 1, mobile: true }],
];
const TEMAS = ["light", "dark"];
let problemas = 0;
for (const pagina of PAGINAS) {
  for (const tema of TEMAS) {
    for (const [label, opts] of ANCHOS) {
      const cdp = await openPage(url + pagina, opts);
      // Después de cargar, porque el `<meta>` y las reglas de color dependen
      // del medio emulado y hay que esperar a que el motor repinte.
      await cdp.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-color-scheme", value: tema }],
      });
      await new Promise((r) => setTimeout(r, 250));
      const report = await evaluate(cdp, probe);
      console.log(`\n=== ${(pagina || "index.html") + " · " + label + " · " + tema} ===`);
      console.log("  recuentos:", JSON.stringify(report.counts));
      console.log("  página:", JSON.stringify(report.page));
      const b = report.boxes;
      if (b.listen && b.qin) {
        console.log(
          "  alto de #escucha:", b.listen.h,
          " qin ancho:", b.qin.w + "x" + b.qin.h,
          " qin vertical:", b.qinNarrow.w + "x" + b.qinNarrow.h,
        );
      }
      if (report.problems.length === 0) console.log("  sin problemas de maquetación");
      else for (const p of report.problems) console.log("  ✗", p);
      problemas += report.problems.length;
      await cdp.close();
    }
  }
}
console.log(
  `\n${PAGINAS.length} páginas x ${TEMAS.length} temas x ${ANCHOS.length} anchos: ` +
    `${problemas} problemas de maquetación`,
);
process.exit(problemas ? 1 : 0);
