/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-this-alias -- CommonJS tool script */
// usage: POSTER_RAW_DIR=<dir> PWCORE=<path to playwright-core> node record.cjs <gameId> [recordSeconds] [baseUrl]
// Drives a bot game like the 10-19 poster capture, records the viewport with
// Playwright (needs its ffmpeg build in ms-playwright), and writes
// <dir>/<id>.webm + <id>.json (auto crop box, second offset where play began).
// The host's own seat is handed to the bots via the real takeover broadcast,
// so every seat keeps playing. playwright-core is not a project dependency —
// install it somewhere outside the repo and point PWCORE at it.
// Then: node sheet.cjs <id> to pick a moment, add it to highlights.json,
// node encode.mjs, node check.mjs.
const path = require('path');
const fs = require('fs');
const { chromium } = require(process.env.PWCORE || 'playwright-core');
const id = process.argv[2];
const recordSec = +(process.argv[3] || 75);
const base = process.argv[4] || 'https://board-game-tau-navy.vercel.app';
const REALTIME = new Set(['hungry-shark', 'crab-survival', 'worm']);
// DRIVE=1: keep the host seat human and steer it ourselves (walk forward, turn,
// look around, interact) instead of handing it to a bot. First-person games
// filmed from a bot seat barely move; driven, the corridor actually scrolls by.
// Keys are overridable for other genres (side-scroller: DRIVE_HOLD=KeyD
// DRIVE_STRAFE=KeyA DRIVE_TAP=KeyJ,KeyK,KeyU,Space).
const DRIVE = !!process.env.DRIVE;
const DRIVE_HOLD = process.env.DRIVE_HOLD || 'KeyW';
const DRIVE_STRAFE = (process.env.DRIVE_STRAFE || 'KeyA,KeyD').split(',');
const DRIVE_TAP = (process.env.DRIVE_TAP || 'KeyE,Space').split(',');
// 지렁이 has no lobby bots and needs two people: a second (unrecorded) browser
// context joins with ?room=<code> and steers too.
const NEEDS_GUEST = new Set(['worm']);
const root = path.join(__dirname, '..', '..');
const out = process.env.POSTER_RAW_DIR || path.join(require('os').tmpdir(), 'poster-raw');
fs.mkdirSync(out, { recursive: true });
const VW = 960, VH = 1200;

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.LOCALAPPDATA + '/ms-playwright/chromium-1234/chrome-win64/chrome.exe',
    // POSTER_GPU=1 renders on the real GPU: far lighter on the CPU and 3D scenes appear in seconds, not minutes
    args: ['--no-sandbox', ...(process.env.POSTER_GPU ? ['--use-angle=d3d11'] : ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']), '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
  const t0 = Date.now();
  const log = [];
  let meta = { id, ok: false };
  let ctx, guest = null;
  try {
    ctx = await browser.newContext({
      viewport: { width: VW, height: VH }, deviceScaleFactor: 1, colorScheme: 'dark',
      recordVideo: { dir: out, size: { width: VW, height: VH } },
    });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.accept().catch(() => {}));
    // Headless Chrome never grants pointer lock, so a first-person game stays
    // behind its "클릭하면 시작" cover and never takes input. DRIVE fakes it:
    // requestPointerLock succeeds and pointerLockElement reports the element.
    if (DRIVE) await page.addInitScript(() => {
      let locked = null;
      const fire = () => document.dispatchEvent(new Event('pointerlockchange'));
      Element.prototype.requestPointerLock = function () { locked = this; setTimeout(fire, 0); return Promise.resolve(); };
      Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => locked });
      Document.prototype.exitPointerLock = function () { locked = null; setTimeout(fire, 0); };
    });
    await page.goto(base + '/games/' + id, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(3500);
    // Heavy pages (3D games) may still be hydrating at 3.5s; the "started"
    // check below would then fire on an empty page. Wait for the room entry.
    await page.locator('button:visible', { hasText: process.env.START_RE ? new RegExp(process.env.START_RE) : /방 만들기|게임 시작|시작하기/ }).first().waitFor({ timeout: 45000 }).catch(() => {});
    const clickFirst = async (re) => {
      const btns = page.locator('button:visible, a[role=button]:visible');
      const n = await btns.count();
      for (let i = 0; i < n; i++) {
        const b = btns.nth(i);
        const t = ((await b.textContent().catch(() => '')) || '').trim();
        if (re.test(t) && (await b.isEnabled().catch(() => false))) {
          await b.click({ timeout: 2000 }).catch(() => {});
          log.push(t.slice(0, 30));
          return true;
        }
      }
      return false;
    };
    const fillNick = async () => {
      const inp = page.locator('input[placeholder*="닉네임"]:visible');
      if (await inp.count()) {
        const v = await inp.first().inputValue().catch(() => 'x');
        if (!v) await inp.first().fill('하이라이트');
      }
    };
    let started = false, botClicks = 0;
    for (let step = 0; step < 40 && !started; step++) {
      await fillNick();
      // keep recording rooms out of the public list
      await clickFirst(/^🔒\s*비공개/);
      if (await clickFirst(/^(\S+\s*)?방 만들기|방 만들고|만들기\)?$/)) { await page.waitForTimeout(1500); continue; }
      if (await clickFirst(/봇으로.*채우|일괄 채우기|빈 자리.*봇|빈자리 AI로 채우|모두 봇|봇 채우기/)) { await page.waitForTimeout(1500); continue; }
      if (botClicks < 3 && (await clickFirst(/봇 추가/))) { botClicks++; await page.waitForTimeout(1200); continue; }
      if (NEEDS_GUEST.has(id) && !guest) {
        const code = await page.evaluate((g) => { const k = Object.keys(localStorage).find((k) => new RegExp(`^${g}-seat-\\d{4,6}$`).test(k)); return k ? k.match(/(\d+)$/)[1] : null; }, id);
        if (code) {
          guest = await (await browser.newContext({ viewport: { width: VW, height: VH }, colorScheme: 'dark' })).newPage();
          await guest.goto(`${base}/games/${id}?room=${code}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
          await guest.waitForTimeout(3500);
          for (let i = 0; i < 6; i++) {
            const inp = guest.locator('input[placeholder*="닉네임"]:visible');
            if (await inp.count()) { if (!(await inp.first().inputValue().catch(() => 'x'))) await inp.first().fill('손님'); }
            const b = guest.locator('button:visible', { hasText: /참여|참가|입장|들어가기|확인|알겠어요/ }).first();
            if (await b.count()) await b.click({ timeout: 2000 }).catch(() => {});
            await guest.waitForTimeout(1200);
          }
          log.push('guest@' + code);
          await page.waitForTimeout(2000);
          continue;
        }
      }
      // solo games name their own start button (START_RE='병장와 전투 시작', '1-1 첫 판'…)
      if (process.env.START_RE && (await clickFirst(new RegExp(process.env.START_RE)))) { await page.waitForTimeout(2500); continue; }
      if (await clickFirst(/지금 시작|게임 시작|바로 시작|시작하기|^시작$/)) { await page.waitForTimeout(1500); continue; }
      if (await clickFirst(/^확인$|건너뛰기|스킵|닫기|^시작할게요|알겠어요|룰 확인/)) { await page.waitForTimeout(800); continue; }
      const body = (await page.locator('body').innerText().catch(() => '')) || '';
      if (!/봇 추가|대기실|참가자를 기다/.test(body)) started = true;
      else await page.waitForTimeout(1500);
    }
    const startedAt = (Date.now() - t0) / 1000;
    await page.addStyleTag({ content: 'body > header, header.sticky, nextjs-portal { display: none !important; }' });
    // First-person games cover the scene with a "화면을 클릭하면 시작" pointer-lock
    // prompt while the (bot-driven) seat never clicks; hide it so the clip shows play.
    // (DRIVE keeps it: clicking it is how the driven seat takes the pointer.)
    if (!DRIVE) await page.evaluate(() => setInterval(() => {
      for (const p of document.querySelectorAll('main p, main div')) {
        if (p.childElementCount === 0 && /클릭하면 시작/.test(p.textContent || '')) {
          const cover = p.closest('.absolute.inset-0');
          if (cover) cover.style.display = 'none';
        }
      }
    }, 500)).catch(() => {});
    await page.waitForTimeout(4000);
    // dismiss first-play tours / coach popups that appear right after start
    for (let i = 0; i < 4; i++) if (!(await clickFirst(/^확인$|건너뛰기|닫기|알겠어요|투어 건너뛰기|다음에|^✕$/))) break;
    // Crop box: biggest board/canvas, 4:5, >=600px wide (same rule as the posters).
    const clip = await page.evaluate(({ VW, VH }) => {
      const main = document.querySelector('main') || document.body;
      let best = null, area = 0;
      main.querySelectorAll('canvas, svg, img, [class*="board"], [class*="Board"], [class*="grid"], [class*="table"]').forEach((el) => {
        const r = el.getBoundingClientRect();
        const a = r.width * Math.min(r.height, 1400);
        if (r.width > 160 && r.height > 120 && a > area) { area = a; best = el; }
      });
      // A 3D board's WebGL canvas is the showpiece even when a taller 2D panel
      // around it is bigger: center a 480-wide crop (1:1 with the card, so no
      // magnified text) on the scene.
      const scene = [...main.querySelectorAll('canvas')].find((c) => { const r = c.getBoundingClientRect(); return r.width > 400 && r.height > 250 && c.getContext && !c.getContext('2d'); });
      if (scene) best = scene;
      const w = scene ? 480 : Math.min(VW, Math.max(600, best ? Math.min(best.getBoundingClientRect().width + 32, 820) : 820));
      const h = Math.round(w * 1.25);
      let cx = VW / 2, cyDoc = h / 2;
      if (best) { const r = best.getBoundingClientRect(); cx = r.left + r.width / 2; cyDoc = r.top + scrollY + r.height / 2; }
      window.scrollTo(0, Math.max(0, cyDoc - VH / 2));
      const cy = cyDoc - scrollY;
      const x = Math.round(Math.max(0, Math.min(cx - w / 2, VW - w)));
      const y = Math.round(Math.max(0, Math.min(cy - h / 2, VH - h)));
      return { x, y, w: Math.round(w), h };
    }, { VW, VH });
    // Hand the host's own seat to the bots through the real takeover flow:
    // a side connection on the room channel announces a vote and converts it
    // (no other human exists to vote, so the in-game vote can't pass).
    // Each game stores our seat as localStorage `<game>-seat-<code>` (or -role-).
    const stored = await page.evaluate(() => Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]).filter(([k]) => /-(seat|role)-?\w*-(\d{4,6})$/.test(k) || /-(seat|role)-(\d{4,6})$/.test(k)));
    log.push('ls:' + JSON.stringify(stored).slice(0, 120));
    // secure-match games also keep `<game>-seat-token-<code>` (a hash, not a seat) — skip it
    const hit = stored.find(([k]) => /(\d{4,6})$/.test(k) && !/-token-/.test(k));
    const code = hit ? hit[0].match(/(\d{4,6})$/)[1] : null;
    const seatKeys = [...new Set([hit && hit[1] != null ? String(hit[1]).replace(/"/g, '') : null, '0', 'p1'].filter(Boolean))];
    if (code && !REALTIME.has(id) && !DRIVE) {
      const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/).map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^"|"$/g, '')]));
      const { createClient } = require(path.join(root, 'node_modules/@supabase/supabase-js'));
      const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
      const ch = sb.channel(`${id}-room-${code}`);
      await new Promise((res) => ch.subscribe((s) => s === 'SUBSCRIBED' && res()));
      for (const seatKey of seatKeys.slice(0, 1)) {
        await ch.send({ type: 'broadcast', event: 'bot-takeover-event', payload: { event: { type: 'vote-start', seatKey, reason: 'idle', startedAt: Date.now(), originalUserId: `${code}:${seatKey}`, originalName: '하이라이트' } } });
        await page.waitForTimeout(400);
        await ch.send({ type: 'broadcast', event: 'bot-takeover-event', payload: { event: { type: 'convert', seatKey, at: Date.now() } } });
      }
      await page.waitForTimeout(600);
      await sb.removeAllChannels();
      log.push('takeover@' + code);
    }
    const recStart = (Date.now() - t0) / 1000;
    const end = Date.now() + recordSec * 1000;
    if (DRIVE) {
      // Click the scene once (pointer-lock games start on a click), then walk:
      // hold W with the odd strafe, turn with mouse moves (and a drag, for
      // games that look by dragging), press E/Space/click to interact.
      const cx = clip.x + clip.w / 2, cy = clip.y + clip.h / 2;
      await page.mouse.click(cx, cy).catch(() => {});
      // DRIVE_EYES=1: look before walking. In a flashlight game a wall right ahead
      // is a big white spot, so turn on the spot until the view opens up, then
      // walk straight for a while — random turns end up filming wallpaper.
      if (process.env.DRIVE_EYES) {
        const sharp = require(path.join(root, 'node_modules/sharp'));
        const see = async () => {
          const shot = await page.screenshot({ type: 'jpeg', quality: 40, clip: { x: clip.x, y: clip.y + clip.h * 0.25, width: clip.w, height: clip.h * 0.5 } });
          const px = await sharp(shot).greyscale().resize(32, 20, { fit: 'fill' }).raw().toBuffer();
          return { glare: px.filter((v) => v > 205).length / px.length, dark: px.filter((v) => v < 14).length / px.length };
        };
        const turn = (dx, ms) => page.evaluate(async ([dx, n]) => {
          const t = document.pointerLockElement || document;
          for (let i = 0; i < n; i++) {
            const ev = new MouseEvent('mousemove', { bubbles: true, clientX: innerWidth / 2, clientY: innerHeight / 2 });
            Object.defineProperty(ev, 'movementX', { value: dx / n });
            Object.defineProperty(ev, 'movementY', { value: 0 });
            t.dispatchEvent(ev);
            await new Promise((r) => setTimeout(r, 25));
          }
        }, [dx, Math.round(ms / 25)]).catch(() => {});
        let side = 1;
        while (Date.now() < end) {
          let v = await see();
          for (let i = 0; i < 9 && (v.glare > 0.1 || v.dark > 0.9) && Date.now() < end; i++) { await turn(side * 260, 450); v = await see(); }
          side = Math.random() < 0.5 ? 1 : -1;
          await page.keyboard.down(DRIVE_HOLD);
          for (let i = 0; i < 7 && Date.now() < end; i++) {
            await turn((Math.random() - 0.5) * 60, 350);
            if (Math.random() < 0.25) await page.keyboard.press(DRIVE_TAP[Math.floor(Math.random() * DRIVE_TAP.length)]);
            if ((await see()).glare > 0.16) break;
          }
          await page.keyboard.up(DRIVE_HOLD);
          await clickFirst(/^(\S+\s*)?다음 라운드( 시작)?$|^확인했어요$|다시 하기|한 판 더|^확인$/);
        }
      }
      while (Date.now() < end) {
        const strafe = Math.random() < 0.35 ? DRIVE_STRAFE[Math.floor(Math.random() * DRIVE_STRAFE.length)] : null;
        await page.keyboard.down(DRIVE_HOLD);
        if (strafe) await page.keyboard.down(strafe);
        const dx = (Math.random() - 0.5) * 360;
        if (Math.random() < 0.5) {
          await page.mouse.move(cx, cy);
          await page.mouse.down().catch(() => {});
          await page.mouse.move(cx + dx, cy + (Math.random() - 0.5) * 60, { steps: 14 });
          await page.mouse.up().catch(() => {});
        } else {
          await page.mouse.move(cx + dx, cy, { steps: 14 });
        }
        // CDP mouse moves carry no movementX, so pointer-lock look never turns:
        // send a smooth turn as mousemove events with explicit deltas.
        await page.evaluate(async (dx) => {
          const t = document.pointerLockElement || document;
          for (let i = 0; i < 20; i++) {
            const ev = new MouseEvent('mousemove', { bubbles: true, clientX: innerWidth / 2, clientY: innerHeight / 2 });
            Object.defineProperty(ev, 'movementX', { value: dx / 20 });
            Object.defineProperty(ev, 'movementY', { value: 0 });
            t.dispatchEvent(ev);
            await new Promise((r) => setTimeout(r, 30));
          }
        }, dx * 1.5).catch(() => {});
        // tap the action keys while moving (attacks in a side-scroller)
        const holdUntil = Date.now() + 700 + Math.random() * 1300;
        while (Date.now() < holdUntil) {
          if (Math.random() < (process.env.DRIVE_TAP ? 0.8 : 0.15)) await page.keyboard.press(DRIVE_TAP[Math.floor(Math.random() * DRIVE_TAP.length)]);
          await page.waitForTimeout(220);
        }
        if (strafe) await page.keyboard.up(strafe);
        await page.keyboard.up(DRIVE_HOLD);
        if (Math.random() < 0.15) await page.mouse.click(cx, cy).catch(() => {});
        await clickFirst(/^(\S+\s*)?다음 라운드( 시작)?$|^(\S+\s*)?다음 판$|^확인했어요$|다시 하기|한 판 더|^확인$/);
      }
    } else if (REALTIME.has(process.argv[2])) {
      const START_RT = /잠수$|섬으로 출발/;
      await clickFirst(START_RT);
      await page.waitForTimeout(2500);
      for (let i = 0; i < 4; i++) if (!(await clickFirst(/^확인$|건너뛰기|닫기|알겠어요|시작!?$|^✕$/))) break;
      const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];
      while (Date.now() < end) {
        const k = keys[Math.floor(Math.random() * 4)];
        await page.keyboard.down(k);
        // also steer by mouse for pointer-driven games
        await page.mouse.move(clip.x + Math.random() * clip.w, clip.y + Math.random() * clip.h, { steps: 8 });
        if (guest) await guest.mouse.move(VW * (0.2 + Math.random() * 0.6), VH * (0.2 + Math.random() * 0.6), { steps: 8 }).catch(() => {});
        await page.waitForTimeout(500 + Math.random() * 900);
        await page.keyboard.up(k);
        if (Math.random() < 0.3) await page.keyboard.press('Space');
        if (await clickFirst(/다시 하기|다시하기|한 판 더|재시작|부활/)) await page.waitForTimeout(1500);
        await clickFirst(START_RT);
      }
    } else if (!process.env.MONKEY) {
      // Round-end screens wait for each human's "다음 라운드" — press it for our (bot) seat.
      while (Date.now() < end) {
        await page.waitForTimeout(2000);
        // also role-card acks (마피아·아발론), "ROUND n 시작" (운명전쟁39), album paging (그림 전화기)
        await clickFirst(/^(\S+\s*)?다음 라운드( 시작)?$|^(\S+\s*)?다음 판$|^확인했어요$|^ROUND \d+ 시작$|^다음 장|결과 확정하고 계속하기|^다시하기$/);
      }
    } else {
      // Monkey for the host's own seat: no self-autoplay exists, so on our
      // turn press a random safe action button or a random board point.
      const UNSAFE = /나가|떠나|설정|채팅|룰북|규칙|메뉴|공유|복사|초대|소리|음악|BGM|테마|2D|3D|화질|신고|로비|홈|기권|항복|포기|무르기|무승부|돌리기|숨기기|전체화면|도움|투표|보내기|버그|리포트|🔊|🔇|⚙|📖/;
      while (Date.now() < end) {
        await page.waitForTimeout(900 + Math.random() * 700);
        const cands = await page.evaluate((src) => {
          const re = new RegExp(src);
          return [...document.querySelectorAll('main button')].map((b, i) => {
            const r = b.getBoundingClientRect();
            const t = (b.textContent || '').trim();
            const ok = !b.disabled && r.width > 8 && r.height > 8 && r.top >= 0 && r.bottom <= innerHeight && !re.test(t + (b.getAttribute('aria-label') || ''));
            return ok ? i : -1;
          }).filter((i) => i >= 0);
        }, UNSAFE.source).catch(() => []);
        if (cands.length && Math.random() < 0.6) {
          const i = cands[Math.floor(Math.random() * cands.length)];
          await page.locator('main button').nth(i).click({ timeout: 800 }).catch(() => {});
        } else {
          // only board points inside <main>, never floating (fixed) widgets like the bug-report button
          const px = clip.x + 20 + Math.random() * (clip.w - 40), py = clip.y + 20 + Math.random() * (clip.h - 40);
          const inBoard = await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); if (!el || !el.closest('main')) return false; for (let a = el; a; a = a.parentElement) if (getComputedStyle(a).position === 'fixed') return false; return true; }, [px, py]).catch(() => false);
          if (inBoard) await page.mouse.click(px, py).catch(() => {});
        }
      }
    }
    meta = { id, ok: started, startedAt, recStart, clip, log };
    console.log(id, started ? 'started' : 'NOT-STARTED', JSON.stringify(clip), 'rec@' + recStart.toFixed(1), log.join(' > '));
  } catch (e) {
    meta.error = String(e).slice(0, 200);
    console.log(id, 'ERROR', meta.error, log.join(' > '));
  } finally {
    if (ctx) {
      const v = ctx.pages()[0]?.video();
      await ctx.close();
      if (v) {
        const p = await v.path();
        fs.renameSync(p, path.join(out, id + '.webm'));
      }
    }
    fs.writeFileSync(path.join(out, id + '.json'), JSON.stringify(meta, null, 1));
    await browser.close();
  }
})();
