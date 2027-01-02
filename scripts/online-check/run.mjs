#!/usr/bin/env node
/**
 * Two-person online smoke test (opt-in; not part of `npm test`).
 *
 *   node scripts/online-check/run.mjs <gameId> [gameId…]     # or --all
 *   BASE=http://localhost:3000 PLAY_S=60 node scripts/online-check/run.mjs omok
 *
 * Opens the site in two separate browser contexts (= two devices: a desktop
 * host and a phone guest), creates a private room, joins it with the invite
 * link, starts, lets both sides press things for a while, reloads the guest,
 * then closes the guest. Records per game: did both get in, did both start, how
 * many room messages crossed, did a client ask for a desync repair, did the
 * reloaded guest get back into the running game, did the host hear that the
 * guest left, page errors, and what came out of the host's speakers (peak, level). It presses buttons at random, so it finds
 * plumbing faults, not rule faults or bad feel.
 *
 * LEAVE=host closes the host instead of the guest (`hostLeave`: did the guest's
 * screen keep changing afterwards).
 *
 * Analytics calls are blocked so a run never moves play counts. Rooms are
 * private. One game at a time, below-normal priority.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const base = process.env.BASE || "https://board-game-tau-navy.vercel.app";
const out = path.resolve(process.env.ONLINE_OUT || path.join(os.tmpdir(), "boardgame-online"));
mkdirSync(out, { recursive: true });
const PLAY_S = +(process.env.PLAY_S || 40);
/** LEAVE=host: after the guest's reload the HOST closes instead, and the guest's game must keep moving */
const HOST_LEAVES = process.env.LEAVE === "host";

const registry = readFileSync(path.join(root, "src/games/registry.ts"), "utf8");
const all = [...registry.matchAll(/^ {4}id: "([^"]+)"/gm)].map((m) => m[1]);
const soloIds = new Set(all.filter((id) => /players: \{ min: 1,/.test(registry.slice(registry.indexOf(`    id: "${id}"`)).slice(0, 4000).split("\n    id: ")[0])));
const ids = process.argv.includes("--all") ? all : process.argv.slice(2);

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const dir = path.join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  for (const b of readdirSync(dir).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
    const p = path.join(dir, b, "chrome-win64/chrome.exe");
    if (existsSync(p)) return p;
  }
  return undefined;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOST = "방장하나";
const GUEST = "손님둘";
const UNSAFE = /나가|떠나|설정|채팅|룰북|규칙|메뉴|공유|복사|초대|소리|음악|BGM|테마|2D|3D|화질|신고|로비|홈|기권|항복|포기|무르기|무승부|돌리기|숨기기|전체화면|도움|투표|보내기|버그|리포트|저장|스킨|영상|다시 시작|내기 정산|새로|천사|🔊|🔇|⚙|📖|😇/.source;

async function device(browser, opts) {
  const ctx = await browser.newContext({ colorScheme: "dark", ...opts });
  await ctx.route(/\/api\/(analytics|usage)\/|\/rpc\/record_visitor/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  const page = await ctx.newPage();
  const d = { ctx, page, stage: "join", errors: [], inMsgs: 0, outMsgs: 0, desync: 0 };
  page.on("pageerror", (e) => d.errors.push(`[${d.stage}] ${e.message.slice(0, 140)}`));
  page.on("dialog", (x) => x.accept().catch(() => {}));
  // realtime-js sends room messages as binary frames; text frames are joins, heartbeats and presence
  const isRoomMsg = (f) => typeof f.payload !== "string" || f.payload.includes('"broadcast",');
  page.on("websocket", (ws) => {
    ws.on("framereceived", (f) => { if (isRoomMsg(f)) d.inMsgs++; });
    ws.on("framesent", (f) => {
      if (!isRoomMsg(f)) return;
      d.outMsgs++;
      if (/"desync":true/.test(String(f.payload))) d.desync++;
    });
  });
  return d;
}

/** Unmutes the site and listens to whatever reaches the speakers (every engine, shared or a game's own). */
function listen() {
  localStorage.setItem("boardgame_audio_settings_v1", JSON.stringify({ masterMuted: false, bgmMuted: false, sfxMuted: false, bgmVolume: 0.4, sfxVolume: 0.7, uiMuted: true, uiPromptSeen: true }));
  const taps = new Map();
  const m = (window.__sound = { peak: 0, sum: 0, n: 0, loudSum: 0, loudN: 0 });
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioDestinationNode && !(this instanceof AnalyserNode)) {
      let tap = taps.get(dest.context);
      if (!tap) {
        tap = dest.context.createAnalyser();
        tap.fftSize = 8192;
        taps.set(dest.context, tap);
      }
      connect.call(this, tap);
    }
    return connect.call(this, dest, ...rest);
  };
  const buf = new Float32Array(8192);
  setInterval(() => {
    let e = 0;
    for (const tap of taps.values()) {
      tap.getFloatTimeDomainData(buf);
      for (const v of buf) { e += v * v; if (Math.abs(v) > m.peak) m.peak = Math.abs(v); }
    }
    e /= buf.length;
    m.sum += e;
    m.n++;
    if (e > 1e-7) { m.loudSum += e; m.loudN++; }
  }, 170);
}

const text = (page) => page.evaluate(() => (document.querySelector("main") ?? document.body).innerText).catch(() => "");

async function clickFirst(page, re) {
  const btns = page.locator("button:visible");
  const n = await btns.count().catch(() => 0);
  for (let i = 0; i < n; i++) {
    const b = btns.nth(i);
    const t = ((await b.textContent().catch(() => "")) || "").trim();
    if (re.test(t) && (await b.isEnabled().catch(() => false))) {
      if (await b.click({ timeout: 2500 }).then(() => true, () => false)) return t;
    }
  }
  return null;
}

async function nickname(page, name) {
  const inp = page.locator('input[placeholder*="닉네임"]:visible').first();
  if ((await inp.count().catch(() => 0)) && !(await inp.inputValue().catch(() => "x"))) await inp.fill(name).catch(() => {});
}

const ENTRY = /초대 코드로 참여|내 닉네임|초대 코드 \(6자리\)/;
const WAITING = /명 참여 중|방장이 시작하면|참가자를 기다|대기 중\.\.\.|최소 \d+명/;
const inGame = (t, code) => t.length > 0 && !ENTRY.test(t) && !(WAITING.test(t) && t.includes(code)) && !/연결하는 중|연결 중/.test(t.slice(0, 400));

/** Random presses for `seconds`, on both devices in turn. */
async function play(devs, seconds) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    for (const { page } of devs) {
      await clickFirst(page, /^확인$|건너뛰기|알겠어요|확인했어요|^닫기$|^(\S+\s*)?다음 라운드( 시작)?$/).catch(() => {});
      const cands = await page.evaluate((src) => {
        const re = new RegExp(src);
        return [...document.querySelectorAll("main button")].map((b, i) => {
          const r = b.getBoundingClientRect();
          return !b.disabled && r.width > 8 && r.height > 8 && r.top >= 0 && r.bottom <= innerHeight && !re.test((b.textContent || "") + (b.getAttribute("aria-label") || "") + (b.title || "")) ? i : -1;
        }).filter((i) => i >= 0);
      }, UNSAFE).catch(() => []);
      if (cands.length) await page.locator("main button").nth(cands[Math.floor(Math.random() * cands.length)]).click({ timeout: 700 }).catch(() => {});
      const k = ["KeyW", "KeyA", "KeyS", "KeyD", "Space", "ArrowUp"][Math.floor(Math.random() * 6)];
      await page.keyboard.press(k, { delay: 120 }).catch(() => {});
    }
    await sleep(350);
  }
}

async function run(browser, id) {
  const r = { id, room: false, joined: false, started: false, reload: null, leaveNotice: null, hostMsgs: 0, guestMsgs: 0, desync: 0, errors: [], note: "" };
  const host = await device(browser, { viewport: { width: 1100, height: 900 } });
  await host.page.addInitScript(listen);
  // 🔒 before the page opens (visibility.ts reads this key): once 방 만들기 is pressed the room is
  // already listed, so choosing it afterwards showed every check in the public lobby list.
  await host.page.addInitScript((key) => { try { localStorage.setItem(key, "private"); } catch { /* about:blank */ } }, `room-visibility:${id}`);
  let guest = null;
  try {
    const url = `${base}/games/${id}`;
    await host.page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 });
    await host.page.locator("main button:visible", { hasText: /방 만들기/ }).first().waitFor({ timeout: 45000 }).catch(() => {});
    // 시대의 진격: the menu button is worded differently and opens the create form
    if (!(await host.page.locator("main button:visible", { hasText: /방 만들기/ }).count()) && (await clickFirst(host.page, /친구와 온라인 대전/))) await sleep(1200);
    if ((await host.page.evaluate((key) => localStorage.getItem(key), `room-visibility:${id}`)) !== "private") { r.note = "could not set 🔒 — skipped"; return r; }
    if (!(await clickFirst(host.page, /방 만들기/))) { r.note = "no online room"; return r; }
    await sleep(700);
    await nickname(host.page, HOST);
    for (let i = 0; i < 14; i++) {
      const minus = host.page.locator('button[aria-label*="줄이기"]:visible, button:text-is("−"):visible, button:text-is("-"):visible').first();
      if (!(await minus.count()) || !(await minus.isEnabled().catch(() => false))) break;
      await minus.click({ timeout: 1000 }).catch(() => {});
    }
    // solo-capable games go down to 1 seat: this test needs two
    if (soloIds.has(id)) await host.page.locator('button[aria-label*="늘리기"]:visible, button:text-is("+"):visible, button:text-is("＋"):visible').first().click({ timeout: 1000 }).catch(() => {});
    // games with number buttons instead of a stepper: take the smallest
    await clickFirst(host.page, /^2명$|^2인$/);
    const readCode = async () => ((await text(host.page)).match(/(?<!\d)(\d[\s]?\d[\s]?\d[\s]?\d[\s]?\d[\s]?\d)(?!\d)/)?.[1] ?? "").replace(/\s/g, "");
    let code = "";
    for (let i = 0; i < 12 && !code; i++) {
      const t = await text(host.page);
      if (/초대 코드|방 코드/.test(t) && !ENTRY.test(t)) code = await readCode();
      if (!code) { await nickname(host.page, HOST); if (i % 3 === 0) await clickFirst(host.page, /방 만들기|방 만들고|^만들기$/); await sleep(1500); }
    }
    if (!code) { r.note = "no room code"; await host.page.screenshot({ path: path.join(out, `${id}-x.jpg`), type: "jpeg", quality: 50 }).catch(() => {}); return r; }
    r.room = true;
    r.seats = +((await text(host.page)).match(/\/\s*(\d+)\s*명/)?.[1] ?? 0);

    guest = await device(browser, { viewport: { width: 390, height: 844 }, hasTouch: true });
    const join = async () => {
      await guest.page.goto(`${url}?room=${code}`, { waitUntil: "domcontentloaded", timeout: 90000 });
      for (let i = 0; i < 14; i++) {
        await sleep(1500);
        await nickname(guest.page, GUEST);
        const t = await text(guest.page);
        if (t && !ENTRY.test(t) && !/방 만들기/.test(t)) return true;
        await clickFirst(guest.page, /참여하기|참가하기|입장하기|^입장$|^참여$/);
      }
      return false;
    };
    await join();
    for (let i = 0; i < 12 && !r.joined; i++) {
      const [h, g] = [await text(host.page), await text(guest.page)];
      r.joined = (h.includes(GUEST) && !ENTRY.test(g)) || (inGame(h, code) && inGame(g, code));
      if (!r.joined) await sleep(1500);
    }
    for (let i = 0; i < 40 && !r.started; i++) {
      const [h, g] = [await text(host.page), await text(guest.page)];
      r.started = inGame(h, code) && inGame(g, code);
      if (r.started) break;
      if (await clickFirst(host.page, /봇으로.*채우|일괄 채우기|빈 자리.*봇|빈자리 AI로 채우|모두 봇|봇 채우기/)) { await sleep(2500); continue; }
      if (i % 4 === 3) await clickFirst(host.page, /지금 시작|게임 시작|바로 시작|시작하기|^시작$/);
      await clickFirst(guest.page, /^준비|준비 완료/);
      await sleep(1500);
    }
    if (!r.started) r.note ||= "did not start";
    host.stage = guest.stage = "play";
    await host.page.evaluate(() => Object.assign(window.__sound, { peak: 0, sum: 0, n: 0, loudSum: 0, loudN: 0 })).catch(() => {});
    const before = [host.inMsgs, guest.inMsgs];
    await play([host, guest], PLAY_S);
    r.hostMsgs = host.inMsgs - before[0];
    r.guestMsgs = guest.inMsgs - before[1];
    r.sound = await host.page.evaluate(() => {
      const m = window.__sound;
      return { peak: +m.peak.toFixed(3), rmsDb: m.loudN ? Math.round(100 * Math.log10(m.loudSum / m.loudN)) / 10 : null, share: m.n ? +(m.loudN / m.n).toFixed(2) : 0 };
    }).catch(() => null);
    const [ht, gt] = [await text(host.page), await text(guest.page)];
    const mark = (t) => t.match(/(?:라운드|ROUND|R)\s*(\d+)|(\d+)\s*라운드/i)?.slice(1).find(Boolean) ?? null;
    r.round = [mark(ht), mark(gt)];
    await host.page.screenshot({ path: path.join(out, `${id}-h.jpg`), type: "jpeg", quality: 55 }).catch(() => {});
    await guest.page.screenshot({ path: path.join(out, `${id}-g.jpg`), type: "jpeg", quality: 55 }).catch(() => {});

    if (r.started) {
      const over = /다시 하기|한 판 더|게임 종료|최종 (순위|결과)|결과 저장/.test(gt);
      const len = gt.length;
      host.stage = "guest left";
      guest.stage = "reload";
      await join();
      for (let i = 0; i < 10 && !r.reload; i++) {
        const g = await text(guest.page);
        r.reload = inGame(g, code) && !/이미 .*(시작됐|꽉)|꽉 찬 방|방이 가득|다음 판을 기다/.test(g) && g.length > Math.min(40, len / 4);
        if (!r.reload) await sleep(1500);
      }
      r.over = over;
      if (!r.reload) await guest.page.screenshot({ path: path.join(out, `${id}-r.jpg`), type: "jpeg", quality: 55 }).catch(() => {});
      if (HOST_LEAVES) {
        guest.stage = "host left";
        await host.ctx.close();
        const seen = [];
        for (const wait of [15000, 4000, 4000]) {
          await sleep(wait);
          seen.push(await text(guest.page));
        }
        r.hostLeave = inGame(seen[2], code) && new Set(seen).size > 1;
        await guest.page.screenshot({ path: path.join(out, `${id}-hl.jpg`), type: "jpeg", quality: 55 }).catch(() => {});
        return r;
      }
      r.errors.push(...guest.errors.map((e) => "guest: " + e));
      r.desync += guest.desync;
      await guest.ctx.close();
      guest = null;
      const re = /AI \d|나갔|끊|연결이|봇이 대신|AI ?(봇)?[이가] 대신|찬성|자리를 비|돌아올|기다리는 중|대타|이어서 해요|이어받/;
      const had = re.test(ht);
      for (let i = 0; i < 18 && !r.leaveNotice; i++) {
        await sleep(1500);
        const h = await host.page.evaluate(() => document.body.innerText).catch(() => "");
        r.leaveNotice = re.test(h) || /다시 하기|한 판 더|게임 종료|최종 (순위|결과)/.test(h);
      }
      if (had) r.note += " notice-word was already on screen";
      if (!r.leaveNotice) await host.page.screenshot({ path: path.join(out, `${id}-l.jpg`), type: "jpeg", quality: 55 }).catch(() => {});
    }
  } catch (e) {
    r.note += " EXC " + String(e).slice(0, 160);
  } finally {
    r.errors.push(...host.errors.map((e) => "host: " + e));
    r.desync += host.desync;
    if (guest) r.errors.push(...guest.errors.map((e) => "guest: " + e));
    r.errors = [...new Set(r.errors)].slice(0, 6);
    await guest?.ctx.close().catch(() => {});
    await host.ctx.close().catch(() => {});
  }
  return r;
}

for (const id of ids) {
  // a fresh browser per game: WebGL contexts and memory never pile up
  const browser = await chromium.launch({ executablePath: findChromium(), args: ["--no-sandbox", "--use-angle=d3d11", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
  const t0 = Date.now();
  const r = await run(browser, id).catch((e) => ({ id, note: "EXC " + String(e).slice(0, 160) }));
  await browser.close().catch(() => {});
  r.sec = Math.round((Date.now() - t0) / 1000);
  appendFileSync(path.join(out, "results.jsonl"), JSON.stringify(r) + "\n");
  const ok = r.room && r.joined && r.started && r.reload && (HOST_LEAVES ? r.hostLeave : r.leaveNotice) && !r.desync && !r.errors?.length && r.hostMsgs + r.guestMsgs > 0;
  console.log(ok ? "✓" : "!", JSON.stringify(r));
}
