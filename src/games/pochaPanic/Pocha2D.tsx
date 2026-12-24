"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { BODY_R, COOKER_INFO, DISH_INFO, ING_INFO, ROLE_INFO, SEAT_COLORS, SEAT_SYMBOLS, ingEmoji } from "./data";
import { cookerView, interactTarget, itemOf, layoutOf } from "./sim";
import type { SceneShared } from "./three/PochaScene";

/**
 * 2D 위에서 본 포장마차 — WebGL이 없거나 "2D 보기"를 고른 기기용 (룰북 §11).
 * 3D와 같은 스냅샷 버퍼를 읽어 캔버스에 그린다. 이름표는 보드의 DOM 이름표를 그대로 쓴다.
 * 색만으로 알리지 않는다: 기구 상태 = 고리 색 + 가운데 아이콘(메뉴·✓·⚠️·🔥), 손님 인내심 = 색 + 얼굴(😊😐😠),
 * 사람 = 자리 색 + 모양.
 */
export default function Pocha2D({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current;
      const sh = shared.current;
      const snap = sh.buf.latest();
      if (!cv || !snap) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      const g = cv.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = "#0f1222";
      g.fillRect(0, 0, w, h);
      const L = layoutOf(snap);
      const scale = Math.min(w / (L.W + 1), h / (L.H + 1));
      const ox = w / 2;
      const oy = h / 2;
      const X = (x: number) => ox + x * scale;
      const Y = (z: number) => oy + z * scale;
      const now = performance.now();
      const time = now / 1000;
      const emoji = (e: string, x: number, y: number, size: number) => {
        g.font = `${Math.round(size)}px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(e, x, y);
      };
      const text = (t: string, x: number, y: number, size: number, color = "#ffffff") => {
        g.font = `bold ${Math.max(9, Math.round(size))}px sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = color;
        g.fillText(t, x, y);
      };
      const ring = (x: number, y: number, r: number, frac: number, color: string) => {
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fillStyle = "rgba(15,23,42,0.85)";
        g.fill();
        g.beginPath();
        g.arc(x, y, r * 0.8, -Math.PI / 2, -Math.PI / 2 + Math.max(0, Math.min(1, frac)) * Math.PI * 2);
        g.strokeStyle = color;
        g.lineWidth = Math.max(2, r * 0.3);
        g.stroke();
      };

      // 바닥: 주방 타일 / 거리
      g.fillStyle = "#d5dbe0";
      g.fillRect(X(-L.W / 2), Y(-L.H / 2), L.W * scale, (L.H / 2 + L.passZ1) * scale);
      g.fillStyle = "#2b2d33";
      g.fillRect(X(-L.W / 2), Y(L.passZ1), L.W * scale, (L.H / 2 - L.passZ1) * scale);
      const rain = !!snap.incident && snap.incident.k === "rain" && snap.t < snap.incident.until;
      if (rain) {
        g.strokeStyle = "rgba(186,230,253,0.45)";
        g.lineWidth = 1;
        for (let i = 0; i < 60; i++) {
          const x = X(-L.W / 2 + ((i * 137.5) % 100) / 100 * L.W);
          const y = Y(L.passZ1 + (((i * 71.3 + time * 220) % 100) / 100) * (L.H / 2 - L.passZ1));
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x - 3, y + 8);
          g.stroke();
        }
      }
      // 조리대
      for (const s of L.strips) {
        g.fillStyle = s.kind === "pass" ? "#a16207" : "#7b8591";
        g.fillRect(X(s.r.x0), Y(s.r.z0), (s.r.x1 - s.r.x0) * scale, (s.r.z1 - s.r.z0) * scale);
        g.strokeStyle = "#1e293b";
        g.lineWidth = 1.5;
        g.strokeRect(X(s.r.x0), Y(s.r.z0), (s.r.x1 - s.r.x0) * scale, (s.r.z1 - s.r.z0) * scale);
      }
      // 칸
      const cell = scale * 0.8;
      for (const sl of L.slots) {
        const st = snap.slots[sl.id];
        const x = X(sl.x);
        const y = Y(sl.z);
        if (sl.kind === "crate" || sl.kind === "ice") {
          g.fillStyle = sl.kind === "ice" ? "#38bdf8" : "#b7793f";
          g.fillRect(x - cell / 2, y - cell / 2, cell, cell);
          emoji(ING_INFO[sl.ing!].emoji, x, y, cell * 0.7);
          if (st.soldOut) text("❌", x, y, cell * 0.8, "#ef4444");
        } else if (sl.kind === "board") {
          g.fillStyle = "#d8b07a";
          g.fillRect(x - cell / 2, y - cell * 0.35, cell, cell * 0.7);
          if (st.prog > 0) ring(x, y - cell * 0.75, cell * 0.3, st.prog / 1600, "#fbbf24");
        } else if (sl.kind === "cooker" && sl.cooker) {
          const v = cookerView(snap, sl.id);
          g.beginPath();
          g.arc(x, y, cell * 0.45, 0, Math.PI * 2);
          g.fillStyle = v.cs === "fire" ? (Math.sin(time * 14) > 0 ? "#f97316" : "#dc2626") : "#27272a";
          g.fill();
          emoji(COOKER_INFO[sl.cooker].emoji, x, y, cell * 0.6);
          if (v.contents.length && v.cs === "idle") text(v.contents.map((c) => ingEmoji(c.ing, c.cut)).join(""), x, y + cell * 0.65, cell * 0.35);
          if (v.cs !== "idle") {
            const col = v.cs === "cooking" ? "#fbbf24" : v.cs === "done" ? "#34d399" : v.cs === "burnt" ? "#ef4444" : "#f97316";
            ring(x, y - cell * 0.85, cell * 0.32, v.cs === "done" ? 1 - v.frac : v.frac, col);
            emoji(v.cs === "cooking" ? DISH_INFO[COOKER_INFO[sl.cooker].dish].emoji : v.cs === "done" ? "✓" : v.cs === "burnt" ? "⚠️" : "🔥", x, y - cell * 0.85, cell * 0.32);
          }
        } else if (sl.kind === "sink") {
          g.fillStyle = "#7dd3fc";
          g.fillRect(x - cell * 0.4, y - cell * 0.45, cell * 0.8, cell * 0.9);
          emoji("🧽", x, y, cell * 0.5);
          if (st.dirty > 0) text(`🍽️${st.dirty}`, x + cell * 0.9, y, cell * 0.35, "#0f172a");
          if (st.prog > 0) ring(x, y - cell * 0.8, cell * 0.3, st.prog / 1800, "#38bdf8");
        } else if (sl.kind === "rack") {
          emoji("🍽️", x, y, cell * 0.6);
          text(`${st.clean}`, x + cell * 0.7, y, cell * 0.4, st.clean ? "#0f172a" : "#dc2626");
        } else if (sl.kind === "trash") emoji("🗑️", x, y, cell * 0.7);
        else if (sl.kind === "hook") {
          g.strokeStyle = "#ef4444";
          g.lineWidth = 2;
          g.beginPath();
          g.arc(x, y, cell * 0.3, 0, Math.PI * 2);
          g.stroke();
        } else if (sl.pass) {
          g.strokeStyle = "rgba(253,230,138,0.6)";
          g.lineWidth = 1;
          g.strokeRect(x - cell * 0.35, y - cell * 0.35, cell * 0.7, cell * 0.7);
        }
      }
      // 테이블 + 손님
      L.tables.forEach((T, k) => {
        const t = snap.tables[k];
        g.fillStyle = "#b91c1c";
        g.fillRect(X(T.rect.x0), Y(T.rect.z0), (T.rect.x1 - T.rect.x0) * scale, (T.rect.z1 - T.rect.z0) * scale);
        text(`${k + 1}`, X(T.x), Y(T.z), scale * 0.45);
        if (t.state === "wait") {
          const frac = Math.max(0, (t.deadline - snap.t) / t.patienceMs);
          const col = frac > 0.5 ? "#34d399" : frac > 0.25 ? "#fbbf24" : "#ef4444";
          g.beginPath();
          g.arc(X(T.x), Y(T.z), 1.6 * scale, 0, Math.PI * 2);
          g.strokeStyle = col;
          g.lineWidth = 2;
          g.setLineDash([5, 4]);
          g.stroke();
          g.setLineDash([]);
          const face = frac > 0.5 ? "😊" : frac > 0.25 ? "😐" : "😠";
          const order = t.dishes.map((d, i) => (t.served[i] ? "✓" : DISH_INFO[d].emoji)).join("");
          g.fillStyle = "rgba(15,23,42,0.85)";
          const bw = scale * (1.1 + t.dishes.length * 0.55);
          g.fillRect(X(T.x) - bw / 2, Y(T.z - 1.25) - scale * 0.32, bw, scale * 0.64);
          emoji(`${face}${order}`, X(T.x), Y(T.z - 1.25), scale * 0.45);
          emoji("🧑", X(T.x - 0.95), Y(T.z), scale * 0.6);
          if (t.group) emoji("🧑", X(T.x + 0.95), Y(T.z), scale * 0.6);
        } else if (t.state === "eat") {
          emoji("😋", X(T.x - 0.95), Y(T.z), scale * 0.6);
          if (t.group) emoji("😋", X(T.x + 0.95), Y(T.z), scale * 0.6);
        }
      });
      // 물건
      for (const b of snap.items) {
        if (b.where === "gone") continue;
        let q = sh.buf.item(b, now, sh.mySeat);
        if (b.where === "cat") {
          const c = sh.buf.cat(now);
          if (c) q = { x: c.x, z: c.z, y: 0.3 };
        }
        const x = X(q.x);
        const y = Y(q.z) - q.y * scale * 0.25;
        const size = scale * 0.5 * (1 + (b.where === "air" ? q.y * 0.15 : 0));
        if (b.kind === "plate") {
          g.beginPath();
          g.arc(x, y, size * 0.55, 0, Math.PI * 2);
          g.fillStyle = "#f8fafc";
          g.fill();
          g.strokeStyle = "#94a3b8";
          g.lineWidth = 1;
          g.stroke();
          if (b.food) emoji(b.food === "burnt" ? "⬛" : DISH_INFO[b.food].emoji, x, y, size * 0.8);
        } else if (b.kind === "ext") emoji("🧯", x, y, size);
        else if (b.kind === "trash") emoji("⬛", x, y, size * 0.8);
        else {
          emoji(ING_INFO[b.kind].emoji, x, y, size);
          if (b.cut) text("✂", x + size * 0.45, y + size * 0.4, size * 0.5, "#fbbf24");
        }
      }
      // 고양이
      const cat = sh.buf.cat(now);
      if (cat) emoji("🐈", X(cat.x), Y(cat.z), scale * 0.8);
      // 대상 칸
      const me = snap.players[sh.mySeat];
      if (me && snap.phase === "work") {
        const { target } = interactTarget(snap, me);
        let tx = NaN;
        let tz = NaN;
        if (target?.type === "slot") {
          tx = L.slots[target.slot].x;
          tz = L.slots[target.slot].z;
        } else if (target?.type === "floor") {
          const it = itemOf(snap, target.item);
          if (it) {
            tx = it.x;
            tz = it.z;
          }
        }
        if (!Number.isNaN(tx)) {
          g.strokeStyle = "#ffffff";
          g.lineWidth = 2.5;
          g.strokeRect(X(tx) - cell * 0.55, Y(tz) - cell * 0.55, cell * 1.1, cell * 1.1);
        }
      }
      // 사람
      for (const p of snap.players) {
        const pos = p.seat === sh.mySeat ? sh.buf.ahead(p.seat, now) : sh.buf.body(p.seat, now);
        if (!pos) continue;
        const r = BODY_R * scale * 1.1;
        g.beginPath();
        g.arc(X(pos.x), Y(pos.z), r, 0, Math.PI * 2);
        g.fillStyle = SEAT_COLORS[p.seat % 6];
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = p.seat === sh.mySeat ? "#ffffff" : "#0f172a";
        g.stroke();
        // 보는 방향
        g.beginPath();
        g.moveTo(X(pos.x + Math.cos(pos.face) * BODY_R * 1.5), Y(pos.z + Math.sin(pos.face) * BODY_R * 1.5));
        g.lineTo(X(pos.x + Math.cos(pos.face + 0.5) * BODY_R), Y(pos.z + Math.sin(pos.face + 0.5) * BODY_R));
        g.lineTo(X(pos.x + Math.cos(pos.face - 0.5) * BODY_R), Y(pos.z + Math.sin(pos.face - 0.5) * BODY_R));
        g.closePath();
        g.fillStyle = "#ffffff";
        g.fill();
        text(SEAT_SYMBOLS[p.seat % 6], X(pos.x), Y(pos.z) + 1, r * 1.1);
        if (p.role !== "none") emoji(ROLE_INFO[p.role].emoji, X(pos.x) - r, Y(pos.z) - r, r * 0.9);
        if (p.act !== "none") emoji(p.act === "chop" ? "🔪" : p.act === "wash" ? "🧽" : "🧯", X(pos.x) + r, Y(pos.z) - r, r * 0.9);
      }
      // 이름표 위치
      for (let seat = 0; seat < sh.labels.length; seat++) {
        const el = sh.labels[seat];
        if (!el) continue;
        const pos = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
        if (!pos) {
          el.style.display = "none";
          continue;
        }
        el.style.display = "";
        el.style.transform = `translate(${X(pos.x).toFixed(1)}px, ${(Y(pos.z) - BODY_R * scale * 1.3 - 14).toFixed(1)}px) translate(-50%, -100%)`;
      }
      sh.shake = Math.max(0, sh.shake - 0.04);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [shared]);
  return <canvas ref={ref} className="h-full w-full" style={{ touchAction: "none" }} />;
}
