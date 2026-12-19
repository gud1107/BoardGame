"use client";

import type { CSSProperties, ReactNode } from "react";
import { CLOTH_COUNT, HAIR_COLOR_COUNT, SKIN_COUNT, type Body, type Look, type Night, type Passenger } from "./engine";

/**
 * SVG art for 공포의 엘리베이터 — every passenger is drawn from its `look` + `body`,
 * so the monster signs are just different parameters on the same figure
 * (black eyes, a grin, a bent neck, six fingers, backward feet, floating,
 * dripping, never blinking, no shadow under the flashlight, a wrong mirror
 * image). Nothing here knows who is a monster — it only draws what the
 * engine says is visible.
 */

export const SKINS = ["#f6d7bf", "#eac09b", "#d9a77c", "#b97f55", "#8a5a3b"];
export const HAIR_COLORS = ["#1c1714", "#3b2618", "#6b4428", "#a9824f", "#5a5f66"];
export const CLOTHES = ["#3a4a6b", "#7a2e2e", "#2f5d50", "#c9a227", "#5b4b8a", "#d9d4c7", "#2b2b2b", "#9c5a3c", "#4d7ea8"];
const PALE = "#cdd6da";

type Drawable = Pick<Passenger, "id" | "look" | "body" | "badge">;

/** keyframes shared by every figure on the page */
export function SceneStyles() {
  return (
    <style>{`
@keyframes he-blink { 0%, 93%, 100% { transform: scaleY(0) } 96% { transform: scaleY(1) } }
.he-lid { transform-box: fill-box; transform-origin: 50% 0%; transform: scaleY(0); animation: he-blink 3.6s infinite; }
@keyframes he-drip { 0% { transform: translateY(0); opacity: 0 } 15% { opacity: .95 } 100% { transform: translateY(46px); opacity: 0 } }
.he-drip { animation: he-drip 1.3s linear infinite; }
@keyframes he-bob { 0%, 100% { transform: translateY(-17px) } 50% { transform: translateY(-22px) } }
.he-float { animation: he-bob 2.6s ease-in-out infinite; }
@keyframes he-flicker { 0%, 100% { opacity: 1 } 41% { opacity: 1 } 42% { opacity: .25 } 44% { opacity: 1 } 71% { opacity: 1 } 72% { opacity: .4 } 73% { opacity: 1 } }
.he-flicker { animation: he-flicker 5.3s infinite; }
@keyframes he-sway { 0%, 100% { transform: rotate(-0.6deg) } 50% { transform: rotate(0.6deg) } }
.he-sway { transform-box: fill-box; transform-origin: 50% 100%; animation: he-sway 4.2s ease-in-out infinite; }
@keyframes he-rain { from { transform: translateY(-40px) } to { transform: translateY(40px) } }
.he-rain { animation: he-rain .55s linear infinite; }
@keyframes he-led { 0%, 100% { opacity: 1 } 50% { opacity: .55 } }
.he-led { animation: he-led 2.2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .he-sway, .he-rain, .he-led, .he-flicker { animation: none } }
`}</style>
  );
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;

// ───────────────────────── head ─────────────────────────

function Hair({ style, color, back }: { style: number; color: string; back?: boolean }) {
  // the long style has a part behind the head; everything else draws in front
  if (back) return style === 2 ? <path d="M-20,-6 Q-22,-26 0,-26 Q22,-26 20,-6 L23,36 Q0,40 -23,36Z" fill={color} /> : null;
  switch (style) {
    case 0:
      return <path d="M-19.5,-1 Q-21,-24 0,-24 Q21,-24 19.5,-1 Q15,-15 0,-16 Q-15,-15 -19.5,-1Z" fill={color} />;
    case 1:
      return <path d="M-21,-3 Q-23,-26 0,-26 Q23,-26 21,-3 L21,13 Q16,11 14.5,2 Q12,-13 0,-14 Q-12,-13 -14.5,2 Q-16,11 -21,13Z" fill={color} />;
    case 2:
      return <path d="M-19,-4 Q-15,-19 0,-18 Q15,-19 19,-4 Q17,-24 0,-25 Q-17,-24 -19,-4Z" fill={color} />;
    case 3:
      return (
        <g fill={color}>
          <circle cx={0} cy={-25} r={8} />
          <path d="M-19.5,-1 Q-21,-23 0,-23 Q21,-23 19.5,-1 Q15,-14 0,-15 Q-15,-14 -19.5,-1Z" />
        </g>
      );
    case 4:
      return <path d="M-18.5,-5 Q-19,-21.5 0,-21.5 Q19,-21.5 18.5,-5 Q12,-15 0,-16 Q-12,-15 -18.5,-5Z" fill={color} opacity={0.85} />;
    default:
      return (
        <g fill={color}>
          {[
            [-16, -9],
            [-10, -18],
            [0, -21],
            [10, -18],
            [16, -9],
          ].map(([x, y]) => (
            <circle key={`${x},${y}`} cx={x} cy={y} r={7.5} />
          ))}
        </g>
      );
  }
}

function Head({ p, skin, trueForm, blinkKey }: { p: Drawable; skin: string; trueForm: boolean; blinkKey: number }) {
  const b = p.body;
  const l = p.look;
  const hair = HAIR_COLORS[wrap(l.hairColor, HAIR_COLOR_COUNT)];
  const black = b.eyes === "black" || trueForm;
  const grin = b.mouth === "grin" || trueForm;
  const lidStyle: CSSProperties = { animationDuration: `${3.1 + (blinkKey % 3) * 0.55}s`, animationDelay: `${-((blinkKey * 0.77) % 3)}s` };
  return (
    <g>
      <Hair style={l.hair} color={hair} back />
      {l.acc === "headphones" && <path d="M-21,2 Q-23,-29 0,-29 Q23,-29 21,2" fill="none" stroke="#1f2937" strokeWidth={3.2} />}
      <circle cx={0} cy={0} r={19} fill={skin} />
      {/* ears */}
      <ellipse cx={-19} cy={1} rx={3} ry={4.5} fill={skin} />
      <ellipse cx={19} cy={1} rx={3} ry={4.5} fill={skin} />
      {/* eyes */}
      {[-7, 7].map((x) => (
        <g key={x} transform={`translate(${x},-1)`}>
          {black ? (
            <>
              <ellipse rx={4.2} ry={3.6} fill="#050505" />
              {trueForm && <circle r={1.1} fill="#ef4444" />}
            </>
          ) : (
            <>
              <ellipse rx={3.4} ry={2.7} fill="#fbfbf8" />
              <circle r={1.7} fill="#2b1d16" />
              <circle cx={0.6} cy={-0.6} r={0.5} fill="#fff" />
            </>
          )}
          {b.blinks && <rect className="he-lid" x={-4.6} y={-4} width={9.2} height={8} rx={3} fill={skin} style={lidStyle} />}
        </g>
      ))}
      {/* brows */}
      <path d="M-11,-7 L-4,-7.5 M4,-7.5 L11,-7" stroke={hair} strokeWidth={1.4} strokeLinecap="round" />
      {/* nose */}
      <path d="M0,1 L-1.5,5 L1,5.5" fill="none" stroke="rgba(0,0,0,0.25)" strokeWidth={1} />
      {/* mouth */}
      {grin ? (
        <g>
          <path d="M-17.5,0 Q-9,16.5 0,16.5 Q9,16.5 17.5,0 Q9,9.5 0,9.5 Q-9,9.5 -17.5,0Z" fill="#3a0606" />
          <path d="M-15,2.6 Q0,12.4 15,2.6" fill="none" stroke="#f5f0e6" strokeWidth={2.2} strokeDasharray="1.8 1.3" />
        </g>
      ) : (
        <path d="M-4.2,9.5 Q0,12 4.2,9.5" fill="none" stroke="#6b3a2e" strokeWidth={1.6} strokeLinecap="round" />
      )}
      <Hair style={l.hair} color={hair} />
      {b.wet && (
        <g stroke={hair} strokeWidth={1.6} strokeLinecap="round" opacity={0.9}>
          <path d="M-15,-6 L-16,6 M-9,-12 L-10,-1 M9,-12 L10,-1 M15,-6 L16,6" />
        </g>
      )}
      {l.acc === "glasses" && (
        <g fill="rgba(255,255,255,0.1)" stroke="#111827" strokeWidth={1.4}>
          <circle cx={-7} cy={-1} r={5.4} />
          <circle cx={7} cy={-1} r={5.4} />
          <path d="M-1.6,-1.5 L1.6,-1.5" />
        </g>
      )}
      {l.acc === "cap" && (
        <g fill={CLOTHES[wrap(l.top + 3, CLOTH_COUNT)]}>
          <path d="M-20,-7 Q-20,-27 0,-27 Q20,-27 20,-7Z" />
          <ellipse cx={0} cy={-7.5} rx={24} ry={4.2} />
        </g>
      )}
      {l.acc === "mask" && (
        <g>
          <path d="M-18,3 L-10,5 M18,3 L10,5" stroke="#cbd5e1" strokeWidth={1} />
          <rect x={-11} y={2.5} width={22} height={13} rx={4.5} fill="#e8eef2" />
        </g>
      )}
      {l.acc === "headphones" && (
        <g fill="#111827">
          <rect x={-24} y={-6} width={6.5} height={13} rx={3} />
          <rect x={17.5} y={-6} width={6.5} height={13} rx={3} />
        </g>
      )}
    </g>
  );
}

// ───────────────────────── whole figure ─────────────────────────

function Hand({ x, y, skin, fingers }: { x: number; y: number; skin: string; fingers: number }) {
  const lines = Array.from({ length: fingers }, (_, k) => {
    const a = ((90 + (k - (fingers - 1) / 2) * 17) * Math.PI) / 180;
    return { x1: x + Math.cos(a) * 4, y1: y + Math.sin(a) * 4, x2: x + Math.cos(a) * 12.5, y2: y + Math.sin(a) * 12.5 };
  });
  return (
    <g strokeLinecap="round">
      {lines.map((f, i) => (
        <line key={`o${i}`} {...f} stroke="rgba(0,0,0,0.45)" strokeWidth={4} />
      ))}
      {lines.map((f, i) => (
        <line key={`f${i}`} {...f} stroke={skin} strokeWidth={2.6} />
      ))}
      <circle cx={x} cy={y} r={6.3} fill={skin} stroke="rgba(0,0,0,0.3)" strokeWidth={0.8} />
    </g>
  );
}

export function figureHeight(look: Pick<Look, "height">) {
  return 170 + look.height * 10;
}

/**
 * The passenger, feet at (0,0). `trueForm` = drawn as the monster it was
 * (reveal); `still` = no idle animations (thumbnails).
 */
export function Figure({ p, trueForm = false, still = false }: { p: Drawable; trueForm?: boolean; still?: boolean }) {
  const l = p.look;
  const b: Body = p.body;
  const skin = trueForm ? PALE : SKINS[wrap(l.skin, SKIN_COUNT)];
  const top = CLOTHES[wrap(l.top, CLOTH_COUNT)];
  const bottom = CLOTHES[wrap(l.bottom + 4, CLOTH_COUNT)];
  const H = figureHeight(l);
  const hipY = -0.46 * H;
  const shY = -0.79 * H;
  const neckY = -0.83 * H;
  const headY = neckY - 16;
  const shoe = "#1f1b18";
  const handY = hipY + 3;
  return (
    <g className={b.float && !still ? "he-float" : undefined} transform={b.float && still ? "translate(0,-18)" : undefined}>
      <g className={still ? undefined : "he-sway"}>
        {/* backward feet: the toes bulge out behind the calves */}
        {b.feet === "back" && (
          <g fill={shoe}>
            <ellipse cx={-9} cy={-13} rx={10} ry={7} />
            <ellipse cx={9} cy={-13} rx={10} ry={7} />
          </g>
        )}
        {/* legs */}
        <rect x={-14} y={hipY} width={12} height={-hipY - 3} rx={4} fill={bottom} />
        <rect x={2} y={hipY} width={12} height={-hipY - 3} rx={4} fill={bottom} />
        {b.feet === "front" ? (
          <g>
            <ellipse cx={-8.5} cy={2} rx={8.5} ry={6.2} fill={shoe} />
            <ellipse cx={8.5} cy={2} rx={8.5} ry={6.2} fill={shoe} />
            <path d="M-12,3.5 L-5,3.5 M5,3.5 L12,3.5" stroke="#e5e7eb" strokeWidth={1} opacity={0.6} />
          </g>
        ) : (
          <g fill="#3a302a">
            <ellipse cx={-8} cy={-2} rx={6.2} ry={3.4} />
            <ellipse cx={8} cy={-2} rx={6.2} ry={3.4} />
          </g>
        )}
        {/* torso */}
        <path d={`M-22,${shY} Q-25,${(shY + hipY) / 2} -19,${hipY + 2} L19,${hipY + 2} Q25,${(shY + hipY) / 2} 22,${shY} Q0,${shY - 5} -22,${shY}Z`} fill={top} />
        <path d={`M-4,${shY - 2} L0,${shY + 7} L4,${shY - 2}`} fill="rgba(0,0,0,0.18)" />
        {b.wet && <path d={`M-22,${shY} Q-25,${(shY + hipY) / 2} -19,${hipY + 2} L19,${hipY + 2} Q25,${(shY + hipY) / 2} 22,${shY}Z`} fill="rgba(10,30,70,0.32)" />}
        {/* arms */}
        <g strokeLinecap="round" stroke={top}>
          <line x1={-21} y1={shY + 4} x2={-28} y2={handY - 6} strokeWidth={10} />
          <line x1={21} y1={shY + 4} x2={28} y2={handY - 6} strokeWidth={10} />
        </g>
        {l.acc === "bag" && (
          <g>
            <path d={`M-18,${shY + 1} L17,${hipY - 2}`} stroke="#3f2a1d" strokeWidth={2.4} />
            <rect x={11} y={hipY - 9} width={16} height={13} rx={2.5} fill="#5b3a26" />
          </g>
        )}
        {l.acc === "scarf" && (
          <g fill={CLOTHES[wrap(l.top + 5, CLOTH_COUNT)]}>
            <rect x={-13} y={neckY - 1} width={26} height={9} rx={4} />
            <rect x={5} y={neckY + 5} width={7} height={22} rx={3} />
          </g>
        )}
        {p.badge && (
          <g>
            <path d={`M-7,${neckY + 3} L0,${shY + 21} L7,${neckY + 3}`} fill="none" stroke="#2563eb" strokeWidth={1.6} />
            <rect x={-8} y={shY + 19} width={16} height={19} rx={1.5} fill="#f8fafc" stroke="#94a3b8" strokeWidth={0.6} />
            <rect x={-8} y={shY + 19} width={16} height={5} rx={1.5} fill="#2563eb" />
            <text x={0} y={shY + 33} textAnchor="middle" fontSize={5.6} fontWeight={700} fill="#1e3a8a">
              방문
            </text>
          </g>
        )}
        {l.acc === "umbrella" && (
          <g>
            <line x1={-29} y1={handY} x2={-32} y2={-3} stroke="#374151" strokeWidth={2.4} />
            <path d={`M-29,${handY + 6} L-35,-6 L-30,-4 Z`} fill="#1e293b" />
            <path d={`M-29,${handY - 2} q-5,-4 -2,-9`} fill="none" stroke="#374151" strokeWidth={2.4} />
          </g>
        )}
        <Hand x={-29} y={handY} skin={skin} fingers={5} />
        <Hand x={29} y={handY} skin={skin} fingers={b.fingers} />
        {/* neck + head (bent) */}
        <rect x={-5} y={neckY - 3} width={10} height={9} fill={skin} />
        <g transform={`rotate(${b.tilt} 0 ${neckY})`}>
          <g transform={`translate(0 ${headY})`}>
            <Head p={p} skin={skin} trueForm={trueForm} blinkKey={p.id} />
          </g>
        </g>
        {b.wet && !still && (
          <g fill="#7dd3fc">
            {[
              [-15, headY + 14, 0],
              [16, headY + 12, 0.45],
              [-29, handY + 9, 0.8],
              [29, handY + 9, 0.25],
              [-4, hipY + 4, 1.05],
            ].map(([x, y, d]) => (
              <ellipse key={`${x},${y}`} className="he-drip" cx={x} cy={y} rx={1.3} ry={2.2} style={{ animationDelay: `${d}s` }} />
            ))}
          </g>
        )}
      </g>
    </g>
  );
}

/** A head-and-shoulders thumbnail (log, reveal cards). */
export function Portrait({ p, trueForm = false, size = 40, title }: { p: Drawable; trueForm?: boolean; size?: number; title?: string }) {
  const H = figureHeight(p.look);
  const headY = -0.83 * H - 16;
  // centre on the head; a bent neck swings the head sideways, so follow it
  const t = (p.body.tilt * Math.PI) / 180;
  const cx = Math.sin(-t) * -16;
  return (
    <svg viewBox={`${-34 + cx} ${headY - 34} 68 68`} width={size} height={size} role="img" aria-label={title} className="shrink-0 rounded-lg bg-slate-700/60">
      <Figure p={{ ...p, body: { ...p.body, float: false } }} trueForm={trueForm} still />
    </svg>
  );
}

// ───────────────────────── the elevator + hallway ─────────────────────────

/** opening (hallway seen through the elevator doors) */
const OX = 70;
const OY = 30;
const OW = 220;
const OH = 256;
const FEET_Y = 270;

export interface SceneProps {
  night: Pick<Night, "rain" | "dark">;
  p: Drawable | null;
  doorOpen: boolean;
  flash: boolean;
  mirror: boolean;
  /** passenger walks in (let in) */
  stepIn: boolean;
  /** shown on the LED panel */
  floorLabel: string;
  children?: ReactNode;
}

export function ElevatorScene({ night, p, doorOpen, flash, mirror, stepIn, floorLabel, children }: SceneProps) {
  const lit = !night.dark || flash;
  const doorT: CSSProperties = { transition: "transform 650ms cubic-bezier(.5,.1,.3,1)" };
  return (
    <svg viewBox="0 0 360 300" className="block h-auto w-full select-none" role="img" aria-label="엘리베이터 문 앞 복도">
      <defs>
        <clipPath id="he-open">
          <rect x={OX} y={OY} width={OW} height={OH} />
        </clipPath>
        <clipPath id="he-mirror">
          <circle cx={244} cy={80} r={36} />
        </clipPath>
        <linearGradient id="he-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={night.dark ? "#2b2f2a" : "#6f7563"} />
          <stop offset="1" stopColor={night.dark ? "#1d201c" : "#4f5446"} />
        </linearGradient>
        <linearGradient id="he-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={night.dark ? "#1b1c1f" : "#3c3f46"} />
          <stop offset="1" stopColor={night.dark ? "#111214" : "#24262b"} />
        </linearGradient>
        <linearGradient id="he-dark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.35" />
          <stop offset="0.42" stopColor="#000" stopOpacity="0.72" />
          <stop offset="0.62" stopColor="#000" stopOpacity="0.93" />
          <stop offset="1" stopColor="#000" stopOpacity="0.96" />
        </linearGradient>
        <radialGradient id="he-beam" cx="0.5" cy="0.55" r="0.55">
          <stop offset="0" stopColor="#fff7d6" stopOpacity="0.32" />
          <stop offset="0.7" stopColor="#fff7d6" stopOpacity="0.08" />
          <stop offset="1" stopColor="#fff7d6" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="he-steel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8b939e" />
          <stop offset="0.5" stopColor="#c5cbd3" />
          <stop offset="1" stopColor="#7f8792" />
        </linearGradient>
        <filter id="he-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.55 0" />
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>
      <SceneStyles />

      {/* elevator interior */}
      <rect x={0} y={0} width={360} height={300} fill="#24272d" />
      <rect x={8} y={8} width={344} height={284} rx={6} fill="#30343b" />
      <rect x={OX - 10} y={OY - 10} width={OW + 20} height={OH + 14} rx={3} fill="#1a1c20" />

      {/* hallway */}
      <g clipPath="url(#he-open)">
        <rect x={OX} y={OY} width={OW} height={OH} fill="url(#he-wall)" />
        <rect x={OX} y={OY + 150} width={OW} height={6} fill="rgba(0,0,0,0.25)" />
        {/* apartment door in the back */}
        <rect x={OX + 18} y={OY + 64} width={46} height={150} fill={night.dark ? "#2a211b" : "#5a4334"} />
        <circle cx={OX + 56} cy={OY + 144} r={2.4} fill="#c9a227" />
        <rect x={OX + 27} y={OY + 74} width={28} height={10} rx={1.5} fill="rgba(255,255,255,0.12)" />
        {/* window with rain */}
        <rect x={OX + 150} y={OY + 70} width={52} height={64} fill={night.rain ? "#0f1a2a" : "#111827"} stroke="#3a3f47" strokeWidth={3} />
        {night.rain && (
          <g stroke="#9ec5ff" strokeWidth={1} opacity={0.55}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <line key={i} className="he-rain" x1={OX + 156 + i * 8} y1={OY + 72 + ((i * 17) % 40)} x2={OX + 153 + i * 8} y2={OY + 84 + ((i * 17) % 40)} style={{ animationDelay: `${-i * 0.13}s` }} />
            ))}
          </g>
        )}
        {/* floor */}
        <polygon points={`${OX},${OY + 222} ${OX + OW},${OY + 222} ${OX + OW},${OY + OH} ${OX},${OY + OH}`} fill="url(#he-floor)" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <line key={i} x1={OX + 10 + i * 34} y1={OY + 222} x2={OX - 40 + i * 50} y2={OY + OH} stroke="rgba(255,255,255,0.05)" />
        ))}
        {night.rain && <ellipse cx={180} cy={FEET_Y + 6} rx={70} ry={6} fill="rgba(140,180,255,0.08)" />}
        {/* ceiling light */}
        <g className={night.dark ? "he-flicker" : undefined}>
          <rect x={150} y={OY + 2} width={60} height={6} rx={2} fill={night.dark ? "#4b5563" : "#f8fafc"} />
          {!night.dark && <rect x={130} y={OY + 6} width={100} height={30} fill="url(#he-beam)" />}
        </g>

        {/* the flashlight shadow on the back wall */}
        {p && flash && p.body.shadow && (
          <g transform={`translate(${180 + 24} ${FEET_Y - 52}) scale(1.08 1.02)`} filter="url(#he-shadow)">
            <Figure p={p} still />
          </g>
        )}
        {p && flash && p.body.shadow && <ellipse cx={180 + 6} cy={FEET_Y + 4} rx={26} ry={5} fill="rgba(0,0,0,0.45)" />}

        {/* the passenger */}
        {p && (
          <g
            style={{
              transform: stepIn ? "translate(180px, 300px) scale(1.55)" : `translate(180px, ${FEET_Y}px)`,
              opacity: stepIn ? 0 : 1,
              transition: "transform 650ms ease-in, opacity 650ms ease-in",
            }}
          >
            <Figure p={p} />
          </g>
        )}

        {/* blackout */}
        {!lit && <rect x={OX} y={OY} width={OW} height={OH} fill="url(#he-dark)" />}
        {flash && <ellipse cx={180} cy={FEET_Y - 70} rx={100} ry={130} fill="url(#he-beam)" />}

        {/* convex hall mirror */}
        <g>
          <circle cx={244} cy={80} r={38} fill="#0b0d10" stroke="#9ca3af" strokeWidth={3} />
          <g clipPath="url(#he-mirror)" opacity={mirror ? 1 : 0.35}>
            <rect x={204} y={40} width={80} height={80} fill={night.dark ? "#1b1e1b" : "#596052"} />
            <rect x={204} y={98} width={80} height={24} fill="#2b2d33" />
            {mirror && p && p.body.mirror !== "none" && (
              <g transform="translate(244 118) scale(-0.34 0.34)">
                <Figure p={p} trueForm={p.body.mirror === "face"} still />
              </g>
            )}
            {!mirror && <path d="M216,64 Q230,50 252,54" stroke="rgba(255,255,255,0.25)" strokeWidth={3} fill="none" />}
          </g>
          {!mirror && (
            <text x={244} y={84} textAnchor="middle" fontSize={11} fill="rgba(255,255,255,0.5)">
              🪞
            </text>
          )}
        </g>
      </g>

      {/* doors */}
      <g clipPath="url(#he-open)">
        <g style={{ ...doorT, transform: doorOpen ? `translateX(${-OW / 2 + 6}px)` : "translateX(0px)" }}>
          <rect x={OX} y={OY} width={OW / 2} height={OH} fill="url(#he-steel)" />
          <rect x={OX + OW / 2 - 2} y={OY} width={2} height={OH} fill="#4b5563" />
        </g>
        <g style={{ ...doorT, transform: doorOpen ? `translateX(${OW / 2 - 6}px)` : "translateX(0px)" }}>
          <rect x={OX + OW / 2} y={OY} width={OW / 2} height={OH} fill="url(#he-steel)" />
          <rect x={OX + OW / 2} y={OY} width={2} height={OH} fill="#4b5563" />
        </g>
      </g>

      {/* LED floor panel */}
      <rect x={150} y={10} width={60} height={16} rx={3} fill="#0b0b0c" stroke="#3f3f46" />
      <text x={180} y={22.5} textAnchor="middle" fontSize={12} fontWeight={700} fill="#f87171" className="he-led" fontFamily="monospace">
        {floorLabel}
      </text>
      {/* side panel */}
      <rect x={310} y={110} width={26} height={90} rx={4} fill="#1b1d22" stroke="#4b5563" />
      {["▲", "▼"].map((t, i) => (
        <g key={t}>
          <circle cx={323} cy={140 + i * 26} r={8} fill="#2b2f36" stroke="#6b7280" />
          <text x={323} y={144 + i * 26} textAnchor="middle" fontSize={9} fill="#9ca3af">
            {t}
          </text>
        </g>
      ))}
      {children}
    </svg>
  );
}
