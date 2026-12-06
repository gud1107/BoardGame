"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { BLAST_R, FIRE_GAP_MS, H, RELOAD_MS, SEAT_COLORS, STAGES, TARGETS, TOUCH_SLOP, TWIN_WINDOW_MS, W, WIRE_LOOKS } from "./data";
import type { SnapBuffer } from "./net";
import { newGun, settleGun, startReload } from "./gun";
import { BOSS_R, bossCenter, fuseAt, pickAt, targetPos, type GameEvent, type ShotInput, type Target } from "./sim";
import type { RangeLink } from "./three/RangeScene3D";
import { boothLayer, drawBalloon, drawBomb, drawBossBody, drawCrosshair, drawItem, drawWire, stageBackground } from "./art";

/**
 * 사격장 캔버스 (룰북 §2·§10·§11): 매 프레임 `buf.simNow()` 시각으로 표적을 식대로 그리고,
 * 내 조준·사격은 내 화면에서 바로 판정해 방장에게 보낸다(맞힌 표적은 확인 전까지 미리 숨김).
 * 탄창·재장전도 이 기기가 센다.
 */

type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; kind: "spark" | "smoke" | "ring" | "text" | "flash" | "shard"; text?: string };

export interface RangeProps {
  buf: SnapBuffer;
  mySeat: number;
  names: Record<number, string>;
  fresh: { events: GameEvent[]; seq: number };
  /** 바뀔 때마다 재장전 (키보드·버튼) */
  reloadSeq: number;
  onShot: (shot: ShotInput) => void;
  onAim: (x: number, y: number) => void;
  /** 탄창 상태가 바뀜 */
  onGun: (ammo: number, reloading: boolean) => void;
  onDry: () => void;
  onReload: () => void;
  low: boolean;
  reduceMotion: boolean;
  touch: boolean;
  /** 사격 가능한가 (놀이 중) */
  live: boolean;
  /**
   * 🧊 3D 무대가 뒤에 깔려 있음: 배경·부스·폭탄 몸통·풍선·아이템·보스 몸통은 3D가 그리고, 이 캔버스는
   * 투명하게 시간 고리·숫자 판·전선·조준점·효과만 그린다. `link`로 미리 숨긴 표적과 흔들림을 3D와 나눈다.
   */
  scene3d?: boolean;
  link?: MutableRefObject<RangeLink>;
}

export default function Range({ buf, mySeat, names, fresh, reloadSeq, onShot, onAim, onGun, onDry, onReload, low, reduceMotion, touch, live, scene3d = false, link }: RangeProps) {
  const gun = useRef(newGun());
  const gunSeed = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const aim = useRef<{ x: number; y: number; seen: boolean }>({ x: W / 2, y: H / 2, seen: false });
  const gone = useRef(link?.current.gone ?? new Map<number, number>());
  const fx = useRef<Particle[]>([]);
  const holes = useRef<{ x: number; y: number; at: number; seat: number }[]>([]);
  const shake = useRef(link?.current.shake ?? { until: 0, amp: 0 });
  const propsRef = useRef({ names, low, reduceMotion, live, touch, mySeat, scene3d });
  useEffect(() => {
    propsRef.current = { names, low, reduceMotion, live, touch, mySeat, scene3d };
  }, [names, low, reduceMotion, live, touch, mySeat, scene3d]);
  const cbRef = useRef({ onShot, onAim, onGun, onDry, onReload });
  useEffect(() => {
    cbRef.current = { onShot, onAim, onGun, onDry, onReload };
  }, [onShot, onAim, onGun, onDry, onReload]);
  const report = () => cbRef.current.onGun(gun.current.ammo, gun.current.reloadUntil > 0);
  const reload = () => {
    if (startReload(gun.current, performance.now())) {
      cbRef.current.onReload();
      report();
    }
  };
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  });
  const firstSeq = useRef(reloadSeq);
  useEffect(() => {
    if (reloadSeq !== firstSeq.current) reloadRef.current();
  }, [reloadSeq]);

  /* ── FX ── */
  const burst = (x: number, y: number, color: string, n: number, speed = 220, kind: Particle["kind"] = "spark") => {
    const lim = propsRef.current.low ? Math.ceil(n / 2) : n;
    for (let i = 0; i < lim; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.8);
      fx.current.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0, max: 380 + Math.random() * 300, color, size: kind === "shard" ? 3 + Math.random() * 3 : 1.5 + Math.random() * 2, kind });
    }
  };
  const ring = (x: number, y: number, color: string, size = 30, max = 380) => fx.current.push({ x, y, vx: 0, vy: 0, life: 0, max, color, size, kind: "ring" });
  const text = (x: number, y: number, t: string, color: string, size = 14) => fx.current.push({ x, y, vx: 0, vy: -38, life: 0, max: 950, color, size, kind: "text", text: t });

  /* ── 이벤트 → 그림 효과 ── */
  useEffect(() => {
    const me = propsRef.current.mySeat;
    for (const e of fresh.events) {
      switch (e.k) {
        case "shot":
          if (e.s !== me) {
            burst(e.x, e.y, SEAT_COLORS[e.s % 4], 4, 120);
            if (!e.hit) holes.current.push({ x: e.x, y: e.y, at: performance.now(), seat: e.s });
          }
          break;
        case "defuse": {
          const col = e.kind === "twin" ? "#b9a8ff" : e.kind === "cluster" ? "#ffae6b" : "#ffe9a0";
          burst(e.x, e.y, col, 14, 260, "shard");
          ring(e.x, e.y, "#ffffff", 26);
          text(e.x, e.y - 22, `+${e.pts}`, SEAT_COLORS[e.s % 4], e.clutch ? 16 : 14);
          if (e.clutch) text(e.x, e.y - 42, "간발!", "#ffe14d", 18);
          break;
        }
        case "armorHit":
          burst(e.x, e.y, "#dfe7f0", 8, 200, "shard");
          text(e.x, e.y - 20, `장갑 ${e.left}`, "#dfe7f0", 12);
          break;
        case "split":
          ring(e.x, e.y, "#ffae6b", 40);
          break;
        case "boom":
          fx.current.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0, max: 420, color: "#fff2c0", size: 90, kind: "flash" });
          burst(e.x, e.y, "#ff8a3d", 26, 320);
          burst(e.x, e.y, "#3b3640", 10, 90, "smoke");
          ring(e.x, e.y, "#ff6a3d", 70, 520);
          if (!propsRef.current.reduceMotion) Object.assign(shake.current, { until: performance.now() + 380, amp: 9 });
          break;
        case "civ":
          burst(e.x, e.y, "#ffd1dc", 16, 240, "shard");
          text(e.x, e.y - 18, "앗! 풍선 친구", "#ff8fab", 15);
          if (!propsRef.current.reduceMotion) Object.assign(shake.current, { until: performance.now() + 220, amp: 4 });
          break;
        case "twinPrime":
          ring(e.x, e.y, "#b9a8ff", 34, 500);
          text(e.x, e.y - 22, "짝도 빨리!", "#d6ccff", 13);
          break;
        case "twinDone":
          text(e.x, e.y - 40, "⛓ 쌍둥이 해체!", "#d6ccff", 16);
          break;
        case "twinReset":
          text(e.x, e.y - 20, "다시 잠김", "#ff9a9a", 12);
          break;
        case "item":
          ring(e.x, e.y, e.kind === "clock" ? "#ffe08a" : e.kind === "med" ? "#ffffff" : "#ffae6b", 40, 520);
          text(e.x, e.y - 22, e.kind === "clock" ? "⏱️ 시간 멈춤!" : e.kind === "med" ? "✚ 목숨 +1" : "💥 폭발탄!", "#fff", 15);
          break;
        case "blastFx":
          ring(e.x, e.y, "#ffae3d", BLAST_R, 420);
          burst(e.x, e.y, "#ffcf6b", 12, 260);
          break;
        case "wire":
          if (e.ok) {
            burst(e.x, e.y, WIRE_LOOKS[e.look].color, 12, 220, "shard");
            text(e.x, e.y - 20, "✂ 싹둑", "#fff", 14);
          } else {
            ring(e.x, e.y, "#ff4d4d", 34);
            text(e.x, e.y - 20, "✖ 순서 틀림 −4초", "#ff8080", 14);
            if (!propsRef.current.reduceMotion) Object.assign(shake.current, { until: performance.now() + 200, amp: 4 });
          }
          break;
        case "bossBoom": {
          const latest = buf.latest();
          const c = latest ? bossCenter(latest, latest.t) : { x: W / 2, y: 200 };
          fx.current.push({ x: c.x, y: c.y, vx: 0, vy: 0, life: 0, max: 700, color: "#fff2c0", size: 220, kind: "flash" });
          burst(c.x, c.y, "#ff8a3d", 40, 420);
          ring(c.x, c.y, "#ff6a3d", 160, 700);
          if (!propsRef.current.reduceMotion) Object.assign(shake.current, { until: performance.now() + 700, amp: 14 });
          break;
        }
        case "bossDefused": {
          const latest = buf.latest();
          const c = latest ? bossCenter(latest, latest.t) : { x: W / 2, y: 200 };
          burst(c.x, c.y, "#ffe14d", 40, 360, "shard");
          ring(c.x, c.y, "#ffffff", 120, 800);
          break;
        }
      }
    }
  }, [fresh, buf]);

  /* ── 사격 ── */
  const fire = (x: number, y: number, isTouch: boolean) => {
    const p = propsRef.current;
    const snap = buf.latest();
    if (!p.live || !snap || snap.phase !== "play") return;
    const now = performance.now();
    const g = gun.current;
    if (g.reloadUntil > now) {
      cbRef.current.onDry();
      return;
    }
    settleGun(g, now);
    if (g.ammo <= 0) {
      cbRef.current.onDry();
      reload();
      return;
    }
    if (now - g.lastShot < FIRE_GAP_MS) return;
    g.lastShot = now;
    g.ammo--;
    const t = buf.simNow(now);
    const view = { ...snap, targets: snap.targets.filter((q) => !gone.current.has(q.id)) };
    const hit = pickAt(view, x, y, t, isTouch ? TOUCH_SLOP : 0);
    g.n++;
    cbRef.current.onShot({ n: g.n, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, at: Math.round(t), tid: hit?.id ?? -1, touch: isTouch });
    // 내 화면 효과 (바로)
    burst(x, y, SEAT_COLORS[p.mySeat % 4], 6, 160);
    if (hit) {
      const instant = hit.kind === "bomb" || hit.kind === "mini" || hit.kind === "cluster" || hit.kind === "clock" || hit.kind === "med" || hit.kind === "blast" || hit.kind === "civ";
      const wireOk = hit.kind === "wire" && snap.boss && hit.wire === snap.boss.order[snap.boss.cut];
      if (instant || wireOk) gone.current.set(hit.id, now + 900);
    } else holes.current.push({ x, y, at: now, seat: p.mySeat });
    if (g.ammo <= 0) reload();
    else report();
  };

  const fireRef = useRef(fire);
  useEffect(() => {
    fireRef.current = fire;
  });

  const toLocal = (e: { clientX: number; clientY: number }) => {
    const cv = canvasRef.current;
    if (!cv) return null;
    const r = cv.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const move = (e: PointerEvent) => {
      const q = toLocal(e);
      if (!q) return;
      aim.current = { x: q.x, y: q.y, seen: true };
      cbRef.current.onAim(q.x, q.y);
    };
    const down = (e: PointerEvent) => {
      const q = toLocal(e);
      if (!q) return;
      e.preventDefault();
      aim.current = { x: q.x, y: q.y, seen: true };
      cbRef.current.onAim(q.x, q.y);
      if (e.button === 2) {
        reloadRef.current();
        return;
      }
      if (e.button !== 0) return;
      fireRef.current(q.x, q.y, e.pointerType !== "mouse");
    };
    const ctx = (e: Event) => e.preventDefault();
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerdown", down);
    cv.addEventListener("contextmenu", ctx);
    return () => {
      cv.removeEventListener("pointermove", move);
      cv.removeEventListener("pointerdown", down);
      cv.removeEventListener("contextmenu", ctx);
    };
  }, [buf]);

  /* ── 그리기 루프 ── */
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const c = cv.getContext("2d");
    if (!c) return;
    let raf = 0;
    let last = performance.now();
    let scale = 1;
    const resize = () => {
      const p = propsRef.current;
      const dpr = Math.min(p.low ? 1.25 : 2, window.devicePixelRatio || 1);
      const w = cv.clientWidth || W;
      scale = (w / W) * dpr;
      cv.width = Math.round(W * scale);
      cv.height = Math.round(H * scale);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const dt = Math.min(50, now - last);
      last = now;
      const snap = buf.latest();
      if (!snap) return;
      const p = propsRef.current;
      // 새 판이면 총도 새로 · 재장전 끝
      if (gunSeed.current !== snap.seed) {
        gunSeed.current = snap.seed;
        gun.current = newGun();
        report();
      } else if (gun.current.reloadUntil && gun.current.reloadUntil <= now) {
        settleGun(gun.current, now);
        report();
      }
      const t = buf.simNow(now);
      const stage = STAGES[snap.stage] ?? STAGES[0];
      c.setTransform(1, 0, 0, 1, 0, 0);
      let sx = 0;
      let sy = 0;
      if (shake.current.until > now) {
        const k = (shake.current.until - now) / 400;
        sx = (Math.random() - 0.5) * shake.current.amp * k * 2;
        sy = (Math.random() - 0.5) * shake.current.amp * k * 2;
      }
      if (p.scene3d) c.clearRect(0, 0, cv.width, cv.height);
      else c.drawImage(stageBackground(stage.id, Math.round(scale * 100) / 100), sx * scale, sy * scale, cv.width, cv.height);
      c.setTransform(scale, 0, 0, scale, sx * scale, sy * scale);

      // 멈춤 시계: 푸른 막
      const frozen = t < snap.freezeUntil;
      if (frozen) {
        c.fillStyle = "rgba(120,170,255,.16)";
        c.fillRect(0, 0, W, H);
      }

      // 총알 자국
      holes.current = holes.current.filter((h) => now - h.at < 2600);
      for (const h of holes.current) {
        const a = 1 - (now - h.at) / 2600;
        c.fillStyle = `rgba(20,14,10,${0.55 * a})`;
        c.beginPath();
        c.arc(h.x, h.y, 2.6, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = `rgba(255,255,255,${0.25 * a})`;
        c.lineWidth = 0.8;
        c.stroke();
      }

      for (const [id, exp] of gone.current) if (exp < now || !snap.targets.some((q) => q.id === id)) gone.current.delete(id);
      const visible = snap.targets.filter((q) => !gone.current.has(q.id));

      // 보스
      const boss = snap.boss;
      if (boss && snap.seg === "boss") {
        const bc = bossCenter(snap, t);
        const rewinding = t < boss.rewindUntil;
        const bfuse = boss.fuse - (frozen || rewinding ? 0 : Math.max(0, t - Math.max(snap.t, snap.freezeUntil)));
        if (!p.scene3d) drawBossBody(c, stage.id, bc.x, bc.y, BOSS_R, bfuse, boss.fuseMax, now, rewinding);
        if (!rewinding) {
          const next = boss.order[boss.cut];
          for (const w of visible) if (w.kind === "wire") {
            const wp = targetPos(snap, w, t);
            drawWire(c, bc.x, bc.y, wp.x, wp.y, TARGETS.wire.r, w.wire, now, snap.options.difficulty === "easy" && w.wire === next);
          }
        }
      }

      // 쌍둥이 사슬
      const byId = new Map(visible.map((q) => [q.id, q]));
      c.setLineDash([5, 5]);
      c.lineWidth = 2;
      for (const q of visible) {
        if (q.kind !== "twin" || q.pair < q.id) continue;
        const mate = byId.get(q.pair);
        if (!mate) continue;
        const a = targetPos(snap, q, t);
        const b = targetPos(snap, mate, t);
        c.strokeStyle = q.primedAt > 0 || mate.primedAt > 0 ? "rgba(255,255,255,.9)" : "rgba(185,168,255,.65)";
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
      }
      c.setLineDash([]);

      // 표적 (풍선 → 아이템 → 폭탄 순: 폭탄이 위에)
      const order = (q: Target) => (q.kind === "civ" ? 0 : q.kind === "clock" || q.kind === "med" || q.kind === "blast" ? 1 : q.kind === "wire" ? -1 : 2);
      const list = [...visible].sort((a, b) => order(a) - order(b));
      for (const q of list) {
        if (q.kind === "wire") continue;
        const pos = targetPos(snap, q, t);
        const r = TARGETS[q.kind].r;
        if (pos.x < -r * 2 || pos.x > W + r * 2 || pos.y < -r * 3 || pos.y > H + r * 2) continue;
        if (q.kind === "civ") {
          if (!p.scene3d) drawBalloon(c, pos.x, pos.y, r, q.id, now);
        } else if (q.kind === "clock" || q.kind === "med" || q.kind === "blast") {
          if (!p.scene3d) drawItem(c, pos.x, pos.y, r, q.kind, now);
        }
        else {
          const f = fuseAt(snap, q, t);
          const primed = q.kind === "twin" && q.primedAt > 0 ? Math.max(0, 1 - (t - q.primedAt) / TWIN_WINDOW_MS) : undefined;
          drawBomb(c, pos.x, pos.y, r, q.kind, f, q.fuseMax, now, { hp: q.hp, primed, low: p.low, hud: p.scene3d });
        }
      }

      // 부스 (앞)
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (!p.scene3d) c.drawImage(boothLayer(Math.round(scale * 100) / 100), sx * scale, sy * scale, cv.width, cv.height);
      c.setTransform(scale, 0, 0, scale, sx * scale, sy * scale);

      // 효과
      const k = dt / 1000;
      fx.current = fx.current.filter((q) => (q.life += dt) < q.max);
      for (const q of fx.current) {
        const a = 1 - q.life / q.max;
        if (q.kind === "ring") {
          c.strokeStyle = q.color;
          c.globalAlpha = a;
          c.lineWidth = 3 * a + 0.5;
          c.beginPath();
          c.arc(q.x, q.y, q.size * (0.4 + 0.8 * (q.life / q.max)), 0, Math.PI * 2);
          c.stroke();
        } else if (q.kind === "flash") {
          const g = c.createRadialGradient(q.x, q.y, 0, q.x, q.y, q.size);
          g.addColorStop(0, `rgba(255,250,220,${0.9 * a})`);
          g.addColorStop(0.4, `rgba(255,150,60,${0.6 * a})`);
          g.addColorStop(1, "rgba(255,80,0,0)");
          c.globalAlpha = 1;
          c.fillStyle = g;
          c.fillRect(q.x - q.size, q.y - q.size, q.size * 2, q.size * 2);
        } else if (q.kind === "text") {
          q.y += q.vy * k;
          c.globalAlpha = Math.min(1, a * 1.6);
          c.font = `900 ${q.size}px system-ui, sans-serif`;
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.lineWidth = 3;
          c.strokeStyle = "rgba(0,0,0,.7)";
          c.strokeText(q.text ?? "", q.x, q.y);
          c.fillStyle = q.color;
          c.fillText(q.text ?? "", q.x, q.y);
        } else {
          q.vy += (q.kind === "smoke" ? -30 : 420) * k;
          q.x += q.vx * k;
          q.y += q.vy * k;
          c.globalAlpha = a;
          c.fillStyle = q.color;
          if (q.kind === "smoke") {
            c.beginPath();
            c.arc(q.x, q.y, q.size * 4 * (1.4 - a), 0, Math.PI * 2);
            c.fill();
          } else c.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
        }
      }
      c.globalAlpha = 1;

      // 다른 사람 조준점
      for (const pl of snap.players) {
        if (pl.seat === p.mySeat) continue;
        const a2 = buf.aim(pl.seat, now);
        if (a2) drawCrosshair(c, a2.x, a2.y, pl.seat, false, p.names[pl.seat]);
      }
      // 내 조준점 (마우스 · 터치는 마지막으로 누른 곳)
      if (aim.current.seen && snap.phase === "play") {
        drawCrosshair(c, aim.current.x, aim.current.y, p.mySeat, true);
        const g = gun.current;
        if (g.reloadUntil > now) {
          const f = 1 - (g.reloadUntil - now) / RELOAD_MS;
          c.strokeStyle = "#fff";
          c.lineWidth = 2.5;
          c.beginPath();
          c.arc(aim.current.x, aim.current.y, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f);
          c.stroke();
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [buf]);

  return <canvas ref={canvasRef} className={`relative block h-full w-full touch-none ${touch ? "" : "cursor-none"}`} aria-label="사격장 — 폭탄을 쏘아 해체하세요. 풍선 친구는 쏘면 안 돼요." />;
}
