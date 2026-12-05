--[[
  El documento completo. Cada sección es una función de Lua que devuelve HTML.
  No hay JavaScript en la página: el audio, el gráfico y el texto los produce Lua.
]]

local data = dofile("data.lua")
local chart = dofile("chart.lua")
local qin = dofile("qin.lua")
local partitura = dofile("partitura.lua")
local client = dofile("client.lua")

local page = {}

local function esc(s)
  local out = tostring(s)
  out = string.gsub(out, "&", "&amp;")
  out = string.gsub(out, "<", "&lt;")
  out = string.gsub(out, ">", "&gt;")
  out = string.gsub(out, '"', "&quot;")
  return out
end

-- Exportado para las otras páginas del sitio (`indice.lua`, `guqin.lua`): todas
-- escapan igual, porque el contenido lleva chino, tildes y comillas.
page.esc = esc

local function map(list, fn)
  local out = {}
  for i, item in ipairs(list) do
    out[i] = fn(item, i)
  end
  return out
end

local function pitchColor(level)
  return "var(--p" .. tostring(level) .. ")"
end

-- Las cinco alturas de referencia, en hercios (las mismas del audio). Son la
-- escala pentatónica de la menor; por eso cualquier combinación suena bien.
local HZ = { 110, 131, 165, 196, 220 }
local NOTE = { "la2", "do3", "mi3", "sol3", "la3" }

-- ---------- cabeza ----------

-- El sitio ya no es una sola página: hay un índice, el cantonés y el guqin. La
-- cabecera recibe título y descripción porque cada página es una cosa distinta y
-- comparte estilos, fuente y la imagen que sale al compartir el enlace.
-- Cada página tiene su `og:image` (recortada por geometría en
-- `scripts/build-og.mjs`): el gráfico de los tonos no describe el guqin.
function page.head(o)
  o = o or {}
  local titulo = o.titulo or "Seis tonos del cantonés — una página escrita en Lua"
  local descripcion = o.descripcion
    or "Los seis tonos del cantonés: sus contornos, su audio y una práctica breve. La página entera la genera Lua, sin JavaScript."
  return table.concat({
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>' .. esc(titulo) .. '</title>',
    '<meta name="description" content="' .. esc(descripcion) .. '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:locale" content="es_ES">',
    '<meta property="og:site_name" content="Seis tonos — cultura china, empezando por el cantonés">',
    '<meta property="og:title" content="' .. esc(titulo) .. '">',
    '<meta property="og:description" content="' .. esc(descripcion) .. '">',
    '<meta property="og:image" content="https://leonisaurov.github.io/seis-tonos/' .. esc(o.imagen or "og.png") .. '">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="' .. esc(o.imagenAlt or "Gráfico con los seis contornos de tono del cantonés: seis líneas que suben, bajan o se mantienen, cada una con su número y su forma.") .. '">',
    '<meta property="og:url" content="https://leonisaurov.github.io/seis-tonos/' .. (o.pagina or "") .. '">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="theme-color" content="#eef0ea">',
    '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d100e">',
    '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
    '<link rel="canonical" href="https://leonisaurov.github.io/seis-tonos/' .. (o.pagina or "") .. '">',
    -- Las dos tipografías viajan con el sitio (`public/fonts`, copiadas al
    -- build): una página sin servidor no debería pedirle la letra a Google.
    '<link rel="preload" href="fonts/instrument-sans-latin.woff2" as="font" type="font/woff2" crossorigin>',
    '<link rel="preload" href="fonts/bricolage-grotesque-latin.woff2" as="font" type="font/woff2" crossorigin>',
  }, "\n")
end

-- El mapa del sitio. Tres archivos planos (`index.html`, `cantones.html`,
-- `guqin.html`) a propósito: el audio se referencia con rutas relativas
-- (`audio/x.wav`) y GitHub Pages sirve todo bajo `/seis-tonos/`, así que una
-- subcarpeta obligaría a repasar las 67 rutas y los marcos de `qin.lua`.
local SECCIONES = {
  { "index.html", "Inicio", "inicio" },
  { "cantones.html", "Cantonés", "canton" },
  { "guqin.html", "Guqin", "guqin" },
}

function page.nav(activa)
  local piezas = {}
  for _, s in ipairs(SECCIONES) do
    piezas[#piezas + 1] = '<a href="' .. s[1] .. '"'
      .. (s[3] == activa and ' aria-current="page"' or "") .. ">" .. s[2] .. "</a>"
  end
  return table.concat({
    '<nav class="nav nav-sitio" aria-label="Secciones del sitio">',
    table.concat(piezas, ""),
    '</nav>',
  }, "\n")
end

-- ---------- estilos ----------

function page.styles()
  return [==[
@font-face {
  font-family: "Instrument Sans";
  font-style: normal;
  font-weight: 400 600;
  font-stretch: 100%;
  font-display: swap;
  src: url("fonts/instrument-sans-latin.woff2") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA,
    U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193,
    U+2212, U+2215, U+FEFF, U+FFFD;
}
@font-face {
  font-family: "Bricolage Grotesque";
  font-style: normal;
  font-weight: 400 700;
  font-stretch: 100%;
  font-display: swap;
  src: url("fonts/bricolage-grotesque-latin.woff2") format("woff2");
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA,
    U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193,
    U+2212, U+2215, U+FEFF, U+FFFD;
}

:root {
  --paper: #eef0ea;
  --surface: #fafbf6;
  --ink: #12160f;
  --ink-2: #4a5142;
  --muted: #616a56;
  --rule: #d5dbce;
  --rule-strong: #b6bfaa;
  --p1: #2f4d63;
  --p2: #3a7078;
  --p3: #5c8a5e;
  --p4: #b08533;
  --p5: #bf5a3a;
  --focus: #bf5a3a;
  --shadow: 0 1px 0 rgba(18,22,15,.04), 0 24px 48px -32px rgba(18,22,15,.35);
  --qin-wood-1: #6d4a2f;
  --qin-wood-2: #54341f;
  --qin-wood-3: #452a18;
  --qin-wood-4: #33200f;
  --qin-top-1: #a8794a;
  --qin-top-2: #7a4f2c;
  --qin-edge: #2a180d;
  --qin-grain: #2a180d;
  --qin-bridge: #24150c;
  --qin-hui: #e8d3ae;
  --qin-str-1: #d8c9a6;
  --qin-str-2: #fdf3d9;
  --qin-shadow: #140c06;
  --qin-dot: rgba(255, 246, 224, .62);
  --qin-dot-hot: #fff3cf;
  --qin-glow: rgba(255, 236, 190, .34);
  --qin-label: #f2e3c4;
  --qin-sheen: #c79a67;
  --qin-side: #2e1a0e;
  --qin-crack: #1d1008;
  --qin-hole: #170c05;
  --display: "Bricolage Grotesque", "Instrument Sans", ui-sans-serif, system-ui, sans-serif;
  --sans: "Instrument Sans", ui-sans-serif, system-ui, -apple-system, sans-serif;
}

@media (prefers-color-scheme: dark) {
  :root {
    --paper: #0d100e;
    --surface: #151a17;
    --ink: #edf0e7;
    --ink-2: #b7bfae;
    --muted: #9aa392;
    --rule: #29312b;
    --rule-strong: #3b453d;
    --p1: #7fa8c2;
    --p2: #6cb2b2;
    --p3: #92c08a;
    --p4: #d9af5f;
    --p5: #e58b69;
    --focus: #e58b69;
    --shadow: 0 0 0 1px rgba(255,255,255,.02), 0 30px 60px -40px rgba(0,0,0,.9);
    --qin-wood-1: #7b5535;
    --qin-wood-2: #5d3d24;
    --qin-wood-3: #4b301b;
    --qin-wood-4: #381f10;
    --qin-top-1: #b98a58;
    --qin-top-2: #86593a;
    --qin-edge: #1a0f07;
    --qin-grain: #1d1109;
    --qin-bridge: #180d06;
    --qin-hui: #f0dcb8;
    --qin-str-1: #e2d3ae;
    --qin-str-2: #fff8e2;
    --qin-shadow: #000;
    --qin-dot: rgba(255, 248, 230, .62);
    --qin-dot-hot: #fff6dd;
    --qin-glow: rgba(255, 240, 205, .36);
    --qin-label: #f6e8ca;
    --qin-sheen: #d3a674;
    --qin-side: #24140a;
    --qin-crack: #150b05;
    --qin-hole: #0d0603;
  }
}

*, *::before, *::after { box-sizing: border-box; }

html {
  overflow-x: clip;
  scroll-behavior: smooth;
  scroll-padding-top: 18px;
  -webkit-text-size-adjust: 100%;
}

body {
  margin: 0;
  overflow-x: clip;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--sans);
  font-size: 17px;
  line-height: 1.62;
  font-weight: 400;
  -webkit-font-smoothing: antialiased;
}

.wrap {
  width: 100%;
  max-width: 1020px;
  margin: 0 auto;
  padding: 0 clamp(20px, 5vw, 44px);
}

a { color: inherit; }

h1, h2, h3 { text-wrap: balance; margin: 0; }

:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 3px;
  border-radius: 3px;
}

/* ---------- cabecera ---------- */

.masthead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px 24px;
  flex-wrap: wrap;
  padding-top: 22px;
  padding-bottom: 22px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  text-decoration: none;
}
.brand svg { display: block; }
.brand .name {
  font-family: var(--display);
  font-size: 17px;
  font-weight: 500;
  letter-spacing: -.005em;
  line-height: 1.15;
}
.brand .name small {
  display: block;
  font-family: var(--sans);
  font-size: 12px;
  font-weight: 400;
  letter-spacing: .01em;
  color: var(--muted);
}

.nav {
  display: flex;
  gap: 2px;
  flex-wrap: wrap;
}
.nav a {
  font-size: 14px;
  text-decoration: none;
  color: var(--ink-2);
  padding: 6px 11px;
  border-radius: 5px;
  transition: background 140ms ease, color 140ms ease;
}
.nav a:hover { background: var(--surface); color: var(--ink); }

/* ---------- portada ---------- */

.hero { padding-top: clamp(26px, 5vw, 54px); }

.eyebrow {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 18px;
  font-size: 14px;
  color: var(--muted);
}
.eyebrow::before {
  content: "";
  width: 26px;
  height: 1px;
  background: var(--rule-strong);
}

h1.hero-title {
  font-family: var(--display);
  font-weight: 500;
  font-size: clamp(36px, 6.4vw, 70px);
  line-height: 1.04;
  letter-spacing: -.032em;
  max-width: 19ch;
  margin: 0 0 22px;
}
h1.hero-title em {
  font-style: normal;
  color: var(--p5);
}

.hero-lede {
  max-width: 48ch;
  margin: 0;
  font-size: clamp(17px, 2vw, 19px);
  color: var(--ink-2);
  line-height: 1.62;
}

/* ---------- el gráfico ---------- */

.panel {
  margin-top: clamp(30px, 5vw, 48px);
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: 10px;
  box-shadow: var(--shadow);
  padding: clamp(18px, 3vw, 30px) clamp(14px, 3vw, 30px);
  background-image: radial-gradient(var(--rule) 1px, transparent 1px);
  background-size: 22px 22px;
  background-position: -1px -1px;
}

.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px 20px;
  flex-wrap: wrap;
  margin-bottom: 14px;
  background: var(--surface);
}
.panel-head h2 {
  font-family: var(--display);
  font-size: clamp(19px, 2.4vw, 23px);
  font-weight: 500;
  letter-spacing: -.012em;
}
.panel-head p {
  margin: 0;
  font-size: 14px;
  color: var(--muted);
}

.chart { width: 100%; height: auto; display: block; }
.chart-narrow { display: none; }
@media (max-width: 720px) {
  .chart-wide { display: none; }
  .chart-narrow { display: block; }
}

.chart .grid { stroke: var(--rule); stroke-width: 1; }
.chart .grid-strong { stroke: var(--rule-strong); stroke-dasharray: 2 5; }
.chart .tick {
  font-family: var(--display);
  font-size: 22px;
  font-weight: 500;
}
.chart .scale-cap {
  font-family: var(--sans);
  font-size: 15px;
  letter-spacing: .14em;
  text-transform: uppercase;
  fill: var(--muted);
}
.chart .guide { stroke: var(--rule); stroke-width: 1; stroke-dasharray: 1 7; }
.chart .hit {
  fill: transparent;
  transition: fill 150ms ease;
}
.chart .col:hover .hit { fill: color-mix(in srgb, var(--ink) 4%, transparent); }
.chart .col:focus-visible { outline: none; }
.chart .col:focus-visible .hit {
  stroke: var(--focus);
  stroke-width: 2;
  fill: color-mix(in srgb, var(--focus) 6%, transparent);
}
.chart .trace {
  fill: none;
  stroke-width: 4;
  stroke-linecap: round;
  transition: stroke-width 150ms ease;
}
.chart .col:hover .trace,
.chart .col:focus-visible .trace { stroke-width: 6; }
.chart .end { transition: r 150ms ease; }
.chart .col:hover .end { r: 6.5; }
.chart .tnum {
  font-family: var(--display);
  font-size: 19px;
  font-weight: 500;
  fill: var(--ink);
}
.chart .tsyl {
  font-family: var(--sans);
  font-size: 13px;
  fill: var(--muted);
  letter-spacing: .02em;
}

.legend {
  display: flex;
  align-items: center;
  gap: 8px 18px;
  flex-wrap: wrap;
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--muted);
}
.legend span { display: inline-flex; align-items: center; gap: 7px; }
.legend i {
  width: 22px;
  height: 3px;
  border-radius: 2px;
  display: inline-block;
}
.legend .l1 { background: var(--p1); }
.legend .l3 { background: var(--p3); }
.legend .l5 { background: var(--p5); }

/* ---------- títulos de sección ---------- */

.section { padding-top: clamp(48px, 8vw, 82px); }

.section-head {
  display: grid;
  gap: 6px;
  margin-bottom: 26px;
}
.section-head h2 {
  font-family: var(--display);
  font-weight: 500;
  font-size: clamp(26px, 3.8vw, 38px);
  letter-spacing: -.025em;
  line-height: 1.05;
}
.section-head p {
  margin: 0;
  color: var(--ink-2);
  max-width: 52ch;
}

/* ---------- fichas de los tonos ---------- */

.tones { border-top: 1px solid var(--rule-strong); }

.tone {
  display: grid;
  grid-template-columns: 3.2rem 6.5rem minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px 20px;
  padding: 22px 0;
  border-bottom: 1px solid var(--rule);
}

.tone-num {
  font-family: var(--display);
  font-size: 30px;
  font-weight: 500;
  line-height: 1;
  letter-spacing: -.04em;
  padding-top: 2px;
  font-variant-numeric: tabular-nums;
}

.tone-spark { padding-top: 4px; }
.spark { display: block; width: 104px; height: 52px; }
.spark .spark-base { stroke: var(--rule); stroke-width: 1; }
.spark path { fill: none; stroke-width: 3; stroke-linecap: round; }

.tone-main { min-width: 0; }
.tone-name {
  font-family: var(--display);
  font-size: 21px;
  font-weight: 500;
  letter-spacing: -.012em;
  line-height: 1.2;
}
.tone-meta {
  margin: 4px 0 0;
  font-size: 13.5px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.tone-meta b {
  font-weight: 500;
  color: var(--ink-2);
}
.tone-note {
  margin: 9px 0 0;
  font-size: 16px;
  color: var(--ink-2);
  max-width: 44ch;
}

.tone-audio { padding-top: 1px; }
.tone-audio audio {
  display: block;
  width: 176px;
  height: 34px;
}
.tone-audio .audio-note {
  display: block;
  margin-top: 5px;
  font-size: 12px;
  color: var(--muted);
}

/* ---------- audio grande ---------- */

.listen {
  margin-top: clamp(34px, 6vw, 60px);
}

.listen-head {
  display: grid;
  gap: 6px;
  margin-bottom: 22px;
}
.listen-head h2 {
  font-family: var(--display);
  font-weight: 500;
  font-size: clamp(26px, 3.8vw, 38px);
  letter-spacing: -.025em;
  line-height: 1.05;
}
.listen-head p {
  margin: 0;
  color: var(--ink-2);
  max-width: 54ch;
}

/* --- la pieza larga --- */

.piece {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  align-items: center;
  gap: 18px 26px;
  padding: 22px clamp(16px, 3vw, 26px);
  background: var(--surface);
  border: 1px solid var(--rule);
  border-radius: 10px;
  box-shadow: var(--shadow);
}
.piece-text h3 {
  font-family: var(--display);
  font-size: 21px;
  font-weight: 500;
  letter-spacing: -.012em;
}
.piece-text p {
  margin: 5px 0 0;
  font-size: 15px;
  color: var(--ink-2);
  max-width: 46ch;
}
.piece audio {
  display: block;
  width: 300px;
  max-width: 100%;
  height: 36px;
}

/* --- la escalera de alturas --- */

.holds {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 1px;
  margin-top: 14px;
  background: var(--rule);
  border: 1px solid var(--rule);
  border-radius: 10px;
  overflow: hidden;
}
.hold {
  background: var(--surface);
  padding: 16px 16px 14px;
  display: grid;
  gap: 9px;
}
.hold-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.hold-top b {
  font-family: var(--display);
  font-size: 19px;
  font-weight: 500;
  letter-spacing: -.02em;
}
.hold-top span {
  font-size: 12.5px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.hold-rung {
  display: flex;
  gap: 3px;
  height: 4px;
}
.hold-rung i {
  flex: 1;
  border-radius: 2px;
  background: var(--rule);
}
.hold-rung i.on { background: currentColor; }
.hold audio {
  display: block;
  width: 100%;
  height: 30px;
}

/* --- el guqin, que se toca --- */

.guqin-title {
  margin: 38px 0 0;
  font-family: var(--display);
  font-size: clamp(19px, 2.2vw, 24px);
  font-weight: 600;
  letter-spacing: -.01em;
}
.guqin-lede {
  margin: 6px 0 0;
  font-size: 15px;
  color: var(--ink-2);
  max-width: 56ch;
}
.qin {
  position: relative;
  margin-top: 14px;
  padding: 10px 8px;
  border: 1px solid var(--rule);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.qin-svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
/* Los nombres de las cuerdas quedan a la izquierda del instrumento, sobre el
   fondo de la página, así que usan los colores del texto. */
.qin-svg .qin-name {
  font-family: var(--sans);
  font-size: 12.5px;
  font-weight: 600;
  fill: var(--ink-2);
  letter-spacing: .01em;
}
.qin-svg .qin-hz {
  font-weight: 400;
  font-size: 11px;
  fill: var(--muted);
}

/* Las zonas táctiles viven encima del dibujo, no dentro: un SVG no puede
   contener un iframe. */
.qin-keys {
  position: absolute;
  inset: 10px 8px;
  pointer-events: none;
}
.qin-hit {
  position: absolute;
  transform: translate(-50%, -50%);
  /* Nunca por debajo de lo que acierta un dedo, aunque el dibujo se encoja. */
  min-width: 24px;
  min-height: 24px;
  display: grid;
  place-items: center;
  pointer-events: auto;
  text-decoration: none;
  border-radius: 50%;
  -webkit-tap-highlight-color: transparent;
}
.qin-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--qin-dot);
  box-shadow: 0 0 0 1.5px rgba(0, 0, 0, .35), inset 0 0 0 1px rgba(255, 255, 255, .5);
  transition: transform .12s ease, box-shadow .18s ease, background .18s ease;
}
.qin-hit:hover .qin-dot,
.qin-hit:focus-visible .qin-dot {
  background: var(--qin-dot-hot);
  box-shadow: 0 0 0 6px var(--qin-glow);
  transform: scale(1.15);
}
.qin-hit:active .qin-dot {
  transform: scale(1.4);
  box-shadow: 0 0 0 9px var(--qin-glow);
}
.qin-hit:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

.qin-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  padding: 10px 2px 2px;
  font-size: 11.5px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.qin-chip {
  padding: 2px 6px;
  border: 1px solid var(--rule);
  border-radius: 5px;
  background: var(--paper);
}
.qin-chip b { color: var(--ink-2); font-weight: 600; }

.qin-narrow { display: none; }
@media (max-width: 720px) {
  .qin-wide { display: none; }
  .qin-narrow { display: block; }
  .qin-dot { width: 18px; height: 18px; }
  .qin-hit { min-width: 32px; min-height: 32px; }
}

/* El altavoz del instrumento: marcos diminutos y transparentes, pero
   presentes. No se ocultan con `display:none` porque el navegador deja de
   cargarlos, y entonces no sonarían. */
.qin-frames {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 1px;
  height: 1px;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
}
.qin-frames iframe {
  width: 1px;
  height: 1px;
  border: 0;
  display: block;
}

.listen-note {
  margin: 14px 0 0;
  font-size: 13.5px;
  color: var(--muted);
  max-width: 62ch;
}

@media (max-width: 720px) {
  .piece { grid-template-columns: minmax(0, 1fr); }
  .piece audio { width: 100%; }
}

/* ---------- familias ---------- */

.families {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 0;
  border-top: 1px solid var(--rule-strong);
  border-bottom: 1px solid var(--rule-strong);
}
.family {
  padding: 20px 22px 22px;
  border-left: 1px solid var(--rule);
}
.family:first-child { border-left: 0; padding-left: 0; }
.family .feet {
  display: flex;
  gap: 4px;
  margin-bottom: 12px;
}
.family .feet i {
  width: 18px;
  height: 3px;
  border-radius: 2px;
}
.family h3 {
  font-family: var(--display);
  font-size: 18px;
  font-weight: 500;
  letter-spacing: -.01em;
}
.family p {
  margin: 6px 0 0;
  font-size: 15px;
  color: var(--ink-2);
}
.family .n {
  display: block;
  margin-top: 12px;
  font-family: var(--display);
  font-size: 14px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

/* ---------- práctica ---------- */

.qa {
  display: grid;
  grid-template-columns: 2.4rem minmax(0, 1fr);
  gap: 4px 16px;
  padding: 20px 0;
  border-top: 1px solid var(--rule);
}
.qa:last-of-type { border-bottom: 1px solid var(--rule); }

.qa .qn {
  font-family: var(--display);
  font-size: 15px;
  font-weight: 500;
  color: var(--muted);
  padding-top: 3px;
  font-variant-numeric: tabular-nums;
}
.qa-body { min-width: 0; }
.qa h3 {
  font-family: var(--sans);
  font-size: 17px;
  font-weight: 500;
  line-height: 1.45;
}

.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 13px;
}
.choices label {
  position: relative;
  cursor: pointer;
  border: 1px solid var(--rule-strong);
  background: var(--surface);
  border-radius: 6px;
  padding: 7px 15px;
  font-size: 15px;
  transition: background 130ms ease, border-color 130ms ease, color 130ms ease;
}
.choices label:hover { border-color: var(--ink-2); }
.choices input {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  cursor: pointer;
}
.choices label:has(input:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.choices label:has(input:checked) {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--paper);
}

details {
  margin-top: 14px;
  font-size: 15px;
}
summary {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--ink-2);
  font-size: 14px;
  padding: 4px 0;
  list-style: none;
  border-bottom: 1px solid var(--rule-strong);
}
summary::-webkit-details-marker { display: none; }
summary::after {
  content: "+";
  font-family: var(--display);
  font-size: 16px;
  line-height: 1;
  color: var(--muted);
}
details[open] summary { color: var(--ink); border-bottom-color: var(--ink); }
details[open] summary::after { content: "–"; }
details p {
  margin: 12px 0 0;
  color: var(--ink-2);
  max-width: 52ch;
  padding-left: 14px;
  border-left: 2px solid var(--p4);
}

/* ---------- palabras ---------- */

.words {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 1px;
  background: var(--rule);
  border: 1px solid var(--rule);
  border-radius: 8px;
  overflow: hidden;
}
.word {
  background: var(--surface);
  padding: 15px 17px 16px;
}
.word b {
  display: block;
  font-family: var(--display);
  font-size: 20px;
  font-weight: 500;
  letter-spacing: -.015em;
  font-variant-numeric: tabular-nums;
}
.word .bar {
  display: block;
  width: 26px;
  height: 3px;
  border-radius: 2px;
  margin: 9px 0 8px;
}
.word em {
  font-style: normal;
  color: var(--ink-2);
  font-size: 15px;
}
.word audio {
  display: block;
  width: 100%;
  height: 30px;
  margin-top: 10px;
}

/* ---------- pie ---------- */

footer {
  margin-top: clamp(52px, 8vw, 88px);
  border-top: 1px solid var(--rule-strong);
  padding: 24px 0 60px;
  display: flex;
  justify-content: space-between;
  gap: 10px 30px;
  flex-wrap: wrap;
  font-size: 13.5px;
  color: var(--muted);
}
footer p { margin: 0; }
footer strong { color: var(--ink-2); font-weight: 500; }

/* ---------- el sitio: prosa, fichas, cronología ---------- */

/* Tres páginas comparten los estilos: el cantonés ya tenía los suyos; esto es lo
   que necesitan el índice y el guqin, que son sobre todo texto largo. */

.hanzi {
  font-family: "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", "Noto Serif SC",
    "STSong", "SimSun", serif;
  font-weight: 400;
}

/* El enlace de salto sólo se ve al enfocarlo con el teclado. */
.salto {
  position: absolute;
  left: 12px;
  top: -60px;
  z-index: 20;
  padding: 10px 16px;
  border-radius: 6px;
  background: var(--ink);
  color: var(--paper);
  font: 500 14px/1.2 var(--display);
  transition: top 120ms ease;
}
.salto:focus { top: 12px; }
main:focus { outline: none; }

.prosa { max-width: 64ch; }
.prosa p { margin: 0 0 1.1em; }
.prosa p:last-child { margin-bottom: 0; }
.prosa h3 {
  font-family: "Bricolage Grotesque", system-ui, sans-serif;
  font-size: clamp(19px, 2.2vw, 23px);
  font-weight: 600;
  letter-spacing: -0.012em;
  margin: 2.1em 0 .55em;
}
.prosa h3:first-child { margin-top: 0; }
.prosa strong { font-weight: 600; color: var(--ink); }
.prosa a { color: var(--p1); text-decoration-thickness: 1px; text-underline-offset: 3px; }

/* Ficha de término: ideograma, lectura, glosa. Una rejilla para que el chino no
   quede como adorno dentro de un paréntesis. */
.ficha {
  display: grid;
  grid-template-columns: minmax(64px, auto) minmax(0, 1fr);
  gap: 2px 18px;
  margin: 0;
  padding: 4px 0 0;
}
.ficha > div {
  display: contents;
}
.ficha dt {
  font-family: "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", "Noto Serif SC", serif;
  font-size: 26px;
  line-height: 1.25;
  color: var(--ink);
  padding-top: 14px;
  border-top: 1px solid var(--rule);
  white-space: nowrap;
}
.ficha dd {
  margin: 0;
  padding: 14px 0 16px;
  border-top: 1px solid var(--rule);
  font-size: 15.5px;
  color: var(--ink-2);
}
.ficha .lec {
  display: block;
  font-size: 12.5px;
  letter-spacing: .07em;
  text-transform: uppercase;
  color: var(--muted);
  margin-bottom: 4px;
}

/* Las cinco alturas / los tres timbres: una fila por elemento, con su audio. */
.fila-sonido {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 11px 0;
  border-bottom: 1px solid var(--rule);
}
.fila-sonido:last-child { border-bottom: 0; }
.fila-sonido .num {
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  font-size: 13px;
  min-width: 1.6em;
}
.fila-sonido .txt { flex: 1; min-width: 0; }

/* Tarjetas del índice. */
.tarjetas {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  gap: 18px;
  margin-top: 26px;
}
.tarjeta {
  display: block;
  border: 1px solid var(--rule-strong);
  border-radius: 14px;
  background: var(--surface);
  padding: 22px 22px 20px;
  text-decoration: none;
  color: inherit;
  box-shadow: var(--shadow);
  transition: transform .18s ease, border-color .18s ease;
}
.tarjeta:hover { transform: translateY(-2px); border-color: var(--ink-2); }
.tarjeta:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.tarjeta .kicker {
  font-size: 12px;
  letter-spacing: .1em;
  text-transform: uppercase;
  color: var(--muted);
}
.tarjeta h3 {
  font-family: "Bricolage Grotesque", system-ui, sans-serif;
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.015em;
  margin: 6px 0 8px;
}
.tarjeta p { margin: 0; color: var(--ink-2); font-size: 15.5px; }

/* Cronología: una línea por hito, con la fecha tabular a la izquierda. */
.crono { list-style: none; margin: 0; padding: 0; }
.crono li {
  display: grid;
  grid-template-columns: minmax(96px, auto) minmax(0, 1fr);
  gap: 20px;
  padding: 13px 0;
  border-bottom: 1px solid var(--rule);
  font-size: 15.5px;
}
.crono li:last-child { border-bottom: 0; }
.crono .cuando {
  font-variant-numeric: tabular-nums;
  color: var(--p1);
  font-weight: 600;
  white-space: nowrap;
}

.nota {
  border-left: 2px solid var(--p4);
  padding: 2px 0 2px 16px;
  color: var(--muted);
  font-size: 15px;
  max-width: 60ch;
}

/* El navegador de sitio: marca a la izquierda, tres enlaces a la derecha. */
.nav-sitio a[aria-current="page"] {
  color: var(--ink);
  border-bottom-color: var(--ink);
}

/* ---------- pantallas pequeñas ---------- */

@media (max-width: 720px) {
  body { font-size: 16px; }

  .tone {
    grid-template-columns: 2rem minmax(0, 1fr);
    grid-template-areas:
      "num main"
      "audio audio";
    gap: 2px 12px;
    row-gap: 14px;
  }
  .tone-num { grid-area: num; font-size: 24px; }
  .tone-spark { display: none; }
  .tone-main { grid-area: main; }
  .tone-audio { grid-area: audio; padding-left: 0; }
  .tone-audio audio { width: 100%; max-width: 260px; }

  .family { border-left: 0; padding-left: 0; border-top: 1px solid var(--rule); }
  .family:first-child { border-top: 0; }

  .qa { grid-template-columns: minmax(0, 1fr); }
  .qa .qn { padding-top: 0; }

  .chart .scale-cap { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  * { transition: none !important; animation: none !important; }
}
]==]
end

-- ---------- piezas ----------

local function mark()
  -- Cinco líneas: la escala de altura, de grave a agudo.
  return table.concat({
    '<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true" focusable="false">',
    '<g stroke-linecap="round" stroke-width="2.4">',
    '<line x1="2" y1="22" x2="24" y2="22" stroke="var(--p1)"/>',
    '<line x1="2" y1="17.5" x2="24" y2="17.5" stroke="var(--p2)"/>',
    '<line x1="2" y1="13" x2="24" y2="13" stroke="var(--p3)"/>',
    '<line x1="2" y1="8.5" x2="24" y2="8.5" stroke="var(--p4)"/>',
    '<line x1="2" y1="4" x2="24" y2="4" stroke="var(--p5)"/>',
    '</g></svg>',
  }, "")
end

function page.masthead(o)
  o = o or {}
  return table.concat({
    '<header class="masthead wrap">',
    '<a class="brand" href="index.html" aria-label="Inicio del sitio">',
    mark(),
    '<span class="name">Seis tonos<small>cultura china</small></span>',
    '</a>',
    page.nav(o.activa),
    '</header>',
  }, "\n")
end

function page.hero()
  return table.concat({
    '<section class="wrap hero" id="inicio">',
    '<p class="eyebrow">Cantonés · jyutping</p>',
    '<h1 class="hero-title">Seis melodías caben dentro de una sola sílaba.</h1>',
    '<p class="hero-lede">En cantonés la altura de la voz no es adorno: forma parte de la palabra. Con las mismas letras, <em style="font-style:normal;font-weight:500">si</em>, se dicen seis cosas distintas, y lo único que cambia es la música.</p>',
    '</section>',
  }, "\n")
end

function page.chartPanel()
  return table.concat({
    '<section class="wrap" id="contornos">',
    '<div class="panel">',
    '<div class="panel-head">',
    '<h2>Cómo se mueve cada voz</h2>',
    '<p>La línea sube y baja igual que tu voz.</p>',
    '</div>',
    chart.render("wide"),
    chart.render("narrow"),
    '<p class="legend">',
    '<span><i class="l1"></i>grave</span>',
    '<span><i class="l3"></i>medio</span>',
    '<span><i class="l5"></i>agudo</span>',
    '<span>Toca un tono para ir a su ficha.</span>',
    '</p>',
    '</div>',
    '</section>',
  }, "\n")
end

function page.tones()
  local rows = map(data.tones, function(t)
    return string.format([[
<article class="tone" id="tono-%d">
  <div class="tone-num" style="color:%s">%d</div>
  <div class="tone-spark">%s</div>
  <div class="tone-main">
    <h3 class="tone-name">%s</h3>
    <p class="tone-meta">%s &nbsp; /%s/ &nbsp; <b>%s</b></p>
    <p class="tone-note">%s</p>
  </div>
  <div class="tone-audio">
    <audio controls preload="none" src="audio/tone-%d.wav" aria-label="Escuchar el tono %d, %s"></audio>
    <span class="audio-note">2,2 s</span>
  </div>
</article>
]],
      t.tone, pitchColor(t.start), t.tone, chart.spark(t),
      esc(t.name), esc(t.jyut), esc(t.ipa), esc(t.word), esc(t.note),
      t.tone, t.tone, esc(t.name))
  end)
  return table.concat({
    '<section class="wrap section" id="tonos">',
    '<div class="section-head">',
    '<h2>Los seis tonos</h2>',
    '<p>Todos con la misma sílaba. El número que llevan al lado es el que verás escrito en los diccionarios: si1, si2…</p>',
    '</div>',
    '<div class="tones">',
    table.concat(rows, "\n"),
    '</div>',
    '</section>',
  }, "\n")
end

function page.families()
  local cards = map(data.families, function(f)
    local feet = {}
    -- una rayita por tono de la familia, con su color de partida
    for _, n in ipairs(f.list) do
      local tone = nil
      for _, t in ipairs(data.tones) do
        if t.tone == n then tone = t end
      end
      if tone then
        feet[#feet + 1] = string.format('<i style="background:%s"></i>', pitchColor(tone.start))
      end
    end
    return string.format([[
<div class="family">
  <span class="feet">%s</span>
  <h3>%s</h3>
  <p>%s</p>
  <span class="n">tono %s</span>
</div>
]], table.concat(feet), esc(f.name), esc(f.text), esc(f.tones))
  end)
  return table.concat({
    '<section class="wrap section">',
    '<div class="section-head">',
    '<h2>Tres familias</h2>',
    '<p>Dos formas de quedarse quieto, dos de subir y una de bajar. Si recuerdas a qué familia pertenece un tono, ya sabes hacia dónde va.</p>',
    '</div>',
    '<div class="families">',
    table.concat(cards, "\n"),
    '</div>',
    '</section>',
  }, "\n")
end

--[[
  El bloque de escucha: una pieza que se repite, la escalera de alturas para
  afinar el oído y las seis melodías tocadas con guqin.
]]
function page.listen()
  local holds = {}
  for level = 1, 5 do
    local rungs = {}
    for r = 1, 5 do
      rungs[#rungs + 1] = string.format('<i%s></i>', r == level and ' class="on"' or "")
    end
    holds[#holds + 1] = string.format([[
<div class="hold" style="color:%s">
  <div class="hold-top"><b>%d</b><span>%s · %d Hz</span></div>
  <div class="hold-rung">%s</div>
  <audio controls loop preload="none" src="audio/hold-%d.wav" aria-label="Altura %d, en bucle"></audio>
</div>
]], pitchColor(level), level, NOTE[level], HZ[level], table.concat(rungs, ""), level, level)
  end

  return table.concat({
    '<section class="wrap listen" id="escucha">',
    '<div class="listen-head">',
    '<h2>Escuchar hasta que se pegue</h2>',
    '<p>El oído aprende comparando. Aquí tienes una melodía que se repite sola, las cinco alturas de la escala para cantar encima y los seis contornos tocados con un guqin.</p>',
    '</div>',

    '<div class="piece">',
    '<div class="piece-text">',
    '<h3>Una melodía con los seis, en bucle</h3>',
    '<p>Once segundos de guqin con los seis contornos, del 1 al 6, cada uno dejando sonar su cola sobre el siguiente y un bordón de la2 debajo. Déjala de fondo mientras lees: al repetirse, el orden se queda.</p>',
    '</div>',
    '<audio controls loop preload="none" src="audio/pieza.wav" aria-label="Los seis tonos seguidos, en bucle"></audio>',
    '</div>',

    '<div class="holds">',
    table.concat(holds, "\n"),
    '</div>',
    '<p class="listen-note">Las cinco alturas son la escala pentatónica de la menor (la2, do3, mi3, sol3, la3). Cada una se repite sin fin y sin costura: puedes dejarla sonando y cantar por encima. La 3 y la 5 son las que más cuesta separar de oído.</p>',

    '<h3 class="guqin-title">Toca el guqin</h3>',
    '<p class="guqin-lede">Siete cuerdas y siete puntos en cada una. Pulsa cualquier punto y la cuerda suena ahí mismo: cerca del puente sale más brillante y corta, hacia el centro más redonda y larga. Puedes dejar varias sonando; volver a pulsar la misma la reinicia.</p>',

    partitura.render(),
    '<p class="listen-note">Elige una pieza y tócala en la partitura o en las cuerdas: la nota que suenas brilla, la siguiente late para decirte por dónde vas y en el instrumento late el punto exacto donde hay que pulsar — también parpadea la rayita dentro de la nota que sigue. Cada pieza lleva su marca de en qué punto de la cuerda suena mejor.</p>',

    qin.svg("wide"),
    qin.svg("narrow"),
    qin.frames(),
    '<p class="listen-note">El guqin es la cítara clásica de siete cuerdas. Aquí no hace falta JavaScript: cada punto es un enlace que carga su nota en un reproductor oculto, y el navegador la toca solo; la partitura funciona igual. La afinación es la de siempre, sol2 la2 do3 re3 mi3 sol3 la3, y la página entera la genera Lua.</p>',

    '</section>',
  }, "\n")
end

function page.practice()
  local body = map(data.questions, function(item, i)
    local opts = map(item.options, function(opt, j)
      return string.format(
        '<label><input type="radio" name="q%d" value="%d"><span>%s</span></label>',
        i, j, esc(opt))
    end)
    return string.format([[
<div class="qa">
  <div class="qn">%02d</div>
  <div class="qa-body">
    <h3>%s</h3>
    <div class="choices">%s</div>
    <details><summary>Ver la respuesta</summary><p>%s</p></details>
  </div>
</div>
]],
      i, esc(item.q), table.concat(opts, ""), esc(item.a))
  end)
  return table.concat({
    '<section class="wrap section" id="practica">',
    '<div class="section-head">',
    '<h2>Comprueba tu oído</h2>',
    '<p>Elige una respuesta antes de destapar la solución. No hay prisa, y equivocarse aquí no cuesta nada.</p>',
    '</div>',
    '<form>',
    table.concat(body, "\n"),
    '</form>',
    '</section>',
  }, "\n")
end

function page.words()
  local cells = map(data.words, function(w)
    local start = 3
    for _, t in ipairs(data.tones) do
      if t.tone == w.tone then start = t.start end
    end
    return string.format([[
<div class="word">
  <b>%s</b>
  <span class="bar" style="background:%s"></span>
  <em>%s</em>
  <audio controls preload="none" src="audio/word-%d.wav" aria-label="Escuchar %s"></audio>
</div>
]], esc(w.jyut), pitchColor(start), esc(w.meaning), w.tone, esc(w.jyut))
  end)
  return table.concat({
    '<section class="wrap section" id="palabras">',
    '<div class="section-head">',
    '<h2>Una sílaba, seis palabras</h2>',
    '<p><em style="font-style:normal;font-weight:500">fan</em> cambia de significado con cada tono. Ninguna de estas palabras se parece a otra: por eso el tono hay que oírlo.</p>',
    '</div>',
    '<div class="words">',
    table.concat(cells, "\n"),
    '</div>',
    '</section>',
  }, "\n")
end

-- El pie es igual en las tres páginas: por eso no habla de programas concretos
-- (la portada no tiene guqin) ni de piezas. El audio se sintetiza en el build,
-- no lo sirve ningún servidor; decirlo al revés contradecía al índice y al README.
function page.footer()
  return table.concat({
    '<footer class="wrap">',
    '<p><strong>Seis tonos del cantonés.</strong> ' .. esc(client.summary()) .. '</p>',
    '<p>El audio de cada tono se sintetiza en el build; la página se sirve estática.</p>',
    '</footer>',
  }, "\n")
end

-- ---------- documento ----------

-- El armazón común: cabecera, estilos, navegador de sitio y cuerpo. Cada página
-- pasa su `cuerpo` y lo que quiera añadir de CSS; lo otro es idéntico en las tres,
-- que es lo que permite seguir comparando byte a byte los dos modos.
function page.doc(o)
  local html = table.concat({
    '<!doctype html>',
    '<html lang="es">',
    '<head>',
    page.head(o),
    client.head(),
    '<style>',
    page.styles(),
    o.css or "",
    partitura.css(),
    client.css(),
    '</style>',
    '</head>',
    '<body>',
    '<a class="salto" href="#contenido">Saltar al contenido</a>',
    page.masthead(o),
    '<main id="contenido" tabindex="-1">',
    o.cuerpo,
    '</main>',
    o.pie or page.footer(),
    '</body>',
    '</html>',
  }, "\n")
  -- Los caracteres chinos van marcados con `lang="zh"` para que un lector de
  -- pantalla no los lea con la fonética del español. Se hace aquí, en un solo
  -- sitio, porque el marcado sale de tres archivos y con dos formas de comillas.
  return (string.gsub(html, '(<[%w]+ class="[^"]*hanzi[^"]*")', '%1 lang="zh"'))
end

function page.render()
  return page.doc({
    activa = "canton",
    pagina = "cantones.html",
    imagen = "og-tonos.png",
    cuerpo = table.concat({
      page.hero(),
      page.chartPanel(),
      page.listen(),
      page.tones(),
      page.families(),
      page.practice(),
      page.words(),
    }, "\n"),
  })
end

return page
