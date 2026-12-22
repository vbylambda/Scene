// npm run preview: builds the site and shows it at http://localhost:4000/
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { build, ROOT } from "./build.js";

const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
const port = Number(process.env.PORT ?? 4000), dist = join(ROOT, "dist");
await build({ base: "/" });
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)), file = join(dist, path.endsWith("/") ? `${path}index.html` : path);
  try { const body = await readFile(file); res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body); }
  catch { res.writeHead(404, { "content-type": "text/html" }).end(await readFile(join(dist, "404.html"))); }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}/`));
