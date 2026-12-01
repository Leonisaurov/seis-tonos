import { Interpreter } from "./interp.ts";
import { fromBytes } from "./lexer.ts";
import { pageSource } from "./luaSources.ts";

export interface Env {
  ASSETS: Fetcher;
  /** `SEIS_TONOS_STATIC = "1"` sirve la página sin el paquete JavaScript. */
  SEIS_TONOS_STATIC?: string;
}

/**
 * The Worker renders the page by running the Lua page module at request time.
 * The Lua source ships as text in luaSources.ts, so no filesystem access is
 * needed inside the Worker.
 */
export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname !== "/" && url.pathname !== "/index.html") {
      return new Response("Not found", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    try {
      const interp = new Interpreter();
      interp.loader = (name) => (name in pageSource ? pageSource[name] : null);
      // El Lua de la página decide si entra JavaScript consultando el entorno.
      interp.env = { SEIS_TONOS_STATIC: env?.SEIS_TONOS_STATIC ?? "" };
      const result = interp.loadChunk(pageSource["page.lua"]);
      const page = result[0];
      const html = fromBytes(interp.stringify(interp.callValue(interp.index(page, "render"), [])[0]));

      return new Response(html, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=300",
          "x-page-engine": "lua",
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const safe = message.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
      return new Response(
        `<!doctype html><meta charset="utf-8"><title>Lua page error</title>` +
          `<body style="font:16px/1.6 ui-monospace,monospace;background:#14161a;color:#efe9dc;padding:40px">` +
          `<h1 style="font-size:18px">The Lua page failed to render</h1>` +
          `<pre style="white-space:pre-wrap">${safe}</pre></body>`,
        { status: 500, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
  },
};
