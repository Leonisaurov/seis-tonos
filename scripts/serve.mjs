#!/usr/bin/env node
/**
 * Servidor estático mínimo para mirar la página generada.
 *
 * Ya no hay Worker: `site/` es el entregable, así que en local basta con servir
 * esos archivos. Node no trae un servidor de archivos, y no hace falta un
 * paquete: son cuatro tipos MIME y una ruta segura.
 *
 *   node scripts/serve.mjs [puerto]      (por defecto 8123)
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const puerto = Number(process.argv[2] ?? 8123);

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wav": "audio/wav",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

if (!fs.existsSync(path.join(raiz, "index.html"))) {
  console.error(`no hay site/index.html: ejecuta antes  node scripts/build-site.mjs --js`);
  process.exit(1);
}

const servidor = http.createServer((req, res) => {
  // `decodeURIComponent` lanza `URIError` con un `%` mal formado (`GET /%ZZ`) y la
  // excepción, sin capturar, mata el servidor. Un enlace roto de otra pestaña
  // bastaba. Se trata como lo que es: una petición mal formada.
  let url;
  try {
    url = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  } catch {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("petición mal formada");
    return;
  }
  let archivo = path.join(raiz, path.normalize(url === "/" ? "/index.html" : url));
  // path.normalize ya quita los "..", pero una ruta escapada sigue siendo posible
  // si el directorio raíz es un enlace.
  if (!archivo.startsWith(raiz + path.sep) && archivo !== path.join(raiz, "index.html")) {
    res.writeHead(403).end("prohibido");
    return;
  }
  if (fs.existsSync(archivo) && fs.statSync(archivo).isDirectory()) {
    archivo = path.join(archivo, "index.html");
  }
  if (!fs.existsSync(archivo)) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("no está");
    return;
  }
  const cuerpo = fs.readFileSync(archivo);
  res.writeHead(200, {
    "content-type": TIPOS[path.extname(archivo)] ?? "application/octet-stream",
    "cache-control": "no-store",
    "content-length": cuerpo.length,
  });
  res.end(cuerpo);
});

servidor.listen(puerto, () => {
  console.log(`site/ servido en http://127.0.0.1:${puerto}/  (Ctrl+C para parar)`);
});
