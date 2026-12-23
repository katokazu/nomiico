// 検証ページを esbuild でまとめて配信する。アプリの Web 版は作らない(モバイル専用のため)。
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const outdir = join(here, "../.build");

await build({
  entryPoints: [join(here, "main.tsx")],
  outdir,
  bundle: true,
  format: "iife",
  jsx: "automatic",
  loader: { ".b64": "text" },
  alias: { "@": join(root, "src") },
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
});

const HTML = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>検証ページ</title>
<link rel="stylesheet" href="/main.css"></head><body><div id="root"></div>
<script src="/main.js"></script></body></html>`;

const TYPES = { "/main.js": "text/javascript", "/main.css": "text/css" };

createServer(async (request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  if (pathname === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(HTML);
  } else if (TYPES[pathname]) {
    const body = await readFile(join(outdir, pathname));
    response.writeHead(200, { "content-type": `${TYPES[pathname]}; charset=utf-8` }).end(body);
  } else {
    response.writeHead(404).end();
  }
}).listen(4319, "127.0.0.1");
