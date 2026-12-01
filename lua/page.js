/* Generado por scripts/build-client.mjs — no editar a mano. */
import { boot } from "./rt/boot.js?v=75ecaf6b5b";
import { main as p0 } from "./app/barrido.js";
import { main as p1 } from "./app/partitura.js";
import { main as p2 } from "./app/teclas.js";
boot([
  { name: "barrido", main: p0 },
  { name: "partitura", main: p1 },
  { name: "teclas", main: p2 },
]);
