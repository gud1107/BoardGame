#!/usr/bin/env node
// Regenerates the derived parts of HANDOFF.md and docs/sessions/README.md.
//
// Session records live one-per-file in docs/sessions/YYYY-MM/YYYY-MM-DD-<topic>.md
// (first line "# <title> — YYYY-MM-DD ..."). HANDOFF.md only keeps fixed guidance
// plus two generated blocks, so it can't grow without bound again:
//   <!-- handoff:stats -->  catalog/test counts and package versions, measured from the repo
//   <!-- handoff:recent --> sessions from the last 7 days (at least the newest 8)
//
// Usage: node scripts/handoff.mjs           rewrite HANDOFF.md + docs/sessions/README.md
//        node scripts/handoff.mjs --check   exit 1 if either file is stale (no writes)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SESSIONS = path.join(ROOT, "docs", "sessions");
const RECENT_DAYS = 7;
const RECENT_MIN = 8;
export const SESSION_FILE = /^(\d{4}-\d{2}-\d{2})-[a-z0-9][a-z0-9_-]*\.md$/;

const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const version = (title) => (title.match(/v(\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number);
const cmpVersion = (a, b) => { for (let i = 0; i < 3; i++) if ((a[i] ?? -1) !== (b[i] ?? -1)) return (b[i] ?? -1) - (a[i] ?? -1); return 0; };

export function listSessions() {
  const out = [];
  for (const month of fs.readdirSync(SESSIONS, { withFileTypes: true })) {
    if (!month.isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(SESSIONS, month.name))) {
      const m = f.match(SESSION_FILE);
      if (!m) continue;
      const first = fs.readFileSync(path.join(SESSIONS, month.name, f), "utf8").split(/\r?\n/, 1)[0];
      out.push({ date: m[1], rel: `${month.name}/${f}`, title: first.replace(/^#\s+/, "").trim() });
    }
  }
  // newest first; same day → higher patch version first, then file name
  return out.sort((a, b) => b.date.localeCompare(a.date) || cmpVersion(version(a.title), version(b.title)) || a.rel.localeCompare(b.rel));
}

const short = (title) => title.replace(/\s+—\s+\d{4}-\d{2}-\d{2}.*$/, "").trim();

function stats(sessions) {
  const registry = read("src/games/registry.ts");
  const games = (registry.match(/^\s+id:\s*"/gm) || []).length;
  const unplayable = (registry.match(/playable:\s*false/g) || []).length;
  let tests = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(d, e.name)); else if (e.name.endsWith(".test.ts")) tests++; } };
  walk(path.join(ROOT, "src"));
  const patch = (read("src/constants/patchNotes.ts").match(/version:\s*"(v[\d.]+)"/) || [])[1] ?? "?";
  const pkg = JSON.parse(read("package.json"));
  const dep = (n) => (pkg.dependencies?.[n] ?? pkg.devDependencies?.[n] ?? "—").replace(/^[\^~]/, "");
  return [
    "| 항목 | 값 |",
    "|---|---|",
    `| \`GAME_REGISTRY\` 게임 | ${games}종 (준비중 ${unplayable}) |`,
    `| Vitest 테스트 파일 (\`src/**/*.test.ts\`) | ${tests}개 |`,
    `| 최신 패치노트 | ${patch} |`,
    `| 세션 기록 (\`docs/sessions/\`) | ${sessions.length}개 |`,
    `| 주요 버전 | Next.js ${dep("next")} · React ${dep("react")} · TypeScript ${dep("typescript")} · three ${dep("three")} · supabase-js ${dep("@supabase/supabase-js")} |`,
  ].join("\n");
}

function recent(sessions, today) {
  const cutoff = new Date(today.getTime() - RECENT_DAYS * 864e5).toISOString().slice(0, 10);
  const picked = sessions.filter((s, i) => s.date >= cutoff || i < RECENT_MIN);
  return picked.map((s) => `- ${s.date} [${short(s.title)}](./docs/sessions/${s.rel})`).join("\n");
}

function index(sessions) {
  const lines = [
    "# 세션 기록 색인",
    "",
    "> `node scripts/handoff.mjs`가 만드는 파일입니다 — 손으로 고치지 마세요.",
    "> 2026-11-01 이전 기록은 [../history.md](../history.md)(동결된 아카이브)에 있습니다.",
  ];
  let month = "";
  for (const s of sessions) {
    const m = s.date.slice(0, 7);
    if (m !== month) { lines.push("", `## ${m}`, ""); month = m; }
    lines.push(`- ${s.date} [${short(s.title)}](./${s.rel})`);
  }
  return lines.join("\n") + "\n";
}

const replaceBlock = (text, name, body) => {
  const re = new RegExp(`(<!-- handoff:${name} -->)[\\s\\S]*?(<!-- /handoff:${name} -->)`);
  if (!re.test(text)) throw new Error(`HANDOFF.md is missing the <!-- handoff:${name} --> block`);
  return text.replace(re, (_, a, b) => `${a}\n${body}\n${b}`);
};

export function render(today = new Date()) {
  const sessions = listSessions();
  let handoff = read("HANDOFF.md").replace(/\r\n/g, "\n");
  handoff = replaceBlock(handoff, "stats", stats(sessions));
  handoff = replaceBlock(handoff, "recent", recent(sessions, today));
  return { handoff, index: index(sessions) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { handoff, index: idx } = render();
  const targets = [["HANDOFF.md", handoff], ["docs/sessions/README.md", idx]];
  if (process.argv.includes("--check")) {
    const stale = targets.filter(([p, body]) => !fs.existsSync(path.join(ROOT, p)) || read(p).replace(/\r\n/g, "\n") !== body).map(([p]) => p);
    if (stale.length) { console.error(`stale: ${stale.join(", ")} — run: node scripts/handoff.mjs`); process.exit(1); }
    console.log("HANDOFF.md / docs/sessions/README.md up to date");
  } else {
    for (const [p, body] of targets) fs.writeFileSync(path.join(ROOT, p), body);
    console.log(`updated HANDOFF.md (${handoff.split("\n").length} lines) + docs/sessions/README.md`);
  }
}
