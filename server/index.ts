import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { handleApiRequest } from "./routes.js";
import { setupWebSocketServer } from "./ws.js";

const PORT = Number(process.env.PORT || 3000);
const CLIENT_DIST = path.resolve(process.cwd(), "dist/client");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

const server = http.createServer(async (req, res) => {
  const handled = await handleApiRequest(req, res);
  if (handled) return;

  // Servir frontend estático compilado en producción
  if (fs.existsSync(CLIENT_DIST)) {
    const reqPath = (req.url || "/").split("?")[0];
    const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, "");
    let filePath = path.join(CLIENT_DIST, safePath === "/" ? "index.html" : safePath);

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(CLIENT_DIST, "index.html");
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control":
        ext === ".html" || ext === ".webmanifest" || path.basename(filePath) === "sw.js"
          ? "no-cache"
          : "public, max-age=31536000, immutable",
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Cohort API running. Start the Vite dev server for the frontend.");
});

setupWebSocketServer(server);

server.listen(PORT, () => {
  console.log(`Study relay listening on :${PORT}`);
});
