import type { SpeciesId } from "./data";

/**
 * Side-view fish drawn from a few numbers per species — in colour for the
 * catch card and the net, in ink for the 어탁 (fish print) on the result
 * sheet. Head to the left, 200 × 90.
 */

export interface Look {
  back: string;
  belly: string;
  fin: string;
  /** Half height at the thickest point, and where that is (0 head … 1 tail). */
  h: number;
  at: number;
  /** Half height where the tail begins. */
  waist: number;
  tail: "fork" | "round" | "ribbon";
  /** Dorsal fin: from, to, height. */
  dorsal: [number, number, number];
  scales?: boolean;
  spots?: string;
  whiskers?: number;
  anal?: [number, number, number];
}
export const LOOK: Record<Exclude<SpeciesId, "boot">, Look> = {
  minnow: { back: "#7fa7b8", belly: "#eef6f4", fin: "#a9c6cf", h: 15, at: 0.36, waist: 5, tail: "fork", dorsal: [0.42, 0.58, 10] },
  crucian: { back: "#8a7a3c", belly: "#f1dfa0", fin: "#8d6d35", h: 32, at: 0.36, waist: 9, tail: "fork", dorsal: [0.3, 0.74, 14], scales: true },
  carp: { back: "#a8662a", belly: "#f6d38a", fin: "#c0612c", h: 25, at: 0.36, waist: 9, tail: "fork", dorsal: [0.34, 0.74, 13], scales: true, whiskers: 1 },
  catfish: { back: "#4b4f46", belly: "#d8d3b4", fin: "#5a5c50", h: 21, at: 0.2, waist: 7, tail: "round", dorsal: [0.27, 0.35, 11], whiskers: 2, spots: "#33372f", anal: [0.45, 0.96, 9] },
  eel: { back: "#4d5a35", belly: "#dfd98e", fin: "#5f6b3f", h: 10, at: 0.14, waist: 7, tail: "ribbon", dorsal: [0.3, 1, 5], anal: [0.42, 1, 4] },
  snakehead: { back: "#3f4a3a", belly: "#c9c7a4", fin: "#4d5745", h: 17, at: 0.26, waist: 10, tail: "round", dorsal: [0.3, 0.93, 10], anal: [0.5, 0.92, 7], spots: "#1f271d" },
  lord: { back: "#b8860b", belly: "#fff1b0", fin: "#e0483a", h: 26, at: 0.34, waist: 11, tail: "fork", dorsal: [0.24, 0.8, 20], scales: true, whiskers: 3 },
};

const X0 = 12;
const X1 = 162;
const MID = 47;

export function half(l: Look, u: number): number {
  if (u < l.at) {
    const k = 1 - u / l.at;
    return l.h * Math.sqrt(Math.max(0, 1 - k * k * 0.97));
  }
  const k = (u - l.at) / (1 - l.at);
  return l.h + (l.waist - l.h) * k * k * (3 - 2 * k);
}
const xAt = (u: number) => X0 + (X1 - X0) * u;
const f1 = (v: number) => v.toFixed(1);

function bodyPath(l: Look): string {
  const top: string[] = [];
  const low: string[] = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    top.push(`${f1(xAt(u))} ${f1(MID - half(l, u))}`);
    low.unshift(`${f1(xAt(u))} ${f1(MID + half(l, u) * 0.94)}`);
  }
  return `M${top.join("L")}L${low.join("L")}Z`;
}
function finPath(l: Look, [a, b, h]: [number, number, number], side: 1 | -1): string {
  const pts: string[] = [];
  for (let i = 0; i <= 8; i++) {
    const u = a + ((b - a) * i) / 8;
    const k = i / 8;
    const rise = h * Math.sin(Math.min(1, k * 3.2) * (Math.PI / 2)) * (1 - 0.55 * k);
    pts.push(`${f1(xAt(u) + rise * 0.3)} ${f1(MID - side * (half(l, u) - 2 + rise))}`);
  }
  return `M${f1(xAt(a))} ${f1(MID - side * (half(l, a) - 2))}L${pts.join("L")}L${f1(xAt(b))} ${f1(MID - side * (half(l, b) - 2))}Z`;
}
function tailPath(l: Look): string {
  const w = l.waist;
  if (l.tail === "ribbon") return `M${X1 - 2} ${MID - w}Q${X1 + 26} ${MID - 4} ${X1 + 30} ${MID}Q${X1 + 26} ${MID + 4} ${X1 - 2} ${MID + w}Z`;
  if (l.tail === "round") return `M${X1 - 2} ${MID - w}Q${X1 + 20} ${MID - w - 13} ${X1 + 30} ${MID}Q${X1 + 20} ${MID + w + 13} ${X1 - 2} ${MID + w}Z`;
  return `M${X1 - 2} ${MID - w}Q${X1 + 14} ${MID - w - 9} ${X1 + 31} ${MID - w - 17}Q${X1 + 20} ${MID} ${X1 + 31} ${MID + w + 17}Q${X1 + 14} ${MID + w + 9} ${X1 - 2} ${MID + w}Z`;
}

export default function FishArt({ species, ink = false, className }: { species: SpeciesId; ink?: boolean; className?: string }) {
  if (species === "boot") {
    return (
      <svg viewBox="0 0 200 90" className={className} aria-hidden>
        <path d="M82 10h34l-2 40q18 4 32 12 8 6 4 16H80q-4-4-3-12l5-28Z" fill="#5b4632" stroke="#2e2218" strokeWidth="3" />
        <path d="M78 72h73" stroke="#1d150e" strokeWidth="6" />
        <path d="M84 22h30M84 32h28" stroke="#8a6d50" strokeWidth="3" />
        <path d="M60 60q10-10 18-2" stroke="#4f7a4a" strokeWidth="4" fill="none" />
      </svg>
    );
  }
  const l = LOOK[species];
  const id = `fa-${species}`;
  const eye = { x: X0 + 17, y: MID - half(l, 0.11) * 0.34 };
  const mouth = `M${X0 + 1} ${MID + 3}q7 3 13 1`;
  const rows = [-0.55, -0.2, 0.15, 0.5];
  return (
    <svg viewBox="0 0 200 90" className={className} aria-hidden>
      {!ink && (
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={l.back} />
            <stop offset="0.55" stopColor={l.back} stopOpacity="0.82" />
            <stop offset="1" stopColor={l.belly} />
          </linearGradient>
          <clipPath id={`${id}-c`}>
            <path d={bodyPath(l)} />
          </clipPath>
        </defs>
      )}
      {!ink && <path d={bodyPath(l)} fill={l.belly} />}
      <g fill={ink ? "#17181c" : l.fin} opacity={ink ? 0.72 : 1}>
        <path d={finPath(l, l.dorsal, 1)} />
        {l.anal ? <path d={finPath(l, l.anal, -1)} /> : <path d={finPath(l, [0.66, 0.8, 9], -1)} />}
        <path d={tailPath(l)} />
      </g>
      <path d={bodyPath(l)} fill={ink ? "#17181c" : `url(#${id})`} opacity={ink ? 0.86 : 1} stroke={ink ? "none" : "#1f2937"} strokeWidth="1.6" strokeOpacity="0.55" />
      {l.scales &&
        rows.flatMap((r) =>
          Array.from({ length: 13 }, (_, i) => {
            const u = 0.27 + i * 0.054;
            const y = MID + r * half(l, u);
            return <path key={`${r}${i}`} d={`M${f1(xAt(u))} ${f1(y - 4)}q5 4 0 8`} fill="none" stroke={ink ? "#f3ead2" : "#3b2a12"} strokeOpacity={ink ? 0.7 : 0.35} strokeWidth="1.2" />;
          }),
        )}
      {l.spots && !ink && (
        <g clipPath={`url(#${id}-c)`} fill={l.spots} opacity="0.55">
          {Array.from({ length: 9 }, (_, i) => (
            <ellipse key={i} cx={xAt(0.24 + i * 0.085)} cy={MID - 3 + (i % 2) * 9} rx="6.5" ry="4.5" />
          ))}
        </g>
      )}
      {/* gill, side fin, mouth, eye */}
      <path d={`M${f1(xAt(0.2))} ${f1(MID - half(l, 0.2) * 0.6)}q7 ${f1(half(l, 0.2) * 0.6)} 0 ${f1(half(l, 0.2) * 1.15)}`} fill="none" stroke={ink ? "#f3ead2" : "#1f2937"} strokeOpacity="0.6" strokeWidth="1.8" />
      <path d={`M${f1(xAt(0.24))} ${MID + 4}q14 1 19 11q-12 2-19-5Z`} fill={ink ? "#f3ead2" : l.fin} fillOpacity={ink ? 0.35 : 0.95} />
      <path d={mouth} fill="none" stroke={ink ? "#f3ead2" : "#1f2937"} strokeWidth="1.8" strokeLinecap="round" />
      {Array.from({ length: l.whiskers ?? 0 }, (_, i) => (
        <path key={i} d={`M${X0 + 4} ${MID + 3}q${-6 - i * 3} ${8 - i * 9} ${-2 - i * 3} ${20 - i * 17}`} fill="none" stroke={ink ? "#17181c" : l.back} strokeWidth="2" strokeLinecap="round" />
      ))}
      <circle cx={eye.x} cy={eye.y} r={ink ? 3.6 : 4.2} fill={ink ? "#f3ead2" : species === "lord" ? "#ffdf5a" : "#fdf6dd"} />
      <circle cx={eye.x - 0.6} cy={eye.y} r="2.2" fill="#0b0b0f" />
    </svg>
  );
}
