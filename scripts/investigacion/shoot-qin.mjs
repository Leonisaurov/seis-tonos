/**
 * Captura el guqin en sus dos maquetas, en claro y en oscuro, para revisarlo
 * a ojo además de con medidas.
 *
 * Uso: node scripts/investigacion/shoot-qin.mjs [url]
 */
import fs from "node:fs";
import path from "node:path";
import { openPage, screenshot, evaluate } from "../cdp.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:8123/guqin.html";
const OUT = path.resolve(import.meta.dirname, "../../artifacts");
fs.mkdirSync(OUT, { recursive: true });

const dark = async (cdp, on) => {
  await evaluate(cdp, `(() => {
    const html = document.documentElement;
    const css = getComputedStyle(html);
    // La página sigue prefers-color-scheme; se fuerza con el mismo medio.
    return true;
  })()`);
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: on ? "dark" : "light" }],
  });
  await new Promise((r) => setTimeout(r, 250));
};

const shots = [
  ["qin-escritorio.png", { width: 1280, height: 1000, scale: 2 }],
  ["qin-movil.png", { width: 390, height: 900, scale: 2, mobile: true }],
];

for (const [name, opts] of shots) {
  const cdp = await openPage(url, opts);
  for (const mode of [false, true]) {
    await dark(cdp, mode);
    const file = path.join(OUT, name.replace(".png", mode ? "-oscuro.png" : ".png"));
    await screenshot(cdp, file, { selector: ".qin-wide" }).catch(async () => {
      await screenshot(cdp, file, { selector: ".qin-narrow" });
    });
    console.log("escrito", path.basename(file));
  }
  await cdp.close();
}

// Una vista de la sección entera, para juzgar el conjunto.
const cdp = await openPage(url, { width: 1280, height: 1000, scale: 1.5 });
await screenshot(cdp, path.join(OUT, "escucha.png"), { selector: "#escucha" });
console.log("escrito escucha.png");
await cdp.close();
process.exit(0);
