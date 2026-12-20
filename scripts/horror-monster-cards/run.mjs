#!/usr/bin/env node
/**
 * Re-render the 📕 monster encyclopedia pictures of 공포의 엘리베이터 from the real 3D forms:
 *   node scripts/horror-monster-cards/run.mjs
 * → public/images/horror-elevator/monsters/<sign>.webp (360×480). Opt-in; not part of `npm test`.
 * Serves public/ over http (the figures load /models/vrm/*.vrm) and screenshots each form with
 * headless Chromium on the software GPU.
 */
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "rolldown";
import { chromium } from "playwright-core";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const out = path.join(os.tmpdir(), "boardgame-horror-cards");
const dest = path.join(root, "public/images/horror-elevator/monsters");
mkdirSync(out, { recursive: true });
mkdirSync(dest, { recursive: true });

function findChromium() {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH;
  const dir = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "ms-playwright");
  if (!dir || !existsSync(dir)) return null;
  for (const b of readdirSync(dir).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
    const p = path.join(dir, b, "chrome-win64/chrome.exe");
    if (existsSync(p)) return p;
  }
  return null;
}

await build({
  input: path.join(here, "entry.tsx"),
  cwd: root,
  logLevel: "silent",
  resolve: { alias: { "@": path.join(root, "src") } },
  transform: { jsx: "react-jsx", define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_SUPABASE_URL": '""', "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": '""' } },
  output: { file: path.join(out, "cards.js"), format: "iife" },
});
const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><div id="root"></div><script src="/__cards.js"></script>`;
const TYPES = { ".js": "text/javascript", ".vrm": "application/octet-stream", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".json": "application/json", ".glb": "model/gltf-binary", ".bin": "application/octet-stream" };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (u === "/") return res.writeHead(200, { "content-type": "text/html" }).end(html);
  const file = u === "/__cards.js" ? path.join(out, "cards.js") : path.join(root, "public", u);
  if (!file.startsWith(path.join(root, "public")) && u !== "/__cards.js") return res.writeHead(403).end();
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

const browser = await chromium.launch({ executablePath: findChromium(), args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 480 } });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => Array.isArray(window.__signs));
  const signs = await page.evaluate(() => window.__signs);
  const only = process.argv.slice(2);
  for (let k = 0; k < signs.length; k++) {
    if (only.length && !only.includes(signs[k])) continue;
    await page.evaluate((n) => window.__show(n), k);
    await page.waitForFunction((n) => window.__ready === n, k, { timeout: 60000 });
    await page.waitForTimeout(400);
    const body = await page.locator("canvas").screenshot();
    await page.evaluate(() => (window.__cam = "face"));
    await page.waitForTimeout(700);
    const face = await page.locator("canvas").screenshot();
    await page.evaluate(() => (window.__cam = "body"));
    // full body, the face close up in a round inset (top right)
    const R = 150;
    const mask = Buffer.from(`<svg width="${R}" height="${R}"><circle cx="${R / 2}" cy="${R / 2}" r="${R / 2 - 3}" fill="#fff"/></svg>`);
    const ring = Buffer.from(`<svg width="${R}" height="${R}"><circle cx="${R / 2}" cy="${R / 2}" r="${R / 2 - 2}" fill="none" stroke="#7f1d1d" stroke-width="4"/></svg>`);
    const inset = await sharp(face).extract({ left: 30, top: 90, width: 300, height: 300 }).resize(R, R).composite([{ input: mask, blend: "dest-in" }, { input: ring }]).png().toBuffer();
    await sharp(body).composite([{ input: inset, left: 360 - R - 8, top: 8 }]).webp({ quality: 78 }).toFile(path.join(dest, `${signs[k]}.webp`));
    console.log("✓", signs[k]);
  }
} finally {
  await browser.close();
  server.close();
}
