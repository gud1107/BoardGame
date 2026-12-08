"use client";

import { FRUIT_SHAPES, MONKEY_SHAPES, type Shape } from "./art";
import { cardLabel, CARDS, FRUIT_COLORS, MONKEY, PIP_LAYOUT, PIP_SIZE } from "./data";

/** art.ts 도형을 SVG로 (3D 텍스처와 같은 그림). */
function Shapes({ shapes, x, y, size }: { shapes: readonly Shape[]; x: number; y: number; size: number }) {
  const k = size / 100;
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      {shapes.map((sh, i) => {
        const common = { fill: sh.fill, stroke: sh.stroke, strokeWidth: sh.width, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
        if (sh.kind === "path") return <path key={i} d={sh.d} {...common} />;
        if (sh.kind === "circle") return <circle key={i} cx={sh.cx} cy={sh.cy} r={sh.r} {...common} />;
        return <ellipse key={i} cx={sh.cx} cy={sh.cy} rx={sh.rx} ry={sh.ry} transform={sh.rot ? `rotate(${sh.rot} ${sh.cx} ${sh.cy})` : undefined} {...common} />;
      })}
    </g>
  );
}

/** 과일 그림 하나 (아이콘용). */
export function FruitIcon({ fruit, size = 20 }: { fruit: number; size?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden className="inline-block shrink-0 align-[-0.2em]">
      <Shapes shapes={fruit === MONKEY ? MONKEY_SHAPES : FRUIT_SHAPES[fruit]} x={0} y={0} size={100} />
    </svg>
  );
}

/** 카드 앞면 (가로 100 × 세로 150 좌표). `width`는 화면 px. */
export function CardFace({ card, width, glow }: { card: number; width: number; glow?: boolean }) {
  const def = CARDS[card];
  const accent = def.fruit === MONKEY ? "#8a5a34" : FRUIT_COLORS[def.fruit];
  return (
    <svg viewBox="0 0 100 150" width={width} height={width * 1.5} role="img" aria-label={cardLabel(card)} className={`block drop-shadow-md ${glow ? "rounded-lg ring-4 ring-amber-300" : ""}`}>
      <rect x="0" y="0" width="100" height="150" rx="9" fill="#fffaf0" />
      <rect x="4" y="4" width="92" height="142" rx="7" fill="none" stroke={accent} strokeWidth="4.5" />
      {def.fruit === MONKEY ? (
        <>
          <Shapes shapes={MONKEY_SHAPES} x={11} y={26} size={78} />
          <text x="50" y="132" textAnchor="middle" fontSize="16" fontWeight="900" fill="#8a5a34">
            땡!
          </text>
        </>
      ) : (
        PIP_LAYOUT[def.n].map(([fx, fy], i) => {
          const s = 100 * PIP_SIZE[def.n];
          return <Shapes key={i} shapes={FRUIT_SHAPES[def.fruit]} x={fx * 100 - s / 2} y={fy * 150 - s / 2} size={s} />;
        })
      )}
    </svg>
  );
}

/** 카드 뒷면. */
export function CardBack({ width }: { width: number }) {
  return (
    <svg viewBox="0 0 100 150" width={width} height={width * 1.5} aria-hidden className="block drop-shadow-md">
      <rect x="0" y="0" width="100" height="150" rx="9" fill="#1f7a4d" />
      <rect x="5" y="5" width="90" height="140" rx="6" fill="none" stroke="#fef3c7" strokeWidth="4" />
      <path d="M50 46 C31 47 32 82 24 92 L76 92 C68 82 69 47 50 46 Z" fill="#fbbf24" />
      <rect x="22" y="92" width="56" height="5" fill="#fbbf24" />
      <circle cx="50" cy="43" r="5" fill="#fbbf24" />
      <text x="50" y="120" textAnchor="middle" fontSize="18" fontWeight="900" fill="#fef3c7">
        땡!
      </text>
    </svg>
  );
}

/** 빈 자리 (펼친 더미 없음). */
export function CardSlot({ width, label }: { width: number; label?: string }) {
  return (
    <div className="flex items-center justify-center rounded-lg border-2 border-dashed border-white/20 text-[10px] text-white/40" style={{ width, height: width * 1.5 }}>
      {label}
    </div>
  );
}

/** 놋쇠 종 그림 (2D 버튼용). */
export function BellIcon({ size = 64, pressed = false }: { size?: number; pressed?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden>
      <ellipse cx="50" cy="86" rx="44" ry="9" fill="#7a4a24" />
      <rect x="6" y="78" width="88" height="8" rx="4" fill="#8b5a2b" />
      <path d="M50 30 C24 30 16 56 14 78 L86 78 C84 56 76 30 50 30 Z" fill="#e8b93a" stroke="#8a6410" strokeWidth="2.5" />
      <path d="M30 44 C26 52 24 62 24 70" fill="none" stroke="#fff6c8" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
      <rect x="46" y={pressed ? 20 : 14} width="8" height="16" rx="3" fill="#c9971f" />
      <circle cx="50" cy={pressed ? 18 : 12} r="7" fill="#e8b93a" stroke="#8a6410" strokeWidth="2" />
    </svg>
  );
}
