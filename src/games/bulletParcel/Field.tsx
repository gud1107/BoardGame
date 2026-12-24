"use client";

import { useEffect, useRef } from "react";
import { BODY_R, EDGE, FOCUS_SPEED, GHOST_COLOR, GRAZE_R, H, HIT_R, INVULN_MS, MAX_STARS, PICK_R, SEAT_COLORS, SEAT_SYMBOLS, SPEED, W, tierOf } from "./data";
import type { SnapBuffer } from "./net";
import { laserDist, liveBullets, liveLasers, warnOf, type LiveBullet, type Volley } from "./patterns";
import type { GameEvent, MatchState } from "./sim";

/**
 * 탄막 택배 마당 캔버스 (룰북 §3·§6·§10).
 *
 * 한 rAF 루프가 큰 마당(나, 또는 탈락 뒤 관전 중인 사람)과 상대 작은 마당들을 다 그린다.
 * 매 프레임: ① 내 캐릭터를 내 입력으로 직접 움직이고 ② 탄막 목록에서 "지금" 탄 위치를 계산해
 * ③ **내 판정점에 닿은 탄·스친 탄·주운 ⭐를 내 기기가 정해서** `onReport`로 보낸다.
 * 탄 위치는 결정적이라 방장이 보는 것과 같다(손님도 공정).
 */

export interface LocalControls {
  mx: number;
  my: number;
  focus: boolean;
  dragX: number;
  dragY: number;
}

export interface SelfState {
  x: number;
  y: number;
  /** 내 화면이 정한 무적 끝 (방장 확인 전에도 같은 탄에 두 번 안 맞게) */
  invulnUntil: number;
  /** 뽁뽁이 예측 (누른 순간) */
  bubbleAt: number;
  seed: number;
}

export interface FieldReport {
  x: number;
  y: number;
  hit: boolean;
  hf: number;
  grazes: number;
  picks: number[];
}

export interface FieldProps {
  buf: SnapBuffer;
  mySeat: number;
  /** 큰 마당에 보이는 자리 (살아 있으면 나, 탈락하면 관전 대상) */
  viewSeat: number;
  selfRef: React.MutableRefObject<SelfState | null>;
  controls: React.MutableRefObject<LocalControls>;
  minis: React.MutableRefObject<Map<number, HTMLCanvasElement>>;
  fresh: { events: GameEvent[]; seq: number };
  onReport: (r: FieldReport) => void;
  /** 내 화면이 맞음을 정한 순간 (소리·진동은 Board가) */
  onLocalHit: () => void;
  onGraze: () => void;
  low: boolean;
  reduceMotion: boolean;
}

interface Particle {
  seat: number;
  k: "spark" | "ring" | "flash" | "text";
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  life: number;
  c: string;
  s: number;
  txt?: string;
}

const TAU = Math.PI * 2;

export default function Field({ buf, mySeat, viewSeat, selfRef, controls, minis, fresh, onReport, onLocalHit, onGraze, low, reduceMotion }: FieldProps) {
  const cvRef = useRef<HTMLCanvasElement | null>(null);
  const parts = useRef<Particle[]>([]);
  const shake = useRef(0);
  const hurtAt = useRef(-99999);
  const propsRef = useRef({ buf, mySeat, viewSeat, onReport, onLocalHit, onGraze, low, reduceMotion });
  useEffect(() => {
    propsRef.current = { buf, mySeat, viewSeat, onReport, onLocalHit, onGraze, low, reduceMotion };
  }, [buf, mySeat, viewSeat, onReport, onLocalHit, onGraze, low, reduceMotion]);

  // 이벤트 → 효과
  useEffect(() => {
    const snap = buf.latest();
    if (!snap) return;
    const P = parts.current;
    for (const e of fresh.events) {
      if (e.k === "arrive") {
        const p = snap.players[e.s];
        if (!p) continue;
        P.push({ seat: e.s, k: "flash", x: W / 2, y: H / 2, vx: 0, vy: 0, t: 0, life: 0.25, c: SEAT_COLORS[e.from] ?? "#fff", s: 1 });
        P.push({ seat: e.s, k: "text", x: W / 2, y: 44, vx: 0, vy: -12, t: 0, life: 1.3, c: SEAT_COLORS[e.from] ?? "#fff", s: 15, txt: `${tierOf(e.weight).emoji} ${tierOf(e.weight).name} 도착!` });
        if (e.s === propsRef.current.viewSeat) shake.current = Math.max(shake.current, 0.35);
      } else if (e.k === "hit" && e.s !== propsRef.current.mySeat) {
        const p = snap.players[e.s];
        if (p) burst(P, e.s, p.x, p.y, "#ff5a6e", 10);
      } else if (e.k === "out") {
        const p = snap.players[e.s];
        if (p) {
          burst(P, e.s, p.x, p.y, SEAT_COLORS[e.s], 26);
          P.push({ seat: e.s, k: "ring", x: p.x, y: p.y, vx: 0, vy: 0, t: 0, life: 0.7, c: "#ffffff", s: 70 });
        }
      } else if (e.k === "bubble") {
        const p = snap.players[e.s];
        if (p) for (let i = 0; i < 3; i++) P.push({ seat: e.s, k: "ring", x: p.x, y: p.y, vx: 0, vy: 0, t: -i * 0.08, life: 0.6, c: "#bfe9ff", s: 120 + i * 50 });
      } else if (e.k === "pick" || e.k === "grazeStar") {
        const p = snap.players[e.s];
        if (p && e.s !== propsRef.current.mySeat) P.push({ seat: e.s, k: "ring", x: p.x, y: p.y, vx: 0, vy: 0, t: 0, life: 0.35, c: "#ffd43b", s: 26 });
      } else if (e.k === "offset") {
        const p = snap.players[e.s];
        if (p) P.push({ seat: e.s, k: "text", x: W / 2, y: 64, vx: 0, vy: -14, t: 0, life: 1.2, c: "#9ae6ff", s: 15, txt: `↩️ 반송 ${e.n}` });
      }
    }
  }, [fresh, buf]);

  useEffect(() => {
    const cv = cvRef.current;
    if (!cv) return;
    const g = cv.getContext("2d");
    if (!g) return;
    let raf = 0;
    let last = performance.now();
    let lastReport = 0;
    let pendingGraze = 0;
    let pendingHit = false;
    let pendingFrom = -1;
    const picked = new Set<number>();
    const hidden = new Set<number>();
    const grazed = new Set<number>();
    const scratch: LiveBullet[] = [];
    const fit = (c: HTMLCanvasElement, maxD: number) => {
      const r = c.getBoundingClientRect();
      const d = Math.min(maxD, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(r.width * d));
      const h = Math.max(1, Math.round(r.height * d));
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { buf, mySeat, viewSeat, onReport, onLocalHit, onGraze, low, reduceMotion } = propsRef.current;
      const snap = buf.latest();
      if (!snap) return;
      const t = buf.simNow(now);
      const server = snap.players[mySeat];

      /* ── 내 캐릭터 ── */
      let me = selfRef.current;
      if (server && (!me || me.seed !== snap.seed || snap.phase === "gameOver" || !server.alive)) {
        me = { x: server.x, y: server.y, invulnUntil: server.invulnUntil, bubbleAt: server.bubbleAt, seed: snap.seed };
        selfRef.current = me;
        if (!server.alive || snap.phase === "gameOver") {
          picked.clear();
          hidden.clear();
        }
      }
      const canMove = !!me && !!server && server.alive && snap.phase !== "gameOver";
      if (me && server && canMove) {
        if (server.bubbleAt > me.bubbleAt) me.bubbleAt = server.bubbleAt;
        const c = controls.current;
        const dl = Math.hypot(c.dragX, c.dragY);
        const speed = c.focus ? FOCUS_SPEED : SPEED;
        if (dl > 0.5) {
          const lim = speed * 1.5 * dt;
          const k = Math.min(1, lim / dl);
          me.x += c.dragX * k;
          me.y += c.dragY * k;
          c.dragX -= c.dragX * k;
          c.dragY -= c.dragY * k;
        } else if (c.mx || c.my) {
          me.x += c.mx * speed * dt;
          me.y += c.my * speed * dt;
        }
        if (me.x <= EDGE || me.x >= W - EDGE) c.dragX = 0;
        if (me.y <= EDGE || me.y >= H - EDGE) c.dragY = 0;
        me.x = Math.max(EDGE, Math.min(W - EDGE, me.x));
        me.y = Math.max(EDGE, Math.min(H - EDGE, me.y));
      }

      /* ── 내 판정 ── */
      if (me && server && server.alive && snap.phase === "play") {
        const inv = t < Math.max(me.invulnUntil, server.invulnUntil);
        const bs = liveBullets(snap.volleys, mySeat, t, me.bubbleAt, scratch);
        let hit = false;
        let from = -1;
        for (const b of bs) {
          if (hidden.has(b.key)) continue;
          const d2 = (b.x - me.x) ** 2 + (b.y - me.y) ** 2;
          if (!inv && d2 < (b.r * 0.8 + HIT_R) ** 2) {
            hit = true;
            from = b.from;
            hidden.add(b.key);
            break;
          }
          if (d2 < GRAZE_R * GRAZE_R && !grazed.has(b.key)) {
            grazed.add(b.key);
            pendingGraze++;
            onGraze();
            if (!low) parts.current.push({ seat: mySeat, k: "spark", x: (b.x + me.x) / 2, y: (b.y + me.y) / 2, vx: (Math.random() - 0.5) * 60, vy: -40, t: 0, life: 0.3, c: "#ffffff", s: 1.4 });
          }
        }
        if (!hit && !inv) {
          for (const l of liveLasers(snap.volleys, mySeat, t, me.bubbleAt)) {
            if (laserDist(l, me.x, me.y) < l.hw + HIT_R - 1) {
              hit = true;
              from = l.from;
              break;
            }
          }
        }
        if (hit) {
          me.invulnUntil = t + INVULN_MS;
          pendingHit = true;
          pendingFrom = from;
          hurtAt.current = now;
          shake.current = Math.max(shake.current, reduceMotion ? 0.2 : 0.8);
          burst(parts.current, mySeat, me.x, me.y, "#ff3b5c", low ? 10 : 22);
          parts.current.push({ seat: mySeat, k: "ring", x: me.x, y: me.y, vx: 0, vy: 0, t: 0, life: 0.4, c: "#ffffff", s: 46 });
          onLocalHit();
        }
        // ⭐ 줍기
        if (server.stars < MAX_STARS) {
          for (const st of snap.stars) {
            if (st.seat !== mySeat || picked.has(st.id)) continue;
            if (Math.hypot(st.x - me.x, st.y - me.y) < PICK_R) {
              picked.add(st.id);
              parts.current.push({ seat: mySeat, k: "ring", x: st.x, y: st.y, vx: 0, vy: 0, t: 0, life: 0.35, c: "#ffd43b", s: 30 });
              parts.current.push({ seat: mySeat, k: "text", x: st.x, y: st.y - 10, vx: 0, vy: -30, t: 0, life: 0.7, c: "#ffe066", s: 12, txt: "+⭐" });
            }
          }
        }
        if (grazed.size > 3000) grazed.clear();
        if (hidden.size > 3000) hidden.clear();
      }
      if (me && server && (now - lastReport > 50 || pendingHit)) {
        lastReport = now;
        const live = new Set(snap.stars.map((s) => s.id));
        const picks = [...picked].filter((id) => live.has(id)).slice(-6);
        onReport({ x: Math.round(me.x * 10) / 10, y: Math.round(me.y * 10) / 10, hit: pendingHit, hf: pendingFrom, grazes: pendingGraze, picks });
        pendingHit = false;
        pendingGraze = 0;
        for (const id of picked) if (!live.has(id) && picked.size > 40) picked.delete(id);
      }

      /* ── 그리기: 큰 마당 ── */
      fit(cv, low ? 1.25 : 2);
      const posOf = (seat: number) => (seat === mySeat && me && canMove ? me : (buf.player(seat, now) ?? snap.players[seat]));
      shake.current = Math.max(0, shake.current - dt * 2.4);
      const sk = shake.current * 5;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cv.width, cv.height);
      const sc = cv.width / W;
      g.setTransform(sc, 0, 0, sc, sk ? (Math.random() - 0.5) * sk * sc : 0, sk ? (Math.random() - 0.5) * sk * sc : 0);
      const vp = snap.players[viewSeat];
      if (vp) {
        const bubbleAt = viewSeat === mySeat && me ? me.bubbleAt : vp.bubbleAt;
        drawArena(g, snap, viewSeat, t, now, posOf(viewSeat), bubbleAt, true, viewSeat === mySeat ? hidden : null, viewSeat === mySeat ? picked : null, scratch, low);
        drawParticles(g, parts.current, viewSeat, dt);
        drawIncoming(g, snap, viewSeat, t);
        if (viewSeat === mySeat && now - hurtAt.current < 420) {
          const k = 1 - (now - hurtAt.current) / 420;
          const grd = g.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.75);
          grd.addColorStop(0, "rgba(255,40,70,0)");
          grd.addColorStop(1, `rgba(255,40,70,${0.55 * k})`);
          g.fillStyle = grd;
          g.fillRect(0, 0, W, H);
        }
      }

      /* ── 작은 마당들 ── */
      for (const [seat, mc] of minis.current) {
        const mg = mc.getContext("2d");
        if (!mg || !snap.players[seat]) continue;
        fit(mc, low ? 1 : 1.5);
        mg.setTransform(1, 0, 0, 1, 0, 0);
        mg.clearRect(0, 0, mc.width, mc.height);
        const ms = mc.width / W;
        mg.setTransform(ms, 0, 0, ms, 0, 0);
        drawArena(mg, snap, seat, t, now, posOf(seat), snap.players[seat].bubbleAt, false, null, null, scratch, true);
        drawParticles(mg, parts.current, seat, 0);
        drawIncoming(mg, snap, seat, t, true);
      }
      // 입자 수명
      const P = parts.current;
      for (let i = P.length - 1; i >= 0; i--) {
        P[i].t += dt;
        if (P[i].t > P[i].life) P.splice(i, 1);
      }
      if (P.length > 400) P.splice(0, P.length - 400);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [selfRef, controls, minis]);

  return <canvas ref={cvRef} className="block h-full w-full" aria-label="내 택배 마당" />;
}

/* ── 그리기 도우미 ─────────────────────────────────────────────────── */

function burst(P: Particle[], seat: number, x: number, y: number, c: string, n: number) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const v = 60 + Math.random() * 160;
    P.push({ seat, k: "spark", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 0.3 + Math.random() * 0.35, c: i % 2 ? c : "#ffffff", s: 1.5 + Math.random() * 2 });
  }
}

function drawFloor(g: CanvasRenderingContext2D, rush: boolean, big: boolean) {
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, rush ? "#2a0f1e" : "#101a33");
  grd.addColorStop(1, rush ? "#3a1020" : "#0b1326");
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // 창고 바닥 타일
  g.strokeStyle = rush ? "rgba(255,120,140,0.07)" : "rgba(140,180,255,0.06)";
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 30; i < W; i += 30) {
    g.moveTo(i, 0);
    g.lineTo(i, H);
    g.moveTo(0, i);
    g.lineTo(W, i);
  }
  g.stroke();
  if (big) {
    // 노란 안전선
    g.strokeStyle = rush ? "rgba(255,90,110,0.35)" : "rgba(255,212,59,0.22)";
    g.setLineDash([10, 8]);
    g.lineWidth = 2;
    g.strokeRect(4, 4, W - 8, H - 8);
    g.setLineDash([]);
  }
}

function drawStar(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = "#7a4d00";
  g.lineWidth = 1.2;
  g.stroke();
}

function drawTelegraph(g: CanvasRenderingContext2D, v: Volley, t: number, color: string) {
  const warn = warnOf(v);
  const k = Math.max(0, Math.min(1, 1 - (v.t0 - t) / warn));
  g.save();
  if (v.kind === "laser") {
    const l = 600;
    g.strokeStyle = color;
    g.globalAlpha = 0.25 + 0.55 * k;
    g.lineWidth = 1 + k * 2;
    g.setLineDash([8, 6]);
    g.lineDashOffset = -t / 30;
    g.beginPath();
    g.moveTo(v.x - Math.cos(v.a) * l, v.y - Math.sin(v.a) * l);
    g.lineTo(v.x + Math.cos(v.a) * l, v.y + Math.sin(v.a) * l);
    g.stroke();
    g.setLineDash([]);
  } else if (v.kind === "wall") {
    g.fillStyle = color;
    g.globalAlpha = 0.3 + 0.5 * k;
    const ca = Math.cos(v.a);
    const sa = Math.sin(v.a);
    for (let i = 0; i < 5; i++) {
      const along = 30 + i * 60;
      const x = Math.abs(ca) > Math.abs(sa) ? (ca > 0 ? 8 : W - 8) : along;
      const y = Math.abs(ca) > Math.abs(sa) ? along : sa > 0 ? 8 : H - 8;
      g.beginPath();
      g.moveTo(x + ca * 8, y + sa * 8);
      g.lineTo(x - sa * 6 - ca * 4, y + ca * 6 - sa * 4);
      g.lineTo(x + sa * 6 - ca * 4, y - ca * 6 - sa * 4);
      g.closePath();
      g.fill();
    }
  } else if (v.kind === "rain") {
    g.fillStyle = color;
    g.globalAlpha = 0.25 + 0.4 * k;
    g.fillRect(0, 0, W, 4);
  } else {
    const x = Math.max(6, Math.min(W - 6, v.x));
    const y = Math.max(6, Math.min(H - 6, v.y));
    g.strokeStyle = color;
    g.globalAlpha = 0.9;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, 6 + (1 - k) * 22, 0, TAU);
    g.stroke();
    g.fillStyle = color;
    g.globalAlpha = 0.35 + 0.5 * k;
    g.fillRect(x - 5, y - 5, 10, 10);
    if (v.kind === "fan") {
      g.globalAlpha = 0.35 * k;
      g.beginPath();
      g.moveTo(x, y);
      g.arc(x, y, 60, v.a - 0.5, v.a + 0.5);
      g.closePath();
      g.fill();
    }
  }
  g.restore();
}

function drawArena(
  g: CanvasRenderingContext2D,
  snap: MatchState,
  seat: number,
  t: number,
  now: number,
  pos: { x: number; y: number },
  bubbleAt: number,
  big: boolean,
  hidden: Set<number> | null,
  picked: Set<number> | null,
  scratch: LiveBullet[],
  low: boolean,
) {
  const p = snap.players[seat];
  drawFloor(g, snap.rush, big);
  if (!p) return;

  // ⭐
  for (const st of snap.stars) {
    if (st.seat !== seat || picked?.has(st.id)) continue;
    const left = st.until - t;
    if (left < 1500 && Math.floor(now / 120) % 2 === 0) continue;
    const pulse = 1 + Math.sin(now / 180 + st.id) * 0.12;
    if (big) {
      g.fillStyle = "rgba(255,212,59,0.18)";
      g.beginPath();
      g.arc(st.x, st.y, 15 * pulse, 0, TAU);
      g.fill();
    }
    drawStar(g, st.x, st.y, 8 * pulse, "#ffd43b");
  }

  // 예고
  for (const v of snap.volleys) {
    if (v.seat !== seat || t >= v.t0 || t < v.t0 - warnOf(v)) continue;
    drawTelegraph(g, v, t, v.from >= 0 ? SEAT_COLORS[v.from] : v.from <= -2 ? GHOST_COLOR : "#8fd3ff");
  }

  // 레이저 (박스 테이프)
  for (const l of liveLasers(snap.volleys, seat, t, bubbleAt)) {
    const len = 600;
    const k = Math.min(1, (t - l.ts) / 80) * Math.min(1, (l.te - t) / 120);
    g.save();
    g.translate(l.x, l.y);
    g.rotate(l.a);
    const col = l.from >= 0 ? SEAT_COLORS[l.from] : "#8fd3ff";
    g.globalAlpha = 0.35 * k;
    g.fillStyle = col;
    g.fillRect(-len, -l.hw * 2, len * 2, l.hw * 4);
    g.globalAlpha = k;
    g.fillStyle = "#d9a35b";
    g.fillRect(-len, -l.hw, len * 2, l.hw * 2);
    if (big) {
      g.fillStyle = "rgba(120,70,20,0.45)";
      for (let i = -len; i < len; i += 14) g.fillRect(i + ((now / 8) % 14), -l.hw, 5, l.hw * 2);
    }
    g.restore();
  }

  // 탄
  const bs = liveBullets(snap.volleys, seat, t, bubbleAt, scratch);
  for (const b of bs) {
    if (hidden?.has(b.key)) continue;
    if (b.from <= -2) {
      // 👻 유령 돌풍 탄 = 속 빈 보라 고리 (가운데 점은 쏜 탈락자 색) — 모양만으로도 기본 탄과 구분
      g.strokeStyle = GHOST_COLOR;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, TAU);
      g.stroke();
      g.fillStyle = SEAT_COLORS[-2 - b.from] ?? "#fff";
      g.beginPath();
      g.arc(b.x, b.y, b.r * 0.35, 0, TAU);
      g.fill();
    } else if (b.from < 0) {
      // 기본 탄 = 동그라미
      if (big && !low) {
        g.fillStyle = "rgba(92,200,255,0.25)";
        g.beginPath();
        g.arc(b.x, b.y, b.r + 2.5, 0, TAU);
        g.fill();
      }
      g.fillStyle = "#5cc8ff";
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, TAU);
      g.fill();
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(b.x, b.y, b.r * 0.5, 0, TAU);
      g.fill();
    } else {
      // 택배 탄 = 네모 상자 (보낸 사람 색 + 흰 테두리 + 테이프 줄)
      const s = b.r * 1.15;
      g.save();
      g.translate(b.x, b.y);
      g.rotate((b.key % 7) * 0.4 + now / 400);
      g.fillStyle = SEAT_COLORS[b.from] ?? "#fff";
      g.fillRect(-s, -s, s * 2, s * 2);
      g.strokeStyle = "#ffffff";
      g.lineWidth = 1.3;
      g.strokeRect(-s, -s, s * 2, s * 2);
      if (big) {
        g.fillStyle = "rgba(90,50,10,0.55)";
        g.fillRect(-0.9, -s, 1.8, s * 2);
      }
      g.restore();
    }
  }

  // 캐릭터
  if (p.alive) {
    const inv = t < p.invulnUntil;
    const blink = inv && Math.floor(now / 90) % 2 === 0;
    const col = SEAT_COLORS[seat];
    g.save();
    g.globalAlpha = blink ? 0.35 : 1;
    // 그림자
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.beginPath();
    g.ellipse(pos.x, pos.y + BODY_R * 0.9, BODY_R * 0.9, BODY_R * 0.35, 0, 0, TAU);
    g.fill();
    // 몸 (택배 기사 동그라미 + 모자)
    g.fillStyle = col;
    g.beginPath();
    g.arc(pos.x, pos.y, BODY_R, 0, TAU);
    g.fill();
    g.strokeStyle = "#0b1326";
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = "#1f2a44";
    g.beginPath();
    g.arc(pos.x, pos.y - 2, BODY_R * 0.92, Math.PI * 1.05, Math.PI * 1.95);
    g.closePath();
    g.fill();
    g.fillRect(pos.x - 1, pos.y - BODY_R * 0.62, BODY_R * 1.05, 2.4);
    g.restore();
    // 판정점 (언제나 보이게, 집중 이동이면 더 크게)
    g.fillStyle = "#ffffff";
    g.strokeStyle = "#ff3b5c";
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(pos.x, pos.y + 1, p.focus ? HIT_R + 1 : HIT_R, 0, TAU);
    g.fill();
    g.stroke();
    if (big) {
      g.fillStyle = "#ffffff";
      g.font = "bold 9px system-ui, sans-serif";
      g.textAlign = "center";
      g.fillText(SEAT_SYMBOLS[seat], pos.x, pos.y - BODY_R - 4);
    }
    // 뽁뽁이 막
    if (bubbleAt > 0 && t - bubbleAt < 1200) {
      g.strokeStyle = "rgba(191,233,255,0.8)";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(pos.x, pos.y, BODY_R + 6 + Math.sin(now / 60) * 1.5, 0, TAU);
      g.stroke();
    }
  } else {
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#ffffff";
    g.font = `bold ${big ? 26 : 40}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.fillText("탈락", W / 2, H / 2 + 10);
  }
}

function drawIncoming(g: CanvasRenderingContext2D, snap: MatchState, seat: number, t: number, mini = false) {
  const list = snap.parcels.filter((q) => q.to === seat).sort((a, b) => a.arriveAt - b.arriveAt);
  if (!list.length) return;
  let x = 8;
  for (const q of list.slice(0, 4)) {
    const w = mini ? 64 : 74;
    const left = Math.max(0, q.arriveAt - t);
    const frac = Math.max(0, Math.min(1, left / Math.max(1, q.arriveAt - q.sentAt)));
    const col = SEAT_COLORS[q.from] ?? "#fff";
    g.fillStyle = "rgba(6,10,22,0.82)";
    g.fillRect(x, 8, w, mini ? 30 : 24);
    g.strokeStyle = col;
    g.lineWidth = mini ? 3 : 1.5;
    g.strokeRect(x, 8, w, mini ? 30 : 24);
    g.fillStyle = col;
    g.fillRect(x, mini ? 34 : 28, w * frac, 4);
    g.fillStyle = "#ffffff";
    g.font = `bold ${mini ? 22 : 11}px system-ui, sans-serif`;
    g.textAlign = "left";
    g.fillText(`🚚${SEAT_SYMBOLS[q.from] ?? ""}${q.weight}`, x + 4, mini ? 32 : 24);
    if (!mini) {
      g.textAlign = "right";
      g.fillText(`${(left / 1000).toFixed(1)}s`, x + w - 4, 24);
    }
    x += w + 6;
  }
}

function drawParticles(g: CanvasRenderingContext2D, P: Particle[], seat: number, dt: number) {
  for (const p of P) {
    if (p.seat !== seat || p.t < 0) continue;
    const k = 1 - p.t / p.life;
    if (dt) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.k === "spark") {
        p.vx *= 0.92;
        p.vy *= 0.92;
      }
    }
    g.globalAlpha = Math.max(0, k);
    if (p.k === "spark") {
      g.fillStyle = p.c;
      g.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    } else if (p.k === "ring") {
      g.strokeStyle = p.c;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(1, p.s * (1 - k * 0.8)), 0, TAU);
      g.stroke();
    } else if (p.k === "flash") {
      g.fillStyle = p.c;
      g.globalAlpha = k * 0.25;
      g.fillRect(0, 0, W, H);
    } else if (p.k === "text" && p.txt) {
      g.fillStyle = p.c;
      g.font = `bold ${p.s}px system-ui, sans-serif`;
      g.textAlign = "center";
      g.strokeStyle = "rgba(0,0,0,0.7)";
      g.lineWidth = 3;
      g.strokeText(p.txt, p.x, p.y);
      g.fillText(p.txt, p.x, p.y);
    }
  }
  g.globalAlpha = 1;
}

