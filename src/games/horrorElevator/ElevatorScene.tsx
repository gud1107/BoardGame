"use client";

import type { CSSProperties, ReactNode } from "react";
import { DOOR_KEY_LABEL, pressHandlers, type DoorControls, type LiftDir } from "./DoorPanel";
import { CLOTH_COUNT, HAIR_COLOR_COUNT, SKIN_COUNT, type Body, type Look, type Night, type Passenger, type Sign } from "./engine";

/**
 * SVG art for 공포의 엘리베이터 — every passenger is drawn from its `look` + `body`,
 * so the monster signs are just different parameters on the same figure
 * (black eyes, a grin, a bent neck, no face, ashen skin, six fingers,
 * backward feet, floating, fading legs, a giant, dripping, never blinking,
 * no shadow / a fox-tailed shadow under the flashlight, a wrong mirror
 * image). Nothing here knows who is a monster during the night — it only
 * draws what the engine says is visible. After the night, `trueForm` +
 * the passenger's `sign` draws the thing it really was (22 true forms).
 */

export const SKINS = ["#f6d7bf", "#eac09b", "#d9a77c", "#b97f55", "#8a5a3b"];
export const HAIR_COLORS = ["#1c1714", "#3b2618", "#6b4428", "#a9824f", "#5a5f66"];
export const CLOTHES = ["#3a4a6b", "#7a2e2e", "#2f5d50", "#c9a227", "#5b4b8a", "#d9d4c7", "#2b2b2b", "#9c5a3c", "#4d7ea8"];
const PALE = "#cdd6da";
const ASHEN = "#9eaa96";
const VEIN = "#3b2a4a";
const INK = "#050505";
const BLOOD = "#7a0a0a";

type Drawable = Pick<Passenger, "id" | "look" | "body" | "badge"> & { sign?: Sign | null };

/** the cosmetic scares that play in the hallway now and then (a sound goes with each) */
export type AmbientEvent = "whisper" | "knock" | "creak" | "buzz" | "steps" | "breath" | "drip";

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
@keyframes he-flicker { 0%, 100% { opacity: 1 } 41% { opacity: 1 } 42% { opacity: .2 } 44% { opacity: 1 } 71% { opacity: 1 } 72% { opacity: .35 } 72.6% { opacity: .9 } 73.2% { opacity: .3 } 74% { opacity: 1 } }
.he-flicker { animation: he-flicker 5.3s infinite; }
.he-flicker-slow { animation: he-flicker 9.7s infinite; }
@keyframes he-sway { 0%, 100% { transform: rotate(-0.6deg) } 50% { transform: rotate(0.6deg) } }
.he-sway { transform-box: fill-box; transform-origin: 50% 100%; animation: he-sway 4.2s ease-in-out infinite; }
@keyframes he-rain { from { transform: translateY(-30px) } to { transform: translateY(30px) } }
.he-rain { animation: he-rain .55s linear infinite; }
@keyframes he-led { 0%, 100% { opacity: 1 } 50% { opacity: .55 } }
.he-led { animation: he-led 2.2s ease-in-out infinite; }
@keyframes he-fog { 0%, 100% { transform: translateX(-6px); opacity: .55 } 50% { transform: translateX(6px); opacity: .8 } }
.he-fog { animation: he-fog 11s ease-in-out infinite; }
@keyframes he-lightning { 0%, 90%, 100% { opacity: 0 } 91% { opacity: .22 } 91.6% { opacity: .03 } 92.4% { opacity: .16 } 94% { opacity: 0 } }
.he-lightning { animation: he-lightning 13s infinite; }
@keyframes he-cabin { 0%, 100% { opacity: 0 } 61% { opacity: 0 } 61.5% { opacity: .3 } 62.2% { opacity: 0 } 62.8% { opacity: .18 } 63.4% { opacity: 0 } }
.he-cabin { animation: he-cabin 8.3s infinite; }
@keyframes he-walk { 0% { transform: translate(146px, 196px); opacity: 0 } 18%, 80% { opacity: .95 } 100% { transform: translate(214px, 196px); opacity: 0 } }
.he-walker { animation: he-walk 2.3s linear forwards; }
@keyframes he-fade-io { 0% { opacity: 0 } 25%, 70% { opacity: 1 } 100% { opacity: 0 } }
.he-io { animation: he-fade-io 2.3s ease-in-out forwards; }
@keyframes he-hand { 0% { opacity: 0; transform: scale(.9) } 8% { opacity: .95; transform: scale(1) } 70% { opacity: .85 } 100% { opacity: 0 } }
.he-hand { transform-box: fill-box; transform-origin: 50% 50%; animation: he-hand 2.4s ease-out forwards; }
@keyframes he-out { 0%, 100% { opacity: 0 } 6% { opacity: .92 } 12% { opacity: .2 } 18%, 70% { opacity: .96 } 76% { opacity: .3 } 82% { opacity: .9 } }
.he-out { animation: he-out 0.9s steps(1, end) forwards; }
@keyframes he-fall { 0% { transform: translateY(0); opacity: 0 } 10% { opacity: 1 } 70% { transform: translateY(180px); opacity: 1 } 100% { transform: translateY(196px); opacity: 0 } }
.he-fall { animation: he-fall 1.6s cubic-bezier(.5,0,1,1) forwards; }
@keyframes he-pool { 0%, 60% { opacity: 0; transform: scale(.2) } 75% { opacity: .9; transform: scale(1) } 100% { opacity: 0; transform: scale(1.1) } }
.he-pool { transform-box: fill-box; transform-origin: 50% 50%; animation: he-pool 2.4s ease-out forwards; }
@media (prefers-reduced-motion: reduce) { .he-sway, .he-rain, .he-led, .he-flicker, .he-flicker-slow, .he-fog, .he-lightning, .he-cabin { animation: none } .he-lightning, .he-cabin { opacity: 0 } }
:root[data-reduce-motion] .he-sway, :root[data-reduce-motion] .he-rain, :root[data-reduce-motion] .he-led, :root[data-reduce-motion] .he-flicker, :root[data-reduce-motion] .he-flicker-slow, :root[data-reduce-motion] .he-fog { animation: none }
:root[data-reduce-motion] .he-lightning, :root[data-reduce-motion] .he-cabin { animation: none; opacity: 0 }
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

/** long, lank ghost hair: a mass behind the head and (optionally) a curtain over the face */
function LongHair({ color, curtain }: { color: string; curtain?: "full" | "sides" }) {
  return (
    <g fill={color}>
      {curtain === undefined && <path d="M-21,-4 Q-24,-27 0,-27 Q24,-27 21,-4 L25,44 Q12,40 0,44 Q-12,40 -25,44Z" />}
      {curtain === "sides" && <path d="M-21,-2 Q-23,-27 0,-27 Q23,-27 21,-2 L24,40 L15,38 Q14,6 12,-8 Q0,-15 -12,-8 Q-14,6 -15,38 L-24,40Z" />}
      {curtain === "full" && (
        <g>
          <path d="M-22,-2 Q-24,-28 0,-28 Q24,-28 22,-2 L25,42 Q18,38 13,43 Q8,37 4,43 L2,10 Q0,6 -2,10 L-4,43 Q-9,37 -13,43 Q-18,38 -25,42Z" />
          <path d="M-14,14 L-15,40 M-7,12 L-8,42 M8,12 L9,41 M15,14 L16,39" stroke="rgba(0,0,0,0.35)" strokeWidth={0.8} fill="none" />
        </g>
      )}
    </g>
  );
}

function Ears({ skin }: { skin: string }) {
  return (
    <>
      <ellipse cx={-19} cy={1} rx={3} ry={4.5} fill={skin} />
      <ellipse cx={19} cy={1} rx={3} ry={4.5} fill={skin} />
    </>
  );
}

/** cheek/temple veins for the ashen skin */
function Veins({ opacity = 0.7 }: { opacity?: number }) {
  return (
    <g stroke={VEIN} strokeWidth={0.75} fill="none" strokeLinecap="round" opacity={opacity}>
      <path d="M-17,-6 L-13,-2 L-14,3 M-13,-2 L-10,-3" />
      <path d="M17,4 L13,7 L14,12 M13,7 L10,6" />
      <path d="M-4,-17 L-2,-13 L-4,-10" />
    </g>
  );
}

function Head({ p, skin, trueForm, blinkKey }: { p: Drawable; skin: string; trueForm: boolean; blinkKey: number }) {
  const b = p.body;
  const l = p.look;
  const hair = HAIR_COLORS[wrap(l.hairColor, HAIR_COLOR_COUNT)];
  const blank = b.face === "blank";
  const black = b.eyes === "black" || trueForm;
  const grin = b.mouth === "grin" || trueForm;
  const ashen = b.skin === "ashen";
  const lidStyle: CSSProperties = { animationDuration: `${3.1 + (blinkKey % 3) * 0.55}s`, animationDelay: `${-((blinkKey * 0.77) % 3)}s` };
  return (
    <g>
      <Hair style={l.hair} color={hair} back />
      {l.acc === "headphones" && <path d="M-21,2 Q-23,-29 0,-29 Q23,-29 21,2" fill="none" stroke="#1f2937" strokeWidth={3.2} />}
      <Ears skin={skin} />
      {blank ? (
        // an egg: smooth, slightly too long, with a sheen where a face should be
        <g>
          <ellipse cx={0} cy={1} rx={18.5} ry={21} fill={skin} />
          <ellipse cx={-5} cy={-6} rx={7} ry={9} fill="#fff" opacity={0.22} />
          <ellipse cx={0} cy={9} rx={9} ry={4} fill="#000" opacity={0.05} />
        </g>
      ) : (
        <circle cx={0} cy={0} r={19} fill={skin} />
      )}
      {!blank && (
        <>
          {/* eyes */}
          {[-7, 7].map((x) => (
            <g key={x} transform={`translate(${x},-1)`}>
              {black ? (
                <>
                  <ellipse rx={4.2} ry={3.6} fill={INK} />
                  {trueForm && <circle r={1.1} fill="#ef4444" />}
                </>
              ) : (
                <>
                  <ellipse rx={3.4} ry={2.7} fill={ashen ? "#e6e2cf" : "#fbfbf8"} />
                  <circle r={1.7} fill="#2b1d16" />
                  <circle cx={0.6} cy={-0.6} r={0.5} fill="#fff" />
                </>
              )}
              {b.blinks && <rect className="he-lid" x={-4.6} y={-4} width={9.2} height={8} rx={3} fill={skin} style={lidStyle} />}
              {ashen && <path d="M-4,3.4 Q0,5.4 4,3.4" stroke={VEIN} strokeWidth={1} fill="none" opacity={0.55} />}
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
            <path d="M-4.2,9.5 Q0,12 4.2,9.5" fill="none" stroke={ashen ? "#4a3b44" : "#6b3a2e"} strokeWidth={1.6} strokeLinecap="round" />
          )}
          {ashen && <Veins />}
        </>
      )}
      <Hair style={l.hair} color={hair} />
      {b.wet && (
        <g stroke={hair} strokeWidth={1.6} strokeLinecap="round" opacity={0.9}>
          <path d="M-15,-6 L-16,6 M-9,-12 L-10,-1 M9,-12 L10,-1 M15,-6 L16,6" />
        </g>
      )}
      {l.acc === "glasses" && !blank && (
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
      {l.acc === "mask" && !blank && (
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

// ───────────────────────── true forms (after the night) ─────────────────────────

interface TrueForm {
  /** skin colour; omitted = the passenger's own */
  skin?: string;
  /** a long robe over the body (소복, 저승사자 도포) */
  robe?: string;
  /** the whole figure is a black shape */
  void?: boolean;
  /** see-through */
  ghost?: boolean;
}

const TRUE_FORMS: Record<Sign, TrueForm> = {
  eyes: { skin: PALE },
  smile: { skin: "#e6d6c6" },
  neck: { skin: "#c4ccd0" },
  faceless: { skin: "#f3efe6" },
  badFloor: { skin: "#b4bcc0" },
  echo: { skin: "#d6cfbf" },
  reaper: { skin: "#eef1f3", robe: "#111114" },
  redMask: { skin: "#ecdcd0" },
  fingers: { skin: "#d2c8b8" },
  feet: { skin: PALE },
  float: { skin: "#e4eaee", robe: "#eef2f4" },
  noFeet: { skin: "#dfe9f2", ghost: true },
  tall: { skin: "#e8ebee", robe: "#f1f1ee" },
  ashen: { skin: "#869680" },
  wet: { skin: "#93aab6" },
  noShadow: { skin: INK, void: true },
  notOnList: {},
  noBlink: { skin: "#f3ece4" },
  mirror: { skin: "#ccd6dc" },
  tails: {},
  wrongFloor: {},
  twin: {},
  fifth: { skin: "#9aa4ab", robe: "#0e0d10" },
};

/** The face each monster really had. Head space: a 19-radius head at (0,0). */
function MonsterHead({ sign, p, skin }: { sign: Sign; p: Drawable; skin: string }) {
  const l = p.look;
  const hair = HAIR_COLORS[wrap(l.hairColor, HAIR_COLOR_COUNT)];
  const face = <circle r={19} fill={skin} />;
  switch (sign) {
    case "eyes": // 검은 눈의 아이 — eyes all pupil, tears of ink
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={-1} rx={5.2} ry={6.2} fill={INK} />
              <path d={`M${x - 1},4.5 Q${x - 2.5},11 ${x - 0.5},18`} stroke={INK} strokeWidth={1.8} fill="none" opacity={0.85} />
            </g>
          ))}
          <ellipse cx={0} cy={11} rx={2.6} ry={2.2} fill={INK} />
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "smile": // 웃는 사내 — a grin that ends under the ears
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <g key={x}>
              <circle cx={x} cy={-4} r={4.2} fill="#fbfbf8" />
              <circle cx={x} cy={-4} r={1} fill={INK} />
            </g>
          ))}
          <path d="M-20,-1 Q-11,19 0,19 Q11,19 20,-1 Q11,8 0,8 Q-11,8 -20,-1Z" fill="#2a0303" />
          <path d="M-18,1 L-15,5 L-12,2.5 L-9,6.5 L-6,3.5 L-3,7.5 L0,4 L3,7.5 L6,3.5 L9,6.5 L12,2.5 L15,5 L18,1" fill="none" stroke="#f1ead8" strokeWidth={1.6} strokeLinejoin="round" />
          <path d="M-14,13 L-11,9.5 L-8,13.5 L-5,10.5 L-2,14 L1,10.5 L4,14 L7,10.5 L10,13.5 L13,10" fill="none" stroke="#e4dcc6" strokeWidth={1.3} strokeLinejoin="round" />
          <path d="M-19,-6 Q-21,-1 -20,3 M19,-6 Q21,-1 20,3" stroke="rgba(0,0,0,0.3)" strokeWidth={0.9} fill="none" />
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "neck": // 옥상의 원혼 — white eyes, cracked brow, a line of blood
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <ellipse key={x} cx={x} cy={-1} rx={4} ry={3.2} fill="#f7f7f2" stroke="#9aa3a8" strokeWidth={0.6} />
          ))}
          <path d="M-5,-18 L-3,-12 L-6,-8 L-4,-4 M-3,-12 L1,-10" stroke="#5c3b3b" strokeWidth={0.8} fill="none" />
          <path d="M6,-17 Q7,-8 6,0 Q5.5,6 7,12" stroke={BLOOD} strokeWidth={1.6} fill="none" strokeLinecap="round" />
          <ellipse cx={0} cy={10} rx={4} ry={2.6} fill="#1a0606" />
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "faceless": // 달걀귀신
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <ellipse cx={0} cy={1} rx={18.5} ry={21.5} fill={skin} />
          <ellipse cx={-5} cy={-7} rx={6.5} ry={9} fill="#fff" opacity={0.55} />
          <path d="M3,-20 L5,-13 L2,-8 L4,-3" stroke="#a8a196" strokeWidth={0.7} fill="none" />
          <ellipse cx={0} cy={12} rx={10} ry={4} fill="#000" opacity={0.06} />
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "badFloor": // 13층 손님 — hollow sockets, red pinpricks, 13 on the brow
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={-1} rx={4.8} ry={5.2} fill={INK} />
              <circle cx={x} cy={-0.5} r={1.4} fill="#ff2a2a" />
              <circle cx={x} cy={-0.5} r={3} fill="#ff2a2a" opacity={0.18} />
            </g>
          ))}
          <text x={0} y={-10} textAnchor="middle" fontSize={7.5} fontWeight={900} fill={BLOOD} fontFamily="monospace">
            13
          </text>
          <path d="M-7,10 L7,10" stroke="#3a0606" strokeWidth={1.6} />
          <path d="M-5,8 L-5,12 M-1.7,8 L-1.7,12 M1.7,8 L1.7,12 M5,8 L5,12" stroke="#3a0606" strokeWidth={0.8} />
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "echo": // 장산범 — white mane, a mouth that opens too far
      return (
        <g>
          <path d="M-24,-2 Q-28,-30 0,-30 Q28,-30 24,-2 L29,46 L18,40 L10,47 L0,41 L-10,47 L-18,40 L-29,46Z" fill="#e9e6de" />
          <Ears skin={skin} />
          {face}
          {[-7.5, 7.5].map((x) => (
            <ellipse key={x} cx={x} cy={-5} rx={2.8} ry={2.2} fill={INK} />
          ))}
          <ellipse cx={0} cy={8} rx={7.5} ry={10.5} fill="#1c0202" />
          <path d="M-6,1 L-4.5,5 L-3,1 L-1.5,5 L0,1 L1.5,5 L3,1 L4.5,5 L6,1" fill="#f1ead8" />
          <path d="M-22,-8 Q-12,-24 0,-24 Q12,-24 22,-8 Q13,-17 0,-17 Q-13,-17 -22,-8Z" fill="#f3f1ea" />
        </g>
      );
    case "reaper": // 저승사자 — black gat, chalk face, dark lips
      return (
        <g>
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={-1} rx={5} ry={3.6} fill="#2b2f36" opacity={0.45} />
              <ellipse cx={x} cy={-0.5} rx={2.8} ry={1.4} fill={INK} />
            </g>
          ))}
          <path d="M-5,10 Q0,12 5,10" stroke="#2a1a24" strokeWidth={2.2} fill="none" strokeLinecap="round" />
          <path d="M-20,-6 Q-20,-22 0,-22 Q20,-22 20,-6" fill="#0b0b0d" />
          <rect x={-12} y={-33} width={24} height={20} rx={3} fill="#0b0b0d" />
          <ellipse cx={0} cy={-13} rx={35} ry={5.5} fill="#0b0b0d" opacity={0.92} />
          <ellipse cx={0} cy={-13} rx={35} ry={5.5} fill="none" stroke="#2c2c30" strokeWidth={0.7} />
          <path d="M-15,-11 Q-17,10 -4,22 M15,-11 Q17,10 4,22" stroke="#1d1d22" strokeWidth={1} fill="none" strokeDasharray="2 1.2" />
        </g>
      );
    case "redMask": // 빨간 마스크 — the mask is down; the mouth goes ear to ear, stitched
      return (
        <g>
          <LongHair color="#0f0c0b" />
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={-3} rx={3.6} ry={2.8} fill="#fbfbf8" />
              <circle cx={x} cy={-3} r={1.2} fill="#5a0a0a" />
            </g>
          ))}
          <path d="M-19,4 Q-10,11 0,10.5 Q10,11 19,4" stroke="#8b0d0d" strokeWidth={2.6} fill="none" strokeLinecap="round" />
          <path d="M-15,4 L-14,10 M-10,6 L-9.5,12 M-5,7 L-5,13 M0,7.5 L0,13.5 M5,7 L5,13 M10,6 L9.5,12 M15,4 L14,10" stroke="#2a0303" strokeWidth={0.8} />
          <path d="M-12,15 L12,15 L10,22 Q0,25 -10,22Z" fill="#e8eef2" opacity={0.95} />
          <path d="M-22,-5 Q-15,-20 0,-20 Q15,-20 22,-5 Q14,-14 0,-14 Q-14,-14 -22,-5Z" fill="#0f0c0b" />
        </g>
      );
    case "fingers": // 흉내쟁이 — a third eye where it guessed one might go
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <Ears skin={skin} />
          {face}
          {[
            [-7, 0],
            [7, -2],
            [0, -10],
          ].map(([x, y]) => (
            <g key={`${x},${y}`}>
              <ellipse cx={x} cy={y} rx={3.4} ry={2.8} fill="#fbfbf8" />
              <circle cx={x} cy={y} r={1.6} fill="#3a2a14" />
            </g>
          ))}
          <path d="M-6,11 Q-1,8 3,12 Q6,14 8,10" stroke="#5b2a20" strokeWidth={1.5} fill="none" />
          <path d="M-18,6 Q-14,8 -16,13" stroke="rgba(0,0,0,0.25)" strokeWidth={0.8} fill="none" />
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "feet": // 역족귀 — the face is on the back; you are looking at hair, and it is looking at you
      return (
        <g>
          <Ears skin={skin} />
          {face}
          <path d="M-21,4 Q-23,-26 0,-26 Q23,-26 21,4 L20,17 Q10,21 0,20 Q-10,21 -20,17Z" fill={hair} />
          <path d="M-8,7 Q0,3 8,7 L7,13 Q0,15 -7,13Z" fill={INK} />
          <circle cx={-3.5} cy={9.5} r={1.4} fill="#f5f5f0" />
          <circle cx={3.5} cy={9.5} r={1.4} fill="#f5f5f0" />
          <path d="M-14,-10 L-15,12 M-6,-16 L-7,4 M6,-16 L7,4 M14,-10 L15,12" stroke="rgba(0,0,0,0.3)" strokeWidth={0.8} />
        </g>
      );
    case "float": // 처녀귀신 — the curtain of hair, one eye through it
      return (
        <g>
          <LongHair color="#0b0908" />
          {face}
          <ellipse cx={3} cy={-2} rx={3.2} ry={2.4} fill="#f8f8f2" />
          <circle cx={3} cy={-2} r={1.3} fill="#8b0d0d" />
          <path d="M1.5,9 Q3,11 4.5,9" stroke="#3a0606" strokeWidth={1.1} fill="none" />
          <path d="M-22,-2 Q-24,-28 0,-28 Q24,-28 22,-2 L25,42 Q18,38 13,43 Q9,37 7,10 Q6,0 7,-9 Q2,-14 -1,-8 Q-2,4 -2,43 Q-9,37 -13,43 Q-18,38 -25,42Z" fill="#0b0908" />
        </g>
      );
    case "noFeet": // 유령 — two holes and a long O
      return (
        <g>
          <path d="M-19,0 Q-19,-21 0,-21 Q19,-21 19,0 L19,22 Q14,18 9.5,23 Q5,18 0,23 Q-5,18 -9.5,23 Q-14,18 -19,22Z" fill={skin} />
          <ellipse cx={-7} cy={-3} rx={4.2} ry={6} fill="#0b1220" />
          <ellipse cx={7} cy={-3} rx={4.2} ry={6} fill="#0b1220" />
          <ellipse cx={0} cy={11} rx={3.6} ry={6.5} fill="#0b1220" />
        </g>
      );
    case "tall": // 팔척귀신 — wide white hat, long hair, a thin smile in the shade
      return (
        <g>
          <LongHair color="#141110" />
          <Ears skin={skin} />
          {face}
          <path d="M-19,-6 Q0,2 19,-6 L19,-19 L-19,-19Z" fill="#000" opacity={0.25} />
          {[-7, 7].map((x) => (
            <circle key={x} cx={x} cy={-2} r={1.4} fill="#f1f1ea" />
          ))}
          <path d="M-9,9 Q0,14 9,9" stroke="#3a1414" strokeWidth={1.2} fill="none" />
          <ellipse cx={0} cy={-15} rx={33} ry={6} fill="#f4f3ee" />
          <path d="M-13,-15 Q-13,-31 0,-31 Q13,-31 13,-15Z" fill="#f4f3ee" />
          <path d="M-13,-17 L13,-17" stroke="#c9c6bb" strokeWidth={2} />
        </g>
      );
    case "ashen": // 좀비 — one milky eye, a torn jaw, veins
      return (
        <g>
          <Hair style={l.hair} color="#3a3a32" back />
          <Ears skin={skin} />
          {face}
          <circle cx={-7} cy={-2} r={4} fill="#e7e5d6" />
          <circle cx={-7} cy={-2} r={1.6} fill="#c8c6b6" />
          <ellipse cx={7} cy={-1.5} rx={4} ry={3.4} fill={INK} />
          <circle cx={7} cy={-1.5} r={0.9} fill="#c8102e" />
          <path d="M-9,8 Q-2,6 9,9 L8,15 Q0,17 -8,14Z" fill="#250808" />
          <path d="M-6,8 L-5.5,11 M-2,7.5 L-2,10.5 M2,7.8 L2.3,11 M6,8.6 L5.6,11.5" stroke="#d8d0b8" strokeWidth={1.1} />
          <path d="M10,-14 Q14,-10 12,-6 Q9,-9 10,-14Z" fill="#5a1010" />
          <Veins opacity={0.9} />
          <Hair style={l.hair} color="#3a3a32" />
        </g>
      );
    case "wet": // 물귀신 — strands over the face, water from the mouth, weed in the hair
      return (
        <g>
          <LongHair color="#0d1216" />
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <ellipse key={x} cx={x} cy={-1} rx={3.8} ry={3} fill="#0a141a" />
          ))}
          <ellipse cx={0} cy={10} rx={4} ry={4.5} fill="#08141a" />
          <path d="M0,14 Q-1,20 0,26" stroke="#7dd3fc" strokeWidth={1.4} fill="none" opacity={0.8} />
          <path d="M-12,-14 L-14,14 M-5,-17 L-6,10 M4,-17 L5,6 M12,-14 L14,16" stroke="#0d1216" strokeWidth={2.2} strokeLinecap="round" />
          <path d="M-18,-12 Q-22,0 -19,10 Q-15,4 -17,-3" fill="#29523a" />
          <path d="M-22,-4 Q-15,-20 0,-20 Q15,-20 22,-4 Q14,-13 0,-13 Q-14,-13 -22,-4Z" fill="#0d1216" />
        </g>
      );
    case "noShadow": // 그림자 없는 자 — nothing but a shape and two points of light
      return (
        <g>
          <path d="M-20,2 Q-22,-25 0,-25 Q22,-25 20,2 Q19,18 0,21 Q-19,18 -20,2Z" fill={INK} />
          <circle cx={-6.5} cy={-2} r={1.6} fill="#f8fafc" />
          <circle cx={6.5} cy={-2} r={1.6} fill="#f8fafc" />
          <circle cx={-6.5} cy={-2} r={4} fill="#f8fafc" opacity={0.12} />
          <circle cx={6.5} cy={-2} r={4} fill="#f8fafc" opacity={0.12} />
        </g>
      );
    case "notOnList": // 낯선 이웃 — almost a face: eyes too big, too far apart, smile too wide and too closed
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <Ears skin={skin} />
          {face}
          {[-10, 10].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={-2} rx={4.8} ry={4.2} fill="#fbfbf8" />
              <circle cx={x} cy={-2} r={2.6} fill="#2b1d16" />
              <circle cx={x} cy={-2} r={1.1} fill={INK} />
            </g>
          ))}
          <path d="M-14,8 Q0,15 14,8" stroke="#5b2a20" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          <path d="M-14,8 L-15.5,6.5 M14,8 L15.5,6.5" stroke="#5b2a20" strokeWidth={1.2} strokeLinecap="round" />
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "noBlink": // 마네킹 인형 — painted eyes, rosy circles, a hinged jaw, a crack
      return (
        <g>
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <g key={x}>
              <circle cx={x} cy={-2} r={4.2} fill="#fbfbf8" stroke="#3b3b3b" strokeWidth={0.6} />
              <circle cx={x} cy={-2} r={2.4} fill="#3b6ea8" />
              <circle cx={x} cy={-2} r={1} fill={INK} />
              <path d={`M${x - 4},-6 L${x - 5},-8 M${x},-6.6 L${x},-9 M${x + 4},-6 L${x + 5},-8`} stroke="#222" strokeWidth={0.7} />
            </g>
          ))}
          <circle cx={-12} cy={6} r={3} fill="#f3a3a3" opacity={0.6} />
          <circle cx={12} cy={6} r={3} fill="#f3a3a3" opacity={0.6} />
          <path d="M-5,9 L-5,18 M5,9 L5,18" stroke="#6b6159" strokeWidth={0.8} />
          <path d="M-3,10 Q0,11.5 3,10" stroke="#c0392b" strokeWidth={1.6} fill="none" />
          <path d="M8,-18 L5,-11 L9,-6 L6,1" stroke="#7d746b" strokeWidth={0.7} fill="none" />
          <path d="M-18,-8 Q-18,-20 0,-21 Q18,-20 18,-8 Q12,-15 0,-15 Q-12,-15 -18,-8Z" fill="#6b4428" opacity={0.9} />
        </g>
      );
    case "mirror": // 거울 귀신 — a face behind cracked glass
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <Ears skin={skin} />
          {face}
          <path d="M0,-19 L0,19 A19,19 0 0 1 0,-19Z" fill="#1f2a33" opacity={0.35} />
          {[-7, 7].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={-1} rx={4} ry={3.4} fill="#e2e8f0" />
              <ellipse cx={x} cy={-1} rx={2} ry={3} fill="#94a3b8" />
            </g>
          ))}
          <path d="M-8,10 Q0,7 8,10" stroke="#1f2937" strokeWidth={1.4} fill="none" />
          <g stroke="#f8fafc" strokeWidth={0.7} opacity={0.85} fill="none">
            <path d="M4,-4 L14,-14 M4,-4 L17,1 M4,-4 L9,13 M4,-4 L-6,16 M4,-4 L-15,-3 M4,-4 L-4,-18" />
            <path d="M10,-9 L13,-4 M-3,-11 L-9,-6 M7,5 L1,7" />
          </g>
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "tails": // 구미호 — fox ears, slit gold eyes, red liner, a fang
      return (
        <g>
          <path d="M-18,-10 L-14,-34 L-4,-17Z M18,-10 L14,-34 L4,-17Z" fill="#c2410c" />
          <path d="M-15,-14 L-13.5,-28 L-8,-17Z M15,-14 L13.5,-28 L8,-17Z" fill="#fde2d0" />
          <Hair style={2} color="#1a0f0a" back />
          <Ears skin={skin} />
          {face}
          {[-7, 7].map((x) => (
            <g key={x}>
              <path d={`M${x - 5},0 Q${x},-6 ${x + 5},-1.5 Q${x},3 ${x - 5},0Z`} fill="#f5b400" />
              <ellipse cx={x} cy={-1} rx={0.9} ry={2.6} fill={INK} />
              <path d={`M${x + (x < 0 ? -5 : 5)},${x < 0 ? 0 : -1.5} L${x + (x < 0 ? -9 : 9)},-4`} stroke="#b91c1c" strokeWidth={1.4} strokeLinecap="round" />
            </g>
          ))}
          <path d="M-6,9 Q0,12.5 6,9" stroke="#7f1d1d" strokeWidth={1.4} fill="none" />
          <path d="M3.6,10 L4.6,14 L5.6,9.8Z" fill="#fafaf9" />
          <path d="M-19,-4 Q-15,-19 0,-18 Q15,-19 19,-4 Q17,-24 0,-25 Q-17,-24 -19,-4Z" fill="#1a0f0a" />
        </g>
      );
    case "wrongFloor": // 사칭꾼 — the borrowed face is peeling off
      return (
        <g>
          <Hair style={l.hair} color={hair} back />
          <Ears skin={skin} />
          <circle r={19} fill="#0b0607" />
          <circle cx={7} cy={-1} r={1.8} fill="#ff3b3b" />
          <circle cx={7} cy={-1} r={4} fill="#ff3b3b" opacity={0.15} />
          <path d="M-19,-2 A19,19 0 0 1 3,-18.8 L1,-8 L5,0 L-1,7 L3,13 L-3,18.8 A19,19 0 0 1 -19,-2Z" fill={skin} />
          <path d="M1,-8 L5,0 L-1,7 L3,13 L-3,18.8 L-6,17 L-2,12 L-5,7 L1,0 L-2,-8Z" fill={skin} opacity={0.75} />
          <ellipse cx={-7} cy={-1} rx={3.4} ry={2.7} fill="#fbfbf8" />
          <circle cx={-7} cy={-1} r={1.6} fill="#2b1d16" />
          <path d="M-8,10 Q-4,12 -1,10" stroke="#6b3a2e" strokeWidth={1.4} fill="none" />
          <Hair style={l.hair} color={hair} />
        </g>
      );
    case "fifth": // 🕳 5층의 여자 — the face upside down under a black veil of hair, red eyes
      return (
        <g transform="rotate(180)">
          <path d="M-21,-4 Q-23,-24 0,-26 Q23,-24 21,-4 L24,34 L-24,34Z" fill="#08070a" />
          {face}
          {[-7, 7].map((x) => (
            <g key={x}>
              <ellipse cx={x} cy={-2} rx={4.4} ry={3.4} fill="#140202" />
              <circle cx={x} cy={-2} r={1.9} fill="#ff2a1a" />
              <path d={`M${x},2 Q${x - 1},10 ${x + 0.5},17`} stroke="#6b0505" strokeWidth={1.4} fill="none" />
            </g>
          ))}
          <ellipse cx={0} cy={11} rx={3.6} ry={4.6} fill="#050304" />
          <path d="M-19,-10 Q-6,-17 0,-6 Q6,-17 19,-10 L19,-19 Q0,-28 -19,-19Z" fill="#08070a" />
        </g>
      );
    case "twin": // 도플갱어 — your face, a beat out of sync
      return (
        <g>
          <g transform="translate(2.2,0)" opacity={0.45}>
            <circle r={19} fill="#22d3ee" />
          </g>
          <g transform="translate(-2.2,0)" opacity={0.45}>
            <circle r={19} fill="#ef4444" />
          </g>
          <Head p={{ ...p, body: { ...p.body, eyes: "black", mouth: "grin", face: "normal" } }} skin={skin} trueForm={false} blinkKey={p.id} />
          <path d="M-19,4 L19,4" stroke="#000" strokeWidth={1.5} opacity={0.5} />
        </g>
      );
  }
}

// ───────────────────────── whole figure ─────────────────────────

function Hand({ x, y, skin, fingers, veins }: { x: number; y: number; skin: string; fingers: number; veins?: boolean }) {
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
      {veins && <path d={`M${x - 3},${y - 4} L${x},${y} L${x - 1},${y + 4} M${x},${y} L${x + 3},${y + 1}`} stroke={VEIN} strokeWidth={0.7} fill="none" />}
    </g>
  );
}

/** feet-to-crown height (head excluded) — a 📏 giant fills the doorway */
export function figureHeight(look: Pick<Look, "height">, body?: Pick<Body, "giant">) {
  return body?.giant ? 244 : 170 + look.height * 10;
}

/**
 * The passenger, feet at (0,0). `trueForm` = drawn as the monster it was
 * (reveal); `still` = no idle animations (thumbnails).
 */
export function Figure({ p, trueForm = false, still = false }: { p: Drawable; trueForm?: boolean; still?: boolean }) {
  const l = p.look;
  const b: Body = p.body;
  const form: TrueForm | null = trueForm && p.sign ? TRUE_FORMS[p.sign] : null;
  const ownSkin = b.skin === "ashen" ? ASHEN : SKINS[wrap(l.skin, SKIN_COUNT)];
  const skin = trueForm ? (form ? (form.skin ?? ownSkin) : PALE) : ownSkin;
  const voidForm = !!form?.void;
  const top = voidForm ? INK : CLOTHES[wrap(l.top, CLOTH_COUNT)];
  const bottomIdx = wrap(l.bottom + 4, CLOTH_COUNT);
  const bottom = voidForm ? INK : CLOTHES[bottomIdx];
  const H = figureHeight(l, b);
  const hipY = -0.46 * H;
  const shY = -0.79 * H;
  const neckY = -0.83 * H;
  const headY = neckY - 16;
  const shoe = voidForm ? INK : "#1f1b18";
  const handY = hipY + 3;
  const fade = b.legs === "fade" || !!form?.ghost;
  const fadeId = `he-lf-${voidForm ? "v" : bottomIdx}`;
  const robe = form?.robe;
  const veins = b.skin === "ashen" || p.sign === "ashen";
  return (
    <g className={b.float && !still ? "he-float" : undefined} transform={b.float && still ? "translate(0,-18)" : undefined} opacity={form?.ghost ? 0.72 : undefined}>
      {fade && (
        <defs>
          <linearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={bottom} stopOpacity={1} />
            <stop offset="0.35" stopColor={bottom} stopOpacity={0.85} />
            <stop offset="1" stopColor={bottom} stopOpacity={0} />
          </linearGradient>
        </defs>
      )}
      <g className={still ? undefined : "he-sway"}>
        {!robe && (
          <>
            {/* backward feet: the toes bulge out behind the calves */}
            {b.feet === "back" && !fade && (
              <g fill={shoe}>
                <ellipse cx={-9} cy={-13} rx={10} ry={7} />
                <ellipse cx={9} cy={-13} rx={10} ry={7} />
              </g>
            )}
            {/* legs */}
            <rect x={-14} y={hipY} width={12} height={-hipY - 3} rx={4} fill={fade ? `url(#${fadeId})` : bottom} />
            <rect x={2} y={hipY} width={12} height={-hipY - 3} rx={4} fill={fade ? `url(#${fadeId})` : bottom} />
            {fade ? (
              // knees and below: smoke
              <g fill="#cbd5e1" opacity={0.18}>
                <ellipse cx={-6} cy={-0.24 * H} rx={9} ry={4} />
                <ellipse cx={7} cy={-0.17 * H} rx={8} ry={3} />
                <ellipse cx={-2} cy={-0.1 * H} rx={6} ry={2.4} />
              </g>
            ) : b.feet === "front" ? (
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
          </>
        )}
        {/* torso */}
        <path d={`M-22,${shY} Q-25,${(shY + hipY) / 2} -19,${hipY + 2} L19,${hipY + 2} Q25,${(shY + hipY) / 2} 22,${shY} Q0,${shY - 5} -22,${shY}Z`} fill={top} />
        {robe && (
          // a robe to the floor (소복 · 도포)
          <g>
            <path d={`M-22,${shY} Q-28,${hipY} -30,-4 Q0,2 30,-4 Q28,${hipY} 22,${shY} Q0,${shY - 5} -22,${shY}Z`} fill={robe} />
            <path d={`M-8,${shY} L0,${shY + 22} L8,${shY}`} fill="none" stroke="rgba(0,0,0,0.25)" strokeWidth={1.2} />
            <path d={`M-14,${hipY} L-18,-6 M0,${hipY + 10} L0,-3 M14,${hipY} L18,-6`} stroke="rgba(0,0,0,0.12)" strokeWidth={1} />
          </g>
        )}
        {!robe && <path d={`M-4,${shY - 2} L0,${shY + 7} L4,${shY - 2}`} fill="rgba(0,0,0,0.18)" />}
        {b.wet && <path d={`M-22,${shY} Q-25,${(shY + hipY) / 2} -19,${hipY + 2} L19,${hipY + 2} Q25,${(shY + hipY) / 2} 22,${shY}Z`} fill="rgba(10,30,70,0.32)" />}
        {/* arms */}
        <g strokeLinecap="round" stroke={robe ?? top}>
          <line x1={-21} y1={shY + 4} x2={-28} y2={handY - 6} strokeWidth={robe ? 12 : 10} />
          <line x1={21} y1={shY + 4} x2={28} y2={handY - 6} strokeWidth={robe ? 12 : 10} />
        </g>
        {l.acc === "bag" && !robe && (
          <g>
            <path d={`M-18,${shY + 1} L17,${hipY - 2}`} stroke="#3f2a1d" strokeWidth={2.4} />
            <rect x={11} y={hipY - 9} width={16} height={13} rx={2.5} fill="#5b3a26" />
          </g>
        )}
        {l.acc === "scarf" && !robe && !voidForm && (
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
        {l.acc === "umbrella" && !robe && (
          <g>
            <line x1={-29} y1={handY} x2={-32} y2={-3} stroke="#374151" strokeWidth={2.4} />
            <path d={`M-29,${handY + 6} L-35,-6 L-30,-4 Z`} fill="#1e293b" />
            <path d={`M-29,${handY - 2} q-5,-4 -2,-9`} fill="none" stroke="#374151" strokeWidth={2.4} />
          </g>
        )}
        <Hand x={-29} y={handY} skin={skin} fingers={5} veins={veins} />
        <Hand x={29} y={handY} skin={skin} fingers={b.fingers} veins={veins} />
        {/* neck + head (bent) */}
        <rect x={-5} y={neckY - 3} width={10} height={9} fill={skin} />
        {veins && <path d={`M-2,${neckY - 2} L-3,${neckY + 2} L-1,${neckY + 5} M2,${neckY - 1} L3,${neckY + 4}`} stroke={VEIN} strokeWidth={0.8} fill="none" />}
        <g transform={`rotate(${b.tilt} 0 ${neckY})`}>
          <g transform={`translate(0 ${headY})`}>{trueForm && p.sign ? <MonsterHead sign={p.sign} p={p} skin={skin} /> : <Head p={p} skin={skin} trueForm={trueForm} blinkKey={p.id} />}</g>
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

/** What the flashlight throws on the wall: the figure, plus (🦊) ears and tails it doesn't have. */
function CastShadow({ p }: { p: Drawable }) {
  const H = figureHeight(p.look, p.body);
  const hipY = -0.46 * H;
  const headY = -0.83 * H - 16;
  return (
    <g>
      <Figure p={p} still />
      {p.body.shadow === "tails" && (
        <g fill="#000" stroke="#000">
          <path d={`M-16,${headY - 8} L-12,${headY - 34} L-3,${headY - 15}Z M16,${headY - 8} L12,${headY - 34} L3,${headY - 15}Z`} />
          <g fill="none" strokeWidth={10} strokeLinecap="round">
            <path d={`M12,${hipY + 4} Q40,${hipY - 6} 40,${hipY - 40}`} />
            <path d={`M12,${hipY + 8} Q48,${hipY + 8} 52,${hipY - 18}`} />
            <path d={`M10,${hipY + 12} Q44,${hipY + 26} 56,${hipY + 4}`} />
          </g>
        </g>
      )}
    </g>
  );
}

/** A head-and-shoulders thumbnail (log, reveal cards). */
export function Portrait({ p, trueForm = false, size = 40, title, zoom = 1, className }: { p: Drawable; trueForm?: boolean; size?: number; title?: string; zoom?: number; className?: string }) {
  const H = figureHeight(p.look, p.body);
  const headY = -0.83 * H - 16;
  // centre on the head; a bent neck swings the head sideways, so follow it
  const t = (p.body.tilt * Math.PI) / 180;
  const cx = Math.sin(-t) * -16;
  const w = 68 / zoom;
  return (
    <svg viewBox={`${cx - w / 2} ${headY - w / 2} ${w} ${w}`} width={size} height={size} role="img" aria-label={title} className={className ?? "shrink-0 rounded-lg bg-slate-700/60"}>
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
/** the far end of the corridor (vanishing rectangle) */
const BX0 = 152;
const BX1 = 208;
const BY0 = 112;
const BY1 = 196;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** a point on a side wall: t = depth (0 at the doors → 1 at the far end), v = height (0 floor → 1 ceiling) */
function wallPt(side: -1 | 1, t: number, v: number): [number, number] {
  const x = side < 0 ? lerp(OX, BX0, t) : lerp(OX + OW, BX1, t);
  return [x, lerp(lerp(OY + OH, BY1, t), lerp(OY, BY0, t), v)];
}
const pts = (list: [number, number][]) => list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
function wallQuad(side: -1 | 1, t0: number, t1: number, v0: number, v1: number) {
  return pts([wallPt(side, t0, v0), wallPt(side, t1, v0), wallPt(side, t1, v1), wallPt(side, t0, v1)]);
}

/** apartment doors along the corridor */
const DOORS: { side: -1 | 1; t0: number; t1: number; no: string }[] = [
  { side: -1, t0: 0.16, t1: 0.36, no: "1201" },
  { side: -1, t0: 0.58, t1: 0.72, no: "1203" },
  { side: 1, t0: 0.3, t1: 0.5, no: "1202" },
];
/** ceiling tubes, near → far */
const LIGHTS = [0.12, 0.42, 0.7];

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
  floorDir?: LiftDir;
  /** the car's door buttons (on the wall, right) */
  doors?: DoorControls;
  /** a cosmetic scare playing right now (key restarts it) */
  event?: { kind: AmbientEvent; key: number } | null;
  children?: ReactNode;
}

function Hallway({ night }: { night: Pick<Night, "rain" | "dark"> }) {
  const dark = night.dark;
  const wainscot = 0.36;
  return (
    <g>
      {/* ceiling, walls, floor, far end */}
      <polygon points={pts([[OX, OY], [OX + OW, OY], [BX1, BY0], [BX0, BY0]])} fill={dark ? "#121311" : "#3a3d36"} />
      <polygon points={pts([[OX, OY], [BX0, BY0], [BX0, BY1], [OX, OY + OH]])} fill="url(#he-wallL)" />
      <polygon points={pts([[OX + OW, OY], [BX1, BY0], [BX1, BY1], [OX + OW, OY + OH]])} fill="url(#he-wallR)" />
      <polygon points={pts([[OX, OY + OH], [OX + OW, OY + OH], [BX1, BY1], [BX0, BY1]])} fill="url(#he-floor)" />
      <rect x={BX0} y={BY0} width={BX1 - BX0} height={BY1 - BY0} fill={dark ? "#141512" : "#4a4d43"} />
      {/* wainscot: darker lower half on both walls */}
      <polygon points={pts([wallPt(-1, 0, 0), wallPt(-1, 1, 0), wallPt(-1, 1, wainscot), wallPt(-1, 0, wainscot)])} fill="rgba(0,0,0,0.22)" />
      <polygon points={pts([wallPt(1, 0, 0), wallPt(1, 1, 0), wallPt(1, 1, wainscot), wallPt(1, 0, wainscot)])} fill="rgba(0,0,0,0.22)" />
      <polyline points={pts([wallPt(-1, 0, wainscot), wallPt(-1, 1, wainscot)])} stroke="rgba(255,255,255,0.07)" fill="none" />
      <polyline points={pts([wallPt(1, 0, wainscot), wallPt(1, 1, wainscot)])} stroke="rgba(255,255,255,0.07)" fill="none" />
      {/* floor tiles converging */}
      <g stroke="rgba(255,255,255,0.045)">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <line key={`r${i}`} x1={lerp(OX, OX + OW, i / 6)} y1={OY + OH} x2={lerp(BX0, BX1, i / 6)} y2={BY1} />
        ))}
        {[0.12, 0.27, 0.45, 0.66].map((t) => {
          const [x0, y] = wallPt(-1, t, 0);
          const [x1] = wallPt(1, t, 0);
          return <line key={`c${t}`} x1={x0} y1={y} x2={x1} y2={y} />;
        })}
      </g>
      {/* stairwell at the far end + EXIT */}
      <rect x={170} y={146} width={20} height={50} fill="#050506" />
      <rect x={170} y={146} width={20} height={50} fill="none" stroke="rgba(255,255,255,0.08)" />
      <g className="he-flicker-slow">
        <rect x={169} y={133} width={22} height={8} rx={1} fill="#0b3d1f" />
        <text x={180} y={139.4} textAnchor="middle" fontSize={5.6} fontWeight={800} fill="#4ade80" fontFamily="monospace">
          EXIT
        </text>
        <rect x={164} y={128} width={32} height={18} fill="url(#he-exitGlow)" />
      </g>
      {/* apartment doors */}
      {DOORS.map((d) => {
        const plate = wallPt(d.side, (d.t0 + d.t1) / 2, 0.55);
        const knob = wallPt(d.side, d.side < 0 ? d.t1 - 0.025 : d.t0 + 0.025, 0.3);
        const s = 1 - (d.t0 + d.t1) / 2;
        return (
          <g key={d.no}>
            <polygon points={wallQuad(d.side, d.t0, d.t1, 0, 0.6)} fill={dark ? "#1f1913" : "#4a3628"} stroke="rgba(0,0,0,0.5)" strokeWidth={1} />
            <circle cx={knob[0]} cy={knob[1]} r={1.6 * s + 0.6} fill="#b08d2a" />
            <text x={plate[0]} y={plate[1]} textAnchor="middle" fontSize={7 * s + 2} fill="rgba(255,255,255,0.35)" fontFamily="monospace">
              {d.no}
            </text>
          </g>
        );
      })}
      {/* rain window on the right wall */}
      <polygon points={wallQuad(1, 0.6, 0.82, 0.38, 0.72)} fill={night.rain ? "#0b1626" : "#0d121b"} stroke="#2d3138" strokeWidth={2} />
      {night.rain && (
        <g stroke="#9ec5ff" strokeWidth={0.8} opacity={0.5} clipPath="url(#he-window)">
          {[0, 1, 2, 3, 4].map((i) => {
            const [x, y] = wallPt(1, 0.62 + i * 0.04, 0.68);
            return <line key={i} className="he-rain" x1={x} y1={y - 14} x2={x - 1.5} y2={y - 6} style={{ animationDelay: `${-i * 0.11}s` }} />;
          })}
        </g>
      )}
      {/* ceiling tubes + their light */}
      {LIGHTS.map((t, i) => {
        const yC = lerp(OY, BY0, t);
        const halfW = lerp(OW / 2, (BX1 - BX0) / 2, t) * 0.28;
        const yF = lerp(OY + OH, BY1, t);
        const on = !dark || i === LIGHTS.length - 1;
        const cls = dark ? "he-flicker" : i === 1 ? "he-flicker" : undefined;
        return (
          <g key={t} className={cls} style={cls ? { animationDelay: `${-i * 1.7}s` } : undefined}>
            <rect x={180 - halfW} y={yC + 1} width={halfW * 2} height={lerp(5, 1.6, t)} rx={1} fill={on ? "#eef6f0" : "#3f4447"} />
            {on && <polygon points={pts([[180 - halfW, yC + 3], [180 + halfW, yC + 3], [180 + halfW * 2.6, yF], [180 - halfW * 2.6, yF]])} fill="url(#he-cone)" opacity={dark ? 0.5 : 0.85} />}
          </g>
        );
      })}
      {/* far-end fog */}
      <ellipse className="he-fog" cx={180} cy={182} rx={62} ry={26} fill="url(#he-fogG)" />
      {night.rain && <ellipse cx={180} cy={FEET_Y + 6} rx={70} ry={6} fill="rgba(140,180,255,0.08)" />}
    </g>
  );
}

function HallEvent({ kind }: { kind: AmbientEvent }) {
  switch (kind) {
    case "steps": // someone crosses the far end
      return (
        <g className="he-walker">
          <g fill="#030303">
            <circle cx={0} cy={-41} r={4.2} />
            <path d="M-5,-36 Q-7,-20 -5,-10 L-4,0 L-1,0 L0,-12 L1,0 L4,0 L5,-10 Q7,-20 5,-36Z" />
            <path d="M-5,-34 L-8,-16 M5,-34 L8,-16" stroke="#030303" strokeWidth={2.4} strokeLinecap="round" />
          </g>
        </g>
      );
    case "whisper": // eyes in the stairwell
      return (
        <g className="he-io">
          <circle cx={176.5} cy={163} r={1.1} fill="#fca5a5" />
          <circle cx={183.5} cy={163} r={1.1} fill="#fca5a5" />
          <circle cx={180} cy={163} r={7} fill="#f87171" opacity={0.08} />
        </g>
      );
    case "knock": // a hand slaps the wall by the doors
      return (
        <g className="he-hand" fill={BLOOD} opacity={0.9}>
          <ellipse cx={92} cy={176} rx={7} ry={8.5} />
          {[
            [-6, -9, -14],
            [-2.5, -12, -4],
            [1.5, -12.5, 4],
            [5, -10, 12],
          ].map(([x, y, r]) => (
            <rect key={`${x}`} x={92 + x - 1.4} y={176 + y - 7} width={2.8} height={9} rx={1.4} transform={`rotate(${r} ${92 + x} ${176 + y})`} />
          ))}
          <rect x={83} y={171} width={2.8} height={7} rx={1.4} transform="rotate(-48 84 174)" />
          <path d="M88,184 L87.6,196 M94,184 L94.4,201" stroke={BLOOD} strokeWidth={1.2} />
        </g>
      );
    case "creak": {
      // the far door on the right opens a crack — something looks out
      const a = wallPt(1, 0.3, 0);
      const b = wallPt(1, 0.34, 0);
      const c = wallPt(1, 0.34, 0.6);
      const d = wallPt(1, 0.3, 0.6);
      const eye = wallPt(1, 0.32, 0.42);
      return (
        <g className="he-io">
          <polygon points={pts([a, b, c, d])} fill="#000" />
          <circle cx={eye[0]} cy={eye[1]} r={1.2} fill="#f1f5f9" />
        </g>
      );
    }
    case "buzz": // the hall lights die for a moment
      return <rect className="he-out" x={OX} y={OY} width={OW} height={OH} fill="#000" />;
    case "breath": // something breathes on the other side of the glass
      return <ellipse className="he-io" cx={150} cy={210} rx={70} ry={44} fill="url(#he-breathG)" />;
    case "drip":
      return (
        <g>
          <ellipse className="he-fall" cx={124} cy={60} rx={1.8} ry={3} fill={BLOOD} />
          <ellipse className="he-pool" cx={124} cy={258} rx={7} ry={2} fill={BLOOD} />
        </g>
      );
  }
}

export function ElevatorScene({ night, p, doorOpen, flash, mirror, stepIn, floorLabel, floorDir, doors, event, children }: SceneProps) {
  const lit = !night.dark || flash;
  const doorT: CSSProperties = { transition: `transform ${doorOpen ? 200 : 150}ms cubic-bezier(.4,.1,.3,1)` };
  const castShadow = !!p && flash && p.body.shadow !== "none";
  return (
    <svg viewBox="0 0 360 300" className="block h-auto w-full select-none" role="img" aria-label="엘리베이터 문 앞 복도">
      <defs>
        <clipPath id="he-open">
          <rect x={OX} y={OY} width={OW} height={OH} />
        </clipPath>
        <clipPath id="he-mirror">
          <circle cx={244} cy={80} r={36} />
        </clipPath>
        <clipPath id="he-window">
          <polygon points={wallQuad(1, 0.6, 0.82, 0.38, 0.72)} />
        </clipPath>
        <linearGradient id="he-wallL" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={night.dark ? "#262923" : "#646a58"} />
          <stop offset="1" stopColor={night.dark ? "#161814" : "#4a4e41"} />
        </linearGradient>
        <linearGradient id="he-wallR" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor={night.dark ? "#22251f" : "#5c6251"} />
          <stop offset="1" stopColor={night.dark ? "#151713" : "#464a3e"} />
        </linearGradient>
        <linearGradient id="he-floor" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={night.dark ? "#18191c" : "#3a3d44"} />
          <stop offset="1" stopColor={night.dark ? "#0c0d0e" : "#26282d"} />
        </linearGradient>
        <linearGradient id="he-cone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e8f5ec" stopOpacity="0.22" />
          <stop offset="1" stopColor="#e8f5ec" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="he-exitGlow">
          <stop offset="0" stopColor="#22c55e" stopOpacity="0.35" />
          <stop offset="1" stopColor="#22c55e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="he-fogG">
          <stop offset="0" stopColor="#9aa7a0" stopOpacity="0.28" />
          <stop offset="1" stopColor="#9aa7a0" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="he-breathG">
          <stop offset="0" stopColor="#e2e8f0" stopOpacity="0.4" />
          <stop offset="1" stopColor="#e2e8f0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="he-dark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.4" />
          <stop offset="0.42" stopColor="#000" stopOpacity="0.74" />
          <stop offset="0.62" stopColor="#000" stopOpacity="0.93" />
          <stop offset="1" stopColor="#000" stopOpacity="0.96" />
        </linearGradient>
        <radialGradient id="he-beam" cx="0.5" cy="0.55" r="0.55">
          <stop offset="0" stopColor="#fff7d6" stopOpacity="0.32" />
          <stop offset="0.7" stopColor="#fff7d6" stopOpacity="0.08" />
          <stop offset="1" stopColor="#fff7d6" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="he-wallLight">
          <stop offset="0" stopColor="#fff1c7" stopOpacity="0.34" />
          <stop offset="0.65" stopColor="#fff1c7" stopOpacity="0.2" />
          <stop offset="1" stopColor="#fff1c7" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="he-beamHole" cx="0.5" cy="0.62" r="0.5">
          <stop offset="0" stopColor="#000" />
          <stop offset="0.6" stopColor="#000" />
          <stop offset="1" stopColor="#fff" />
        </radialGradient>
        <mask id="he-beamMask">
          <rect x={OX} y={OY} width={OW} height={OH} fill="url(#he-beamHole)" />
        </mask>
        <linearGradient id="he-steel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7c848f" />
          <stop offset="0.5" stopColor="#b9c0c9" />
          <stop offset="1" stopColor="#737b86" />
        </linearGradient>
        <linearGradient id="he-panel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#2a2d33" />
          <stop offset="0.5" stopColor="#363a41" />
          <stop offset="1" stopColor="#272a30" />
        </linearGradient>
        <radialGradient id="he-vignette" cx="0.5" cy="0.5" r="0.72">
          <stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.72" />
        </radialGradient>
        <filter id="he-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.78 0" />
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
        <filter id="he-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
      </defs>
      <SceneStyles />

      {/* elevator interior: brushed side panels, header, sill */}
      <rect x={0} y={0} width={360} height={300} fill="#1c1e23" />
      <rect x={8} y={8} width={344} height={284} rx={6} fill="url(#he-panel)" />
      <g stroke="rgba(255,255,255,0.025)">
        {Array.from({ length: 12 }, (_, i) => (
          <line key={i} x1={14 + i * 4} y1={12} x2={14 + i * 4} y2={288} />
        ))}
        {Array.from({ length: 12 }, (_, i) => (
          <line key={`r${i}`} x1={302 + i * 4} y1={12} x2={302 + i * 4} y2={288} />
        ))}
      </g>
      {/* claw marks on the left panel */}
      <path d="M26,196 L40,232 M31,193 L45,229 M36,191 L49,224" stroke="rgba(0,0,0,0.45)" strokeWidth={1.3} strokeLinecap="round" />
      <path d="M26.6,196.4 L40.4,231.6 M31.6,193.4 L45.4,228.6" stroke="rgba(255,255,255,0.08)" strokeWidth={0.6} />
      {/* handrail */}
      <rect x={12} y={206} width={44} height={5} rx={2.5} fill="#5d646e" />
      <rect x={304} y={206} width={44} height={5} rx={2.5} fill="#5d646e" />
      <rect x={OX - 10} y={OY - 10} width={OW + 20} height={OH + 14} rx={3} fill="#111215" />

      {/* hallway */}
      <g clipPath="url(#he-open)">
        <Hallway night={night} />
        {event && (event.kind === "steps" || event.kind === "whisper" || event.kind === "creak" || event.kind === "knock") && <HallEvent key={event.key} kind={event.kind} />}

        {/* the flashlight throws a bright patch on the wall behind — the shadow (or its absence) shows in it */}
        {p && flash && <ellipse cx={200} cy={FEET_Y - 52 - 0.5 * figureHeight(p.look, p.body)} rx={86} ry={116} fill="url(#he-wallLight)" />}
        {/* the flashlight shadow behind the passenger */}
        {castShadow && p && (
          <g transform={`translate(${180 + 24} ${FEET_Y - 52}) scale(1.08 1.02)`} filter="url(#he-shadow)">
            <CastShadow p={p} />
          </g>
        )}
        {castShadow && <ellipse cx={180 + 6} cy={FEET_Y + 4} rx={26} ry={5} fill="rgba(0,0,0,0.45)" />}
        {/* no shadow at all: the floor under it stays lit */}
        {p && !castShadow && !night.dark && <ellipse cx={180} cy={FEET_Y + 3} rx={22} ry={3.5} fill="rgba(0,0,0,0.25)" opacity={p.body.float || p.body.legs === "fade" ? 0.35 : 1} />}

        {/* the passenger */}
        {p && (
          <g
            style={{
              transform: stepIn ? "translate(180px, 300px) scale(1.55)" : `translate(180px, ${FEET_Y}px)`,
              opacity: stepIn ? 0 : 1,
              transition: "transform 400ms ease-in, opacity 400ms ease-in",
            }}
          >
            <Figure p={p} />
          </g>
        )}

        {event && event.kind === "drip" && <HallEvent key={event.key} kind="drip" />}

        {/* blackout: lower half nearly invisible until the flashlight */}
        {!lit && <rect x={OX} y={OY} width={OW} height={OH} fill="url(#he-dark)" />}
        {flash && night.dark && <rect x={OX} y={OY} width={OW} height={OH} fill="#000" opacity={0.55} mask="url(#he-beamMask)" />}
        {flash && <ellipse cx={180} cy={FEET_Y - 70} rx={100} ry={130} fill="url(#he-beam)" />}
        {night.rain && <rect className="he-lightning" x={OX} y={OY} width={OW} height={OH} fill="#cfe0ff" opacity={0} />}
        {event && (event.kind === "buzz" || event.kind === "breath") && <HallEvent key={event.key} kind={event.kind} />}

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
          <rect x={OX + OW / 2 - 2} y={OY} width={2} height={OH} fill="#3f4650" />
          <path d={`M${OX + 30},${OY + 150} l9,22 M${OX + 36},${OY + 147} l9,22`} stroke="rgba(0,0,0,0.18)" strokeWidth={1} />
        </g>
        <g style={{ ...doorT, transform: doorOpen ? `translateX(${OW / 2 - 6}px)` : "translateX(0px)" }}>
          <rect x={OX + OW / 2} y={OY} width={OW / 2} height={OH} fill="url(#he-steel)" />
          <rect x={OX + OW / 2} y={OY} width={2} height={OH} fill="#3f4650" />
        </g>
      </g>
      {/* sill */}
      <rect x={OX - 6} y={OY + OH} width={OW + 12} height={6} fill="#4b525c" />
      <path d={`M${OX - 4},${OY + OH + 3} L${OX + OW + 4},${OY + OH + 3}`} stroke="#2a2e34" strokeWidth={1} strokeDasharray="3 2" />

      {/* LED floor panel */}
      <rect x={150} y={8} width={60} height={18} rx={3} fill="#070708" stroke="#3f3f46" />
      <text x={180} y={21.5} textAnchor="middle" fontSize={12} fontWeight={700} fill="#f87171" className="he-led" fontFamily="monospace">
        {floorDir === "up" ? "▲" : floorDir === "down" ? "▼" : ""}
        {floorLabel}
      </text>
      {/* cabin light stutter, film grain, vignette */}
      <rect className="he-cabin" x={0} y={0} width={360} height={300} fill="#000" opacity={0} pointerEvents="none" />
      <rect x={0} y={0} width={360} height={300} filter="url(#he-grain)" opacity={0.07} pointerEvents="none" />
      <rect x={0} y={0} width={360} height={300} fill="url(#he-vignette)" pointerEvents="none" />
      {/* on top of the vignette, so they stay readable and pressable */}
      {doors && <WallDoorKeys doors={doors} />}
      {children}
    </svg>
  );
}

/** ◀▶ / ▶◀ on the wall — the panel under the scene has the labelled, focusable pair */
function WallDoorKeys({ doors }: { doors: DoorControls }) {
  return (
    <g aria-hidden>
      <rect x={298} y={92} width={50} height={112} rx={5} fill="#17191d" stroke="#6b7280" />
      {(["open", "close"] as const).map((k, i) => {
        const lit = doors.lit === k;
        const can = k === "open" ? doors.canOpen : doors.canClose;
        const c = k === "open" ? "#6ee7b7" : "#fda4af";
        const y = 118 + i * 54;
        return (
          <g key={k} {...(can ? pressHandlers(() => doors.onPress(k)) : {})} style={{ cursor: can ? "pointer" : "default", touchAction: "manipulation" }}>
            <rect x={299} y={y - 25} width={48} height={52} fill="transparent" />
            <circle cx={323} cy={y} r={lit ? 15 : 16} fill={lit ? c : "#2b2f36"} stroke={c} strokeWidth={1.6} />
            <path
              d={k === "open" ? "M-3.4,-5 L-3.4,5 L-10.5,0Z M3.4,-5 L3.4,5 L10.5,0Z M-0.9,-7 h1.8 v14 h-1.8Z" : "M-10.5,-5 L-10.5,5 L-3.4,0Z M10.5,-5 L10.5,5 L3.4,0Z M-0.9,-7 h1.8 v14 h-1.8Z"}
              transform={`translate(323 ${y})`}
              fill={lit ? "#0b0d10" : c}
            />
            <text x={323} y={y + 25} textAnchor="middle" fontSize={8} fontWeight={700} fill="#e5e7eb">
              {DOOR_KEY_LABEL[k]}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Big face for the jump scare: the true form, tight on the head. */
export function MonsterFace({ p, size }: { p: Drawable; size: number }) {
  return <Portrait p={p} trueForm size={size} zoom={1.45} title="괴물" className="block" />;
}
