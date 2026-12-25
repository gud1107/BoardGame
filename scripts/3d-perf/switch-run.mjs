#!/usr/bin/env node
/**
 * Quality-switch experiment (opt-in, not part of `npm test`): how long does an 8-player Avalon
 * table freeze when it opens at high / low detail, and when it flips low → high mid-game?
 *
 *   node scripts/3d-perf/switch-run.mjs [throttle=1] [seconds=20] [at=8000] [modes=high,low,switch]
 *
 * Serves the bundle + public/ over http (VRMs need it) and uses the real GPU (ANGLE d3d11),
 * unlike run.mjs's software GPU, because shader compiles are what a switch costs.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "rolldown";
import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const out = path.join(os.tmpdir(), "boardgame-3d-switch");
mkdirSync(out, { recursive: true });
const THROTTLE = Number(process.argv[2]) || 1;
const SECONDS = Number(process.argv[3]) || 20;
const AT = Number(process.argv[4]) || 8000;
const MODES = (process.argv[5] || "high,low,switch").split(",");
const ENTRY = process.env.ENTRY || "switch-entry.tsx";

function findChromium() {
  const dir = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "ms-playwright");
  if (dir && existsSync(dir))
    for (const b of readdirSync(dir).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
      const p = path.join(dir, b, "chrome-win64/chrome.exe");
      if (existsSync(p)) return p;
    }
  return chromium.executablePath();
}

await build({
  input: path.join(here, ENTRY),
  cwd: root,
  logLevel: "silent",
  resolve: { alias: { "@": path.join(root, "src") } },
  transform: { jsx: "react-jsx", define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_SUPABASE_URL": '""', "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": '""' } },
  output: { file: path.join(out, "table.js"), format: "iife" },
});
writeFileSync(
  path.join(out, "table.html"),
  `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><div id="root"></div><script>
window.__log=[];window.__lt=[];new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push([e.startTime,e.duration])}).observe({type:"longtask",buffered:true});
(function(){let last=performance.now();function f(n){window.__log.push([n,n-last]);last=n;requestAnimationFrame(f)}requestAnimationFrame(f)})();
</script><script src="table.js"></script>`,
);

const types = { ".js": "text/javascript", ".html": "text/html", ".vrm": "application/octet-stream", ".glb": "model/gltf-binary", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".bvh": "text/plain" };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = ["/table.html", "/table.js"].includes(u) ? path.join(out, u) : path.join(root, "public", u);
  try {
    const body = readFileSync(file);
    res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

const browser = await chromium.launch({ executablePath: findChromium(), args: ["--no-sandbox", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  for (const mode of MODES) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const cdp = await ctx.newCDPSession(page);
    if (THROTTLE > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
    await page.goto(`http://127.0.0.1:${port}/table.html?mode=${mode}&at=${AT}&${process.env.QS || ""}`);
    await page.waitForTimeout(SECONDS * 1000);
    const { log, lt, sw, work, verdict, openedLow } = await page.evaluate(() => ({ log: window.__log, lt: window.__lt, sw: window.__switchAt ?? null, work: window.__work ?? [], verdict: localStorage.getItem("bg.gfx.verdict.v1"), openedLow: window.__openedLow ?? null }));
    const t0 = log[0][0];
    // opening: first second-long window with ≥ 70 % of a 60 fps budget
    let ready = null;
    for (let s = 0; s < SECONDS - 1 && ready === null; s += 0.25) {
      const n = log.filter(([t]) => t - t0 >= s * 1000 && t - t0 < (s + 1) * 1000).length;
      if (n >= 42) ready = s;
    }
    const openWorst = Math.round(Math.max(...log.filter(([t]) => t - t0 < (ready ?? SECONDS) * 1000 + 1000).map((r) => r[1])));
    const openLong = Math.round(lt.filter(([s]) => s - t0 < (ready ?? SECONDS) * 1000 + 1000).reduce((a, r) => a + r[1], 0));
    let switchWorst = null, switchLong = null, recoverS = null;
    if (sw) {
      const win = log.filter(([t]) => t > sw && t <= sw + 10000);
      switchWorst = Math.round(Math.max(...win.map((r) => r[1])));
      switchLong = Math.round(lt.filter(([s]) => s >= sw - 50 && s < sw + 10000).reduce((a, r) => a + r[1], 0));
      // smooth again: first second-long window after the switch with ≥ 70 % of 60 fps
      for (let s = 0.25; s < 15 && recoverS === null; s += 0.25) {
        const n = log.filter(([t]) => t >= sw + s * 1000 && t < sw + (s + 1) * 1000).length;
        if (n >= 42) recoverS = s;
      }
    }
    const tail = log.filter(([t]) => t > log[log.length - 1][0] - 5000);
    const sorted = tail.map((r) => r[1]).sort((a, b) => a - b);
    const tailFps = Math.round(tail.length / 5);
    const tailP95 = Math.round(sorted[Math.floor(sorted.length * 0.95)]);
    const wk = work.filter(([t]) => t > log[log.length - 1][0] - 5000).map((r) => r[1]).sort((a, b) => a - b);
    const workMed = wk.length ? Math.round(wk[Math.floor(wk.length / 2)] * 10) / 10 : null;
    console.log(JSON.stringify({ mode, throttle: THROTTLE, smoothFromS: ready, openWorstMs: openWorst, openLongTaskMs: openLong, switchWorstMs: switchWorst, switchLongTaskMs: switchLong, smoothAgainAfterS: recoverS, last5sFps: tailFps, last5sP95: tailP95, last5sWorkMedMs: workMed, openedLow, verdict, errors: errors.slice(0, 2) }));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
