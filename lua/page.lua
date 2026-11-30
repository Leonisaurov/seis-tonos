--[[
  El documento completo. Cada sección es una función de Lua que devuelve HTML.
  No hay JavaScript en la página: el audio, el gráfico y el texto los produce Lua.
]]

local data = dofile("data.lua")
local chart = dofile("chart.lua")

local page = {}

local function esc(s)
  local out = tostring(s)
  out = string.gsub(out, "&", "&amp;")
  out = string.gsub(out, "<", "&lt;")
  out = string.gsub(out, ">", "&gt;")
  out = string.gsub(out, '"', "&quot;")
  return out
end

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

function page.head()
  return [==[
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Seis tonos del cantonés — una página escrita en Lua</title>
<meta name="description" content="Los seis tonos del cantonés: sus contornos, su audio y una práctica breve. La página entera la genera Lua, sin JavaScript.">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#eef0ea">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..700&family=Instrument+Sans:wght@400..600&display=swap" rel="stylesheet">
]==]
end

-- ---------- estilos ----------

function page.styles()
  return [==[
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

/* --- el guqin --- */

.guqin-title {
  margin: 34px 0 0;
  font-family: var(--display);
  font-size: clamp(19px, 2.2vw, 24px);
  font-weight: 600;
  letter-spacing: -.01em;
}
.guqin-title + .guqin {
  margin-top: 12px;
}
.guqin {
  margin-top: 14px;
  border: 1px solid var(--rule);
  border-radius: 10px;
  overflow: hidden;
  background: var(--surface);
}
.guqin-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 16px;
  padding: 11px 16px;
  border-top: 1px solid var(--rule);
}
.guqin-row:first-child { border-top: 0; }
.guqin-row .g-num {
  font-family: var(--display);
  font-size: 17px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  min-width: 1.4rem;
}
.guqin-row .g-txt {
  font-size: 14px;
  color: var(--ink-2);
  min-width: 0;
}
.guqin-row .g-txt b {
  font-weight: 500;
  color: var(--ink);
}
.guqin-row audio {
  display: block;
  width: 150px;
  height: 30px;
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
  .guqin-row {
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas: "num txt" "audio audio";
  }
  .guqin-row .g-num { grid-area: num; }
  .guqin-row .g-txt { grid-area: txt; }
  .guqin-row audio { grid-area: audio; width: 100%; margin-top: 4px; }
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

function page.masthead()
  return table.concat({
    '<header class="masthead wrap">',
    '<a class="brand" href="#inicio" aria-label="Inicio">',
    mark(),
    '<span class="name">Seis tonos<small>del cantonés</small></span>',
    '</a>',
    '<nav class="nav" aria-label="Secciones">',
    '<a href="#contornos">contornos</a>',
    '<a href="#escucha">escucha</a>',
    '<a href="#tonos">los tonos</a>',
    '<a href="#practica">práctica</a>',
    '<a href="#palabras">palabras</a>',
    '</nav>',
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
    <audio controls preload="none" src="/audio/tone-%d.wav" aria-label="Escuchar el tono %d, %s"></audio>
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
  <audio controls loop preload="none" src="/audio/hold-%d.wav" aria-label="Altura %d, en bucle"></audio>
</div>
]], pitchColor(level), level, NOTE[level], HZ[level], table.concat(rungs, ""), level, level)
  end

  local strings = map(data.tones, function(t)
    return string.format([[
<div class="guqin-row">
  <span class="g-num" style="color:%s">%d</span>
  <span class="g-txt"><b>%s</b> · %s</span>
  <audio controls preload="none" src="/audio/guqin-%d.wav" aria-label="Tono %d con guqin"></audio>
</div>
]], pitchColor(t.start), t.tone, esc(t.jyut), esc(t.name), t.tone, t.tone)
  end)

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
    '<audio controls loop preload="none" src="/audio/pieza.wav" aria-label="Los seis tonos seguidos, en bucle"></audio>',
    '</div>',

    '<div class="holds">',
    table.concat(holds, "\n"),
    '</div>',
    '<p class="listen-note">Las cinco alturas son la escala pentatónica de la menor (la2, do3, mi3, sol3, la3). Cada una se repite sin fin y sin costura: puedes dejarla sonando y cantar por encima. La 3 y la 5 son las que más cuesta separar de oído.</p>',

    '<h3 class="guqin-title">Guqin, cuerda a cuerda</h3>',
    '<div class="guqin">',
    table.concat(strings, "\n"),
    '</div>',
    '<p class="listen-note">El guqin, la cítara clásica de siete cuerdas, toca los mismos contornos con cuerda pulsada: el sonido nace del roce de la uña y se apaga solo, sin que nada lo corte. La altura es la misma que en los tonos de arriba; solo cambia el timbre.</p>',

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
  <audio controls preload="none" src="/audio/word-%d.wav" aria-label="Escuchar %s"></audio>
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

function page.footer()
  return table.concat({
    '<footer class="wrap">',
    '<p><strong>Seis tonos del cantonés.</strong> Página escrita en Lua; el navegador no ejecuta ni una línea de JavaScript.</p>',
    '<p>El audio de cada tono lo genera el servidor.</p>',
    '</footer>',
  }, "\n")
end

-- ---------- documento ----------

function page.render()
  return table.concat({
    '<!doctype html>',
    '<html lang="es">',
    '<head>',
    page.head(),
    '<style>',
    page.styles(),
    '</style>',
    '</head>',
    '<body>',
    page.masthead(),
    page.hero(),
    page.chartPanel(),
    page.listen(),
    page.tones(),
    page.families(),
    page.practice(),
    page.words(),
    page.footer(),
    '</body>',
    '</html>',
  }, "\n")
end

return page
