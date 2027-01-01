import { reducedMotion } from "@/games/shared/impact";

/**
 * 원카드 table effects: throwaway DOM nodes in one overlay layer, moved with the
 * Web Animations API (transform and opacity only) and removed when they finish.
 * Nothing here touches React state, so an effect never re-renders the board.
 * With "움직임 줄이기" on, only the text pops remain (they carry information).
 */

export interface Pt {
  x: number;
  y: number;
}

/** how long a card takes from a hand to the pile */
export const FLY_MS = 320;
export const FLY_EASE = "cubic-bezier(.2,.75,.25,1)";

/** Layout px per screen px: the fullscreen view scales the board with CSS zoom. */
export function zoomOf(el: HTMLElement): number {
  const w = el.offsetWidth;
  return w > 0 ? el.getBoundingClientRect().width / w || 1 : 1;
}

/** Center of `el` in `layer`'s own layout px. */
export function centerIn(layer: HTMLElement, el: Element): Pt {
  const k = zoomOf(layer);
  const L = layer.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: (r.left + r.width / 2 - L.left) / k, y: (r.top + r.height / 2 - L.top) / k };
}

/** A card thrown from my hand before the table has answered. */
export interface Flight {
  card: number;
  from: Pt;
  anim: Animation;
  el: HTMLElement;
}

/** `drag` = how far the finger had already moved the card. */
export function throwCard(layer: HTMLElement, el: HTMLElement, pile: HTMLElement, card: number, drag: Pt): Flight {
  const from = centerIn(layer, el);
  const to = centerIn(layer, pile);
  const scale = el.offsetWidth ? pile.offsetWidth / el.offsetWidth : 1;
  el.style.zIndex = "30";
  const anim = el.animate([{ transform: `translate(${drag.x}px,${drag.y}px)` }, { transform: `translate(${to.x - from.x + drag.x}px,${to.y - from.y + drag.y}px) scale(${scale})` }], { duration: FLY_MS, easing: FLY_EASE, fill: "forwards" });
  return { card, from, anim, el };
}

/** The move didn't go through: the card returns to the hand. */
export function putBack(f: Flight) {
  f.anim.cancel();
  f.el.style.zIndex = "";
}

function spawn(layer: HTMLElement, at: Pt, css: string, text = ""): HTMLElement {
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.style.cssText = `position:absolute;left:${at.x}px;top:${at.y}px;pointer-events:none;will-change:transform,opacity;${css}`;
  el.textContent = text;
  layer.appendChild(el);
  return el;
}

function run(el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
  const a = el.animate(frames, { fill: "both", ...options });
  a.onfinish = () => el.remove();
  a.oncancel = () => el.remove();
}

const C = "translate(-50%,-50%)";

/** Face-down cards sailing from the deck to a seat, one after another. */
export function flyBacks(layer: HTMLElement, from: Pt, to: Pt, count: number) {
  if (reducedMotion()) return;
  const n = Math.min(8, count);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  for (let i = 0; i < n; i++) {
    const el = spawn(layer, from, "width:40px;height:56px;border-radius:7px;border:2px solid rgba(255,255,255,.75);background:repeating-linear-gradient(45deg,#7f1d1d 0 5px,#991b1b 5px 10px);box-shadow:0 6px 14px rgba(0,0,0,.45);z-index:20");
    run(
      el,
      [
        { transform: `${C} scale(1.1)`, opacity: 1 },
        { transform: `${C} translate(${dx * 0.55}px,${dy * 0.55 - 18}px) rotate(${i % 2 ? 16 : -16}deg) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `${C} translate(${dx}px,${dy}px) rotate(0deg) scale(.55)`, opacity: 0.15 },
      ],
      { duration: 380, delay: i * 70, easing: "ease-in-out" },
    );
  }
}

/** A short word that rises off a seat or the pile: "+5", "점프!", "막았다!". */
export function popText(layer: HTMLElement, at: Pt, text: string, color: string, delay = 0, size = 26) {
  const el = spawn(layer, at, `white-space:nowrap;font-weight:900;font-size:${size}px;line-height:1;color:${color};-webkit-text-stroke:5px rgba(2,12,8,.92);paint-order:stroke fill;z-index:30`, text);
  const rise = reducedMotion() ? 0 : 1;
  run(
    el,
    [
      { transform: `${C} scale(${rise ? 0.4 : 1})`, opacity: 0 },
      { transform: `${C} translateY(${-6 * rise}px) scale(${rise ? 1.25 : 1})`, opacity: 1, offset: 0.16 },
      { transform: `${C} translateY(${-10 * rise}px) scale(1)`, opacity: 1, offset: 0.75 },
      { transform: `${C} translateY(${-28 * rise}px) scale(1)`, opacity: 0 },
    ],
    { duration: 1150, delay, easing: "ease-out" },
  );
}

/** Sparks flying out of a point plus one expanding ring. */
export function burst(layer: HTMLElement, at: Pt, color: string, power = 0.5, delay = 0) {
  if (reducedMotion()) return;
  const n = Math.round(8 + power * 12);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
    const d = 46 + power * 70 * (0.6 + Math.random() * 0.6);
    const s = 5 + Math.random() * 6;
    const el = spawn(layer, at, `width:${s}px;height:${s}px;border-radius:2px;background:${i % 3 === 0 ? "#fff" : color};z-index:19`);
    run(
      el,
      [
        { transform: `${C} scale(1)`, opacity: 1 },
        { transform: `${C} translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) rotate(220deg) scale(.2)`, opacity: 0 },
      ],
      { duration: 480 + Math.random() * 220, delay, easing: "cubic-bezier(.1,.7,.3,1)" },
    );
  }
  const ring = spawn(layer, at, `width:70px;height:70px;border-radius:999px;border:4px solid ${color};z-index:18`);
  run(ring, [{ transform: `${C} scale(.5)`, opacity: 0.9 }, { transform: `${C} scale(${2 + power * 1.6})`, opacity: 0 }], { duration: 480, delay, easing: "ease-out" });
}

/** An attack leaving the pile and hitting the player who has to answer it. */
export function shoot(layer: HTMLElement, from: Pt, to: Pt, count: number, delay = 0) {
  const fly = reducedMotion() ? 0 : 340;
  const power = Math.min(1, 0.25 + count / 14);
  if (fly) {
    const s = 20 + power * 22;
    for (let i = 0; i < 4; i++) {
      const k = 1 - i * 0.2;
      const el = spawn(layer, from, `width:${s * k}px;height:${s * k}px;border-radius:999px;background:radial-gradient(circle,#fff 0 18%,#fde047 38%,#f43f5e 68%,transparent 72%);opacity:0;z-index:${22 - i}`);
      run(
        el,
        [
          { transform: `${C} scale(.5)`, opacity: 0.95 * k },
          { transform: `${C} translate(${to.x - from.x}px,${to.y - from.y}px) scale(1.15)`, opacity: 0.95 * k },
        ],
        { duration: fly, delay: delay + i * 32, easing: "cubic-bezier(.5,0,.9,.6)", fill: "forwards" },
      );
    }
    burst(layer, to, "#fb7185", power, delay + fly);
  }
  popText(layer, to, `+${count}장`, "#fda4af", delay + fly, 24 + power * 12);
}

/** One big symbol blooming over the pile (7: the new suit · Q: the turned arrow). */
export function bloom(layer: HTMLElement, at: Pt, symbol: string, color: string, delay = 0, spin = 0) {
  if (reducedMotion()) return;
  const el = spawn(layer, at, `font-size:84px;line-height:1;font-weight:900;color:${color};-webkit-text-stroke:6px rgba(255,255,255,.95);paint-order:stroke fill;z-index:21`, symbol);
  run(
    el,
    [
      { transform: `${C} scale(.3) rotate(${-spin}deg)`, opacity: 0 },
      { transform: `${C} scale(1.15) rotate(0deg)`, opacity: 1, offset: 0.35 },
      { transform: `${C} scale(1.2) rotate(${spin * 0.1}deg)`, opacity: 0.95, offset: 0.6 },
      { transform: `${C} scale(2.1) rotate(${spin * 0.3}deg)`, opacity: 0 },
    ],
    { duration: 820, delay, easing: "ease-out" },
  );
}

/** Paper confetti raining over the whole layer (원카드! and winning). */
export function confetti(layer: HTMLElement, n = 36) {
  if (reducedMotion()) return;
  const colors = ["#fbbf24", "#f43f5e", "#38bdf8", "#34d399", "#e879f9", "#ffffff"];
  const w = layer.offsetWidth;
  const h = layer.offsetHeight;
  for (let i = 0; i < n; i++) {
    const el = spawn(layer, { x: Math.random() * w, y: -10 }, `width:${6 + Math.random() * 5}px;height:${9 + Math.random() * 7}px;border-radius:2px;background:${colors[i % colors.length]};z-index:25`);
    const drift = (Math.random() - 0.5) * 90;
    run(
      el,
      [
        { transform: `${C} rotate(0deg)`, opacity: 1 },
        { transform: `${C} translate(${drift}px,${h * 0.75}px) rotate(${360 + Math.random() * 360}deg)`, opacity: 1, offset: 0.75 },
        { transform: `${C} translate(${drift * 1.3}px,${h}px) rotate(${720 + Math.random() * 360}deg)`, opacity: 0 },
      ],
      { duration: 1100 + Math.random() * 700, delay: Math.random() * 260, easing: "ease-in" },
    );
  }
}

/** "No": a quick side-to-side on a card that can't be played. */
export function wobble(el: HTMLElement) {
  if (reducedMotion()) return;
  el.animate([0, -7, 7, -5, 5, -2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 280, easing: "ease-out" });
}
