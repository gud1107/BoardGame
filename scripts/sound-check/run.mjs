#!/usr/bin/env node
/**
 * Loudness check for the procedural game sound suites (opt-in; not part of `npm test`).
 *
 *   node scripts/sound-check/run.mjs                 # every suite
 *   node scripts/sound-check/run.mjs windupPretend   # suites whose path/name matches
 *   SOUND_WAV=1 node scripts/sound-check/run.mjs x   # also write WAV files to listen to
 *
 * Bundles every *Sound.ts / *Bgm.ts with rolldown and renders the real suite
 * (same buses, same compressor) through an OfflineAudioContext, so a whole
 * game takes about a second instead of being recorded in real time. Reports,
 * per suite: BGM loudness at each intensity, each SFX's loudest 100 ms, peaks.
 * Loudness is K-weighted (ITU-R BS.1770), in dB. It measures; it can't tell
 * whether a sound is pleasant — that still needs a person's ears.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "rolldown";
import { chromium } from "playwright-core";

os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); // child Chromium inherits it
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.resolve(process.env.SOUND_OUT || path.join(os.tmpdir(), "boardgame-sound"));
mkdirSync(out, { recursive: true });
const filter = process.argv[2] ? new RegExp(process.argv[2], "i") : null;

const files = readdirSync(path.join(root, "src/games"), { recursive: true })
  .map((f) => String(f).replaceAll("\\", "/"))
  .filter((f) => /(Sound|Bgm)\.ts$/.test(f));
const src = (f) => JSON.stringify(path.join(root, "src", f).replaceAll("\\", "/"));
writeFileSync(
  path.join(out, "entry.ts"),
  `${files.map((f, i) => `import * as m${i} from ${src("games/" + f)};`).join("\n")}
import { ProceduralSuite } from ${src("lib/audio/proceduralSuite.ts")};
import { compileScore, eventsAt } from ${src("lib/audio/proceduralScore.ts")};
import { useAudioSettingsStore } from ${src("lib/audio/audioSettings.ts")};
(window as any).__kit = { mods: { ${files.map((f, i) => `${JSON.stringify(f)}: m${i}`).join(", ")} }, ProceduralSuite, compileScore, eventsAt, useAudioSettingsStore };
`,
);
await build({
  input: path.join(out, "entry.ts"),
  cwd: root,
  logLevel: "silent",
  resolve: { alias: { "@": path.join(root, "src") } },
  transform: {
    jsx: "react-jsx",
    define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_SUPABASE_URL": '""', "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": '""' },
  },
  output: { file: path.join(out, "kit.js"), format: "iife" },
});

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p === "/") return res.writeHead(200, { "content-type": "text/html" }).end('<meta charset="utf-8"><script>window.process={env:{}}</script><script src="/kit.js"></script>');
  const f = p === "/kit.js" ? path.join(out, "kit.js") : path.join(root, "public", p);
  if (!f.startsWith(root) && !f.startsWith(out)) return res.writeHead(403).end();
  if (!existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": p.endsWith(".js") ? "text/javascript" : "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const dir = path.join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  for (const b of readdirSync(dir).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
    const p = path.join(dir, b, "chrome-win64/chrome.exe");
    if (existsSync(p)) return p;
  }
  return undefined;
}

/** Runs in the page: renders one suite and returns loudness numbers (and WAV samples when asked). */
async function measure({ file, name, wav }) {
  const { mods, ProceduralSuite, compileScore, eventsAt, useAudioSettingsStore } = window.__kit;
  const cfg = mods[file][name];
  const RATE = 48000;
  const LEAD = 3; // bus gains settle first (0.4 s time constant)
  const BGM_S = 14;
  const SLOT = 3.2;
  const store = useAudioSettingsStore.getState();
  useAudioSettingsStore.setState(Object.fromEntries(Object.entries(store).filter(([k, v]) => /muted/i.test(k) && typeof v === "boolean").map(([k]) => [k, false])));

  const maxLevel = Math.max(0, ...cfg.tracks.map((t) => t.level ?? 0));
  const cues = [];
  // some cues are timed to land seconds later (death-game shows): give each its own window
  const len = (parts) => Math.max(SLOT, 2 + Math.max(0, ...parts.map((p) => (p.at ?? 0) + (p.dur ?? 0.3))));
  for (const [k, r] of Object.entries(cfg.sfx)) for (const a of typeof r === "function" ? [0, 1, 3] : [0]) cues.push([k, a, typeof r === "function", len(typeof r === "function" ? r(a) : r)]);
  const bgmEnd = LEAD + (maxLevel + 1) * BGM_S;
  const at = [];
  let total = bgmEnd + 1;
  for (const c of cues) { at.push(total); total += c[3]; }

  const ctx = new OfflineAudioContext(1, Math.ceil(total * RATE), RATE);
  let now = 0;
  Object.defineProperty(ctx, "currentTime", { get: () => now });
  Object.defineProperty(ctx, "state", { get: () => "running" });
  window.AudioContext = function () { return ctx; };
  const suite = new ProceduralSuite(cfg);
  suite.unlock();
  if (cfg.samples) await new Promise((r) => setTimeout(r, 2500));

  const score = compileScore(cfg.tracks);
  const six = 60 / cfg.bpm / 4;
  for (let lv = 0; lv <= maxLevel; lv++) {
    const from = LEAD + lv * BGM_S;
    for (let s = 0; s * six < BGM_S - 1.5; s++) {
      for (const e of eventsAt(score, s, lv)) suite.noteAt("bgm", e.voice, e.freq, from + s * six + (s % 2 ? (cfg.swing ?? 0) * six : 0), e.steps * six, e.gain * (e.accent ? 1.35 : 1));
    }
  }
  cues.forEach(([k, a], i) => { now = at[i]; suite.play(k, a); });
  now = 0;
  const x = (await ctx.startRendering()).getChannelData(0);

  // K-weighting at 48 kHz (BS.1770 pre-filter + RLB high-pass)
  const y = new Float64Array(x.length);
  const biquad = (src, b0, b1, b2, a1, a2, dst) => { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < src.length; i++) { const v = src[i]; const o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; dst[i] = o; } };
  biquad(x, 1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585, y);
  biquad(y, 1, -2, 1, -1.99004745483398, 0.99007225036621, y);
  const db = (p) => (p > 0 ? Math.round(100 * Math.log10(p)) / 10 : -120);
  const power = (a, b) => { let s = 0; const i0 = Math.floor(a * RATE), i1 = Math.floor(b * RATE); for (let i = i0; i < i1; i++) s += y[i] * y[i]; return s / (i1 - i0); };
  const peak = (a, b) => { let m = 0; for (let i = Math.floor(a * RATE); i < Math.floor(b * RATE); i++) m = Math.max(m, Math.abs(x[i])); return m; };
  const bgm = [];
  for (let lv = 0; lv <= maxLevel; lv++) bgm.push(db(power(LEAD + lv * BGM_S + 0.5, LEAD + (lv + 1) * BGM_S - 1.5)));
  const sfx = cues.map(([k, a, fn, span], i) => {
    const t = at[i];
    let best = 0;
    for (let w = 0; w < span - 0.15; w += 0.05) best = Math.max(best, power(t + w, t + w + 0.1));
    return { cue: fn ? `${k}(${a})` : k, db: db(best), peak: +peak(t, t + span - 0.05).toFixed(3) };
  });
  let b64 = null;
  if (wav) {
    const pcm = new Int16Array(x.length);
    for (let i = 0; i < x.length; i++) pcm[i] = Math.max(-1, Math.min(1, x[i])) * 32767;
    const u8 = new Uint8Array(pcm.buffer);
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    b64 = btoa(s);
  }
  return { bgm, bgmPeak: +peak(LEAD, bgmEnd).toFixed(3), sfx, b64 };
}

const browser = await chromium.launch({ executablePath: findChromium(), args: ["--no-sandbox", "--mute-audio", "--disable-gpu"] });
const results = [];
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(url);
  const list = await page.evaluate(() =>
    Object.entries(window.__kit.mods).flatMap(([file, m]) => Object.entries(m).filter(([, v]) => v && typeof v === "object" && "bpm" in v && "tracks" in v && "sfx" in v).map(([name]) => ({ file, name }))),
  );
  for (const s of list.filter((s) => !filter || filter.test(`${s.file} ${s.name}`))) {
    await page.goto(url); // the suite engine keeps one shared context per page
    try {
      const { b64, ...r } = await page.evaluate(measure, { ...s, wav: !!process.env.SOUND_WAV });
      if (b64) {
        const pcm = Buffer.from(b64, "base64");
        const h = Buffer.alloc(44);
        h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(48000, 24); h.writeUInt32LE(96000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
        writeFileSync(path.join(out, `${s.name}.wav`), Buffer.concat([h, pcm]));
      }
      results.push({ ...s, ...r });
      process.stderr.write(".");
    } catch (e) {
      results.push({ ...s, error: String(e).slice(0, 200) });
    }
  }
} finally {
  await browser.close();
  server.close();
}
writeFileSync(path.join(out, "report.json"), JSON.stringify(results));

const median = (a) => { const s = [...a].sort((p, q) => p - q); return s[s.length >> 1]; };
let bad = 0;
for (const r of results) {
  const id = r.file.split("/")[0];
  if (r.error) { bad++; console.log(`✗ ${id} ${r.name}: ${r.error}`); continue; }
  const lv = r.sfx.map((s) => s.db);
  const notes = [];
  // Whole catalog on 2026-12-26: BGM -50…-38 (horror games go quieter on purpose), SFX median -36…-24.
  const loudest = Math.max(r.bgmPeak, ...r.sfx.map((s) => s.peak));
  if (loudest >= 0.99) notes.push(`peak ${loudest}`);
  const quiet = r.sfx.filter((s) => s.db < r.bgm.at(-1) - 6);
  if (quiet.length) notes.push(`under the music: ${quiet.map((s) => `${s.cue} ${s.db}`).join(", ")}`);
  if (notes.length) bad++;
  console.log(`${notes.length ? "!" : "✓"} ${id.padEnd(20)} bgm ${r.bgm.join("/")}  sfx median ${lv.length ? median(lv) : "-"} (${lv.length ? `${Math.min(...lv)}…${Math.max(...lv)}` : "-"})${notes.length ? "  ← " + notes.join("; ") : ""}`);
}
console.log(`\n${results.length} suites, ${bad} with something to look at → ${path.join(out, "report.json")}`);
