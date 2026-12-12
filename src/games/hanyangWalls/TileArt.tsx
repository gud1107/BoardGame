"use client";

import { marketSeg, TILES, type TileKind } from "./engine";

/**
 * SVG drawing of one tile in a 100×100 box (drawn unrotated, then turned by
 * `rot` quarter turns). Districts are tiled-roof areas fenced by a pale
 * stone wall, roads are sandy lanes, the rest is grass. Shared by the board,
 * the hand and the rulebook.
 */

export const SEAT_COLORS = ["#ef4444", "#3b82f6", "#eab308", "#22c55e", "#a855f7"];
export const SEAT_SHAPES = ["●", "▲", "■", "◆", "★"];

const MID: [number, number][] = [
  [50, 0],
  [100, 50],
  [50, 100],
  [0, 50],
];
const INSET: [number, number][] = [
  [50, 30],
  [70, 50],
  [50, 70],
  [30, 50],
];
/** corners at the start / end of each side, clockwise */
const CORNER_START: [number, number][] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];
const CORNER_END: [number, number][] = [
  [100, 0],
  [100, 100],
  [0, 100],
  [0, 0],
];
const GATE_TILES = new Set<TileKind>(["C3r", "C3rm"]);

const rotPt = ([x, y]: [number, number], rot: number): [number, number] => {
  let px = x,
    py = y;
  for (let i = 0; i < rot; i++) [px, py] = [100 - py, px];
  return [px, py];
};

const onBorder = (a: [number, number], b: [number, number]) => (a[0] === b[0] && (a[0] === 0 || a[0] === 100)) || (a[1] === b[1] && (a[1] === 0 || a[1] === 100));

/** District outline for a wall segment of 2+ sides (unrotated tile; single sides use the cap). */
function wallShape(edges: number[]): { fill: string; walls: string[] } {
  const pts: [number, number][] = [];
  for (let d = 0; d < 4; d++) {
    if (edges.includes(d)) {
      const a = CORNER_START[d];
      const b = CORNER_END[d];
      if (!pts.length || pts[pts.length - 1][0] !== a[0] || pts[pts.length - 1][1] !== a[1]) pts.push(a);
      pts.push(b);
    } else pts.push(INSET[d]);
  }
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  const fill = `M${pts.map((p) => p.join(",")).join(" L")} Z`;
  const walls: string[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (!onBorder(a, b)) walls.push(`M${a.join(",")} L${b.join(",")}`);
  }
  return { fill, walls };
}

const CAP_FILL = "M0,0 H100 L84,16 Q50,38 16,16 Z";
const CAP_WALL = "M0,0 L16,16 Q50,38 84,16 L100,0";

/** Where a segment's marker (banner, 🏮) sits, in unrotated tile coords. */
export function segAnchor(kind: TileKind, seg: number): [number, number] {
  const s = TILES[kind].segs[seg];
  if (s.kind === "wall") {
    if (s.edges.length === 1) return rotPt([50, 13], s.edges[0]);
    if (s.edges.length === 4) return [50, 50];
    const x = s.edges.reduce((a, e) => a + MID[e][0], 0) / s.edges.length;
    const y = s.edges.reduce((a, e) => a + MID[e][1], 0) / s.edges.length;
    return [50 + (x - 50) * 0.55, 50 + (y - 50) * 0.55];
  }
  if (s.edges.length === 2) {
    const [a, b] = s.edges;
    const opposite = (a + 2) % 4 === b;
    if (opposite) return [(MID[a][0] + 50) / 2, (MID[a][1] + 50) / 2];
    return [(MID[a][0] + MID[b][0]) / 2 * 0.6 + 50 * 0.4, (MID[a][1] + MID[b][1]) / 2 * 0.6 + 50 * 0.4];
  }
  const e = s.edges[0];
  return [MID[e][0] * 0.65 + 50 * 0.35, MID[e][1] * 0.65 + 50 * 0.35];
}

/** The anchor turned with the tile (board / overlay coords inside the 100 box). */
export const segAnchorRotated = (kind: TileKind, rot: number, seg: number) => rotPt(segAnchor(kind, seg), rot);

function roadPath(kind: TileKind, edges: number[]): string {
  if (edges.length === 2) {
    const [a, b] = edges;
    const pa = MID[a];
    const pb = MID[b];
    if ((a + 2) % 4 === b) return `M${pa.join(",")} L${pb.join(",")}`;
    // a curve bends round the corner between the two sides
    const corner = CORNER_END[(a + 1) % 4 === b ? a : b];
    const c = [(corner[0] + 50) / 2, (corner[1] + 50) / 2];
    return `M${pa.join(",")} Q${c.join(",")} ${pb.join(",")}`;
  }
  const e = edges[0];
  const end = GATE_TILES.has(kind) ? INSET[e] : [50, 50];
  return `M${MID[e].join(",")} L${end.join(",")}`;
}

export interface TileGraphicProps {
  kind: TileKind;
  rot: number;
  /** id of a <pattern> for the roofs (optional) */
  roofPattern?: string;
  /** laid-by seat (corner badge), -1/undefined for none */
  seat?: number;
  /** banner on segment `seg` for `seat` */
  banner?: { seat: number; seg: number; dim?: boolean };
  /** segment indexes to outline (banner choice preview) */
  glowSegs?: number[];
}

/** One tile as an SVG <g> in a 0..100 box. */
export function TileGraphic({ kind, rot, roofPattern, seat, banner, glowSegs }: TileGraphicProps) {
  const def = TILES[kind];
  const ms = marketSeg(kind);
  const wallSegs = def.segs.map((s, j) => ({ s, j })).filter(({ s }) => s.kind === "wall");
  const roadSegs = def.segs.map((s, j) => ({ s, j })).filter(({ s }) => s.kind === "road");
  const singles = roadSegs.filter(({ s }) => s.edges.length === 1).length;
  const roof = roofPattern ? `url(#${roofPattern})` : "#94704c";
  return (
    <g>
      <g transform={`rotate(${rot * 90} 50 50)`}>
        <rect x={0} y={0} width={100} height={100} fill="#a9bf7a" />
        <circle cx={22} cy={78} r={2} fill="#93ab64" />
        <circle cx={70} cy={86} r={1.6} fill="#93ab64" />
        <circle cx={84} cy={64} r={1.4} fill="#93ab64" />
        {wallSegs.map(({ s, j }) => {
          const glow = glowSegs?.includes(j);
          if (s.edges.length === 1) {
            const e = s.edges[0];
            return (
              <g key={j} transform={`rotate(${e * 90} 50 50)`}>
                <path d={CAP_FILL} fill={roof} />
                <path d={CAP_WALL} fill="none" stroke="#5b544a" strokeWidth={7} strokeLinejoin="round" />
                <path d={CAP_WALL} fill="none" stroke="#e8e2d3" strokeWidth={4.2} strokeLinejoin="round" strokeDasharray="7 2" />
                {glow && <path d={CAP_FILL} fill="#fde047" opacity={0.45} />}
              </g>
            );
          }
          const sh = wallShape(s.edges);
          return (
            <g key={j}>
              <path d={sh.fill} fill={roof} />
              {sh.walls.map((d, i) => (
                <g key={i}>
                  <path d={d} stroke="#5b544a" strokeWidth={7} strokeLinecap="round" />
                  <path d={d} stroke="#e8e2d3" strokeWidth={4.2} strokeLinecap="round" strokeDasharray="7 2" />
                </g>
              ))}
              {glow && <path d={sh.fill} fill="#fde047" opacity={0.45} />}
            </g>
          );
        })}
        {roadSegs.map(({ s, j }) => {
          const d = roadPath(kind, s.edges);
          const glow = glowSegs?.includes(j);
          return (
            <g key={j}>
              <path d={d} fill="none" stroke="#7d6a4b" strokeWidth={15} strokeLinecap="butt" />
              <path d={d} fill="none" stroke={glow ? "#fde047" : "#ecdcb6"} strokeWidth={10.5} strokeLinecap="butt" />
              <path d={d} fill="none" stroke="#c9b48a" strokeWidth={1.2} strokeDasharray="3 5" />
            </g>
          );
        })}
        {singles >= 3 && <circle cx={50} cy={50} r={11} fill="#ecdcb6" stroke="#7d6a4b" strokeWidth={2.4} />}
        {singles === 1 && !GATE_TILES.has(kind) && wallSegs.length === 0 && <circle cx={50} cy={50} r={8} fill="#5fa8d3" stroke="#3f4a5a" strokeWidth={2.4} />}
        {GATE_TILES.has(kind) && (
          <g>
            <rect x={40} y={63} width={20} height={11} rx={2} fill="#7a3b2a" stroke="#3b2418" strokeWidth={1.6} />
            <path d="M37,64 Q50,56 63,64" fill="none" stroke="#3b2418" strokeWidth={2.4} />
          </g>
        )}
      </g>
      {ms >= 0 && (() => {
        const [x, y] = segAnchorRotated(kind, rot, ms);
        return (
          <text x={x + (banner && banner.seg === ms ? 14 : 0)} y={y + 6} textAnchor="middle" fontSize={20} aria-hidden>
            🏮
          </text>
        );
      })()}
      {seat !== undefined && seat >= 0 && (
        <g aria-hidden>
          <circle cx={90} cy={90} r={7} fill={SEAT_COLORS[seat]} stroke="#1f2937" strokeWidth={1.4} opacity={0.9} />
          <text x={90} y={93.5} textAnchor="middle" fontSize={9} fill="#fff" fontWeight={900}>
            {SEAT_SHAPES[seat]}
          </text>
        </g>
      )}
      {banner && <BannerFlag at={segAnchorRotated(kind, rot, banner.seg)} seat={banner.seat} dim={banner.dim} />}
    </g>
  );
}

export function BannerFlag({ at, seat, dim }: { at: [number, number]; seat: number; dim?: boolean }) {
  const [x, y] = at;
  return (
    <g opacity={dim ? 0.38 : 1} aria-hidden>
      <line x1={x - 6} y1={y + 12} x2={x - 6} y2={y - 16} stroke="#2b2118" strokeWidth={2.6} strokeLinecap="round" />
      <path d={`M${x - 6},${y - 16} L${x + 14},${y - 9} L${x - 6},${y - 2} Z`} fill={SEAT_COLORS[seat]} stroke="#1f2937" strokeWidth={1.4} />
      <text x={x + 1} y={y - 6} textAnchor="middle" fontSize={8} fill="#fff" fontWeight={900}>
        {SEAT_SHAPES[seat]}
      </text>
    </g>
  );
}

export function RoofPattern({ id }: { id: string }) {
  return (
    <pattern id={id} width={12} height={8} patternUnits="userSpaceOnUse">
      <rect width={12} height={8} fill="#8f6b48" />
      <path d="M0,8 Q3,3 6,8 Q9,3 12,8" fill="none" stroke="#6b4c31" strokeWidth={1.4} />
    </pattern>
  );
}

/** A standalone tile picture (hand, rulebook). */
export function TileSvg({ kind, rot = 0, size = 64, banner, glowSegs, className }: { kind: TileKind; rot?: number; size?: number; banner?: { seat: number; seg: number }; glowSegs?: number[]; className?: string }) {
  const pid = `roof-${kind}-${rot}-${size}`;
  return (
    <svg viewBox="-2 -2 104 104" width={size} height={size} className={className} aria-hidden>
      <defs>
        <RoofPattern id={pid} />
      </defs>
      <TileGraphic kind={kind} rot={rot} roofPattern={pid} banner={banner} glowSegs={glowSegs} />
      <rect x={0} y={0} width={100} height={100} fill="none" stroke="#3f3a2e" strokeWidth={2} />
    </svg>
  );
}
