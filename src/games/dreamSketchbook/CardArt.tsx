"use client";

import { memo, useId, type ReactNode } from "react";
import { cardOf, type BgId, type ExtraId, type ModId, type SubjectId } from "./cards";

/**
 * 꿈결 화첩 card painter — every dream card is drawn here from its parts
 * (cards.ts): background → behind-accents → modifier aura → subject → front
 * accents → vignette. 300×400 viewBox, no text, no images, deterministic per
 * card id (scatter uses a tiny LCG seeded by the id) so every device paints
 * the same picture.
 *
 * Subjects are drawn in a 200×200 box. "air" subjects are centred in the sky;
 * the rest stand on the background's ground line.
 */

const W = 300;
const H = 400;

/** Ground line per background (null = no ground: subjects float in the middle). */
const GROUND: Record<BgId, number | null> = {
  night: 350, dusk: 305, dawn: 332, day: 322, sea: 362, space: null, forest: 336, desert: 322,
  snow: 326, rain: 336, clouds: 332, cave: 346, meadow: 330, room: 318, city: 340, aurora: 342,
};

const AIR: ReadonlySet<SubjectId> = new Set<SubjectId>(["whale", "key", "clock", "bird", "fish", "balloon", "umbrella", "eye", "hand", "moon", "sun", "star", "heart", "crown", "mask", "butterfly", "jellyfish", "kite", "bottle"]);

function lcg(seed: number) {
  let x = (seed * 9301 + 49297) % 233280;
  return () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
}

// ───────────────────────── backgrounds ─────────────────────────

function Stars({ seed, n, y1 = 0, y2 = 300, color = "#fff" }: { seed: number; n: number; y1?: number; y2?: number; color?: string }) {
  const r = lcg(seed);
  return (
    <g fill={color}>
      {Array.from({ length: n }, (_, i) => {
        const x = r() * W;
        const y = y1 + r() * (y2 - y1);
        const s = 0.6 + r() * 1.6;
        return <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r={s.toFixed(2)} opacity={(0.45 + r() * 0.55).toFixed(2)} />;
      })}
    </g>
  );
}

function Sky({ u, stops }: { u: string; stops: string[] }) {
  return (
    <>
      <defs>
        <linearGradient id={`${u}sky`} x1="0" y1="0" x2="0" y2="1">
          {stops.map((c, i) => (
            <stop key={i} offset={i / (stops.length - 1)} stopColor={c} />
          ))}
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${u}sky)`} />
    </>
  );
}

function Background({ bg, u, seed }: { bg: BgId; u: string; seed: number }) {
  switch (bg) {
    case "night":
      return (
        <g>
          <Sky u={u} stops={["#0b1030", "#22205a", "#46397a"]} />
          <Stars seed={seed} n={60} y2={320} />
          <path d="M0 352 Q80 322 150 346 T300 336 V400 H0 Z" fill="#17163a" />
          <path d="M0 372 Q100 350 190 368 T300 362 V400 H0 Z" fill="#0f0e2a" />
        </g>
      );
    case "dusk":
      return (
        <g>
          <Sky u={u} stops={["#2d1b4e", "#a8476c", "#ef8f58", "#f7cf8a"]} />
          <circle cx="150" cy="300" r="46" fill="#ffd98a" opacity="0.9" />
          <rect y="300" width={W} height="100" fill="#3b2451" />
          <g stroke="#f7b77a" strokeWidth="2.5" opacity="0.55" strokeLinecap="round">
            <line x1="112" y1="314" x2="188" y2="314" />
            <line x1="124" y1="328" x2="176" y2="328" />
            <line x1="136" y1="344" x2="164" y2="344" />
            <line x1="40" y1="352" x2="80" y2="352" />
            <line x1="220" y1="366" x2="270" y2="366" />
          </g>
        </g>
      );
    case "dawn":
      return (
        <g>
          <Sky u={u} stops={["#93add6", "#e9c2b4", "#fbe3c8"]} />
          <path d="M0 300 Q70 270 140 296 T300 284 V400 H0 Z" fill="#c4b6cc" />
          <path d="M0 334 Q90 312 180 332 T300 326 V400 H0 Z" fill="#b2c2ae" />
          <g fill="#fff" opacity="0.32">
            <ellipse cx="80" cy="290" rx="120" ry="14" />
            <ellipse cx="230" cy="316" rx="110" ry="12" />
            <ellipse cx="140" cy="352" rx="160" ry="14" />
          </g>
        </g>
      );
    case "day":
      return (
        <g>
          <Sky u={u} stops={["#5bb8f0", "#bde5ff"]} />
          <g fill="#fff" opacity="0.92">
            <circle cx="52" cy="70" r="20" /><circle cx="76" cy="62" r="26" /><circle cx="100" cy="72" r="18" />
            <circle cx="216" cy="110" r="16" /><circle cx="238" cy="102" r="22" /><circle cx="260" cy="112" r="15" />
          </g>
          <path d="M0 316 Q90 290 170 314 T300 306 V400 H0 Z" fill="#79c868" />
          <path d="M0 346 Q110 326 210 344 T300 340 V400 H0 Z" fill="#5ea956" />
        </g>
      );
    case "sea":
      return (
        <g>
          <Sky u={u} stops={["#0f7193", "#073d60", "#021a33"]} />
          <g fill="#ffffff" opacity="0.07">
            <path d="M60 0 L100 0 L40 400 L-10 400 Z" />
            <path d="M160 0 L190 0 L180 400 L120 400 Z" />
            <path d="M250 0 L280 0 L320 400 L260 400 Z" />
          </g>
          <path d="M0 362 Q80 352 150 362 T300 358 V400 H0 Z" fill="#c2ad83" opacity="0.55" />
          <g stroke="#2f7d5b" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.8">
            <path d="M30 370 C24 350 38 340 30 318" />
            <path d="M44 372 C52 352 40 342 48 326" />
            <path d="M262 368 C256 346 270 336 262 312" />
          </g>
        </g>
      );
    case "space":
      return (
        <g>
          <Sky u={u} stops={["#05040f", "#130f33", "#1d1446"]} />
          <ellipse cx="90" cy="250" rx="140" ry="60" fill="#6a3fa0" opacity="0.22" transform="rotate(-25 90 250)" />
          <Stars seed={seed} n={90} y2={400} />
          <circle cx="244" cy="70" r="24" fill="#e0a96d" />
          <ellipse cx="244" cy="70" rx="42" ry="9" fill="none" stroke="#f3d3a4" strokeWidth="3" transform="rotate(-18 244 70)" />
          <circle cx="40" cy="360" r="10" fill="#7fb7d9" opacity="0.8" />
        </g>
      );
    case "forest":
      return (
        <g>
          <Sky u={u} stops={["#b5dcae", "#78b07f", "#3f7d4f"]} />
          <g fill="#5d9a66">
            {[10, 60, 110, 170, 230, 280].map((x) => (
              <path key={x} d={`M${x} 300 L${x + 24} 200 L${x + 48} 300 Z`} />
            ))}
          </g>
          <g fill="#3c7449">
            {[-20, 40, 200, 255].map((x) => (
              <path key={x} d={`M${x} 336 L${x + 34} 190 L${x + 68} 336 Z`} />
            ))}
          </g>
          <rect y="334" width={W} height="66" fill="#2f5d3a" />
        </g>
      );
    case "desert":
      return (
        <g>
          <Sky u={u} stops={["#f3b46a", "#f8d79a", "#fbe8bd"]} />
          <circle cx="240" cy="70" r="22" fill="#fff6d8" opacity="0.85" />
          <path d="M0 300 Q70 270 150 298 T300 290 V400 H0 Z" fill="#e8b46c" />
          <path d="M0 330 Q110 304 200 328 T300 322 V400 H0 Z" fill="#d89a4c" />
          <path d="M0 368 Q90 352 170 366 T300 360 V400 H0 Z" fill="#c9883e" />
        </g>
      );
    case "snow":
      return (
        <g>
          <Sky u={u} stops={["#b4cbe3", "#e6eef8"]} />
          <path d="M0 306 Q90 282 170 304 T300 296 V400 H0 Z" fill="#f4f8fc" />
          <path d="M0 336 Q110 318 210 334 T300 330 V400 H0 Z" fill="#dfe9f3" />
          <Stars seed={seed} n={45} y2={380} color="#ffffff" />
        </g>
      );
    case "rain":
      return (
        <g>
          <Sky u={u} stops={["#34435c", "#56667d"]} />
          <g fill="#27313f">
            <rect x="0" y="190" width="56" height="150" /><rect x="60" y="150" width="46" height="190" />
            <rect x="196" y="170" width="50" height="170" /><rect x="250" y="210" width="50" height="130" />
          </g>
          <g fill="#ffd27a" opacity="0.55">
            <rect x="10" y="206" width="8" height="10" /><rect x="34" y="236" width="8" height="10" /><rect x="72" y="170" width="8" height="10" />
            <rect x="88" y="214" width="8" height="10" /><rect x="208" y="190" width="8" height="10" /><rect x="228" y="250" width="8" height="10" /><rect x="266" y="228" width="8" height="10" />
          </g>
          <rect y="336" width={W} height="64" fill="#232c39" />
          <g fill="#7c8da6" opacity="0.35">
            <ellipse cx="80" cy="364" rx="40" ry="5" /><ellipse cx="224" cy="380" rx="50" ry="5" />
          </g>
          <g stroke="#b9c7da" strokeWidth="1.4" opacity="0.5" strokeLinecap="round">
            {Array.from({ length: 34 }, (_, i) => {
              const r = lcg(seed + i * 7);
              const x = r() * 320 - 10;
              const y = r() * 380;
              return <line key={i} x1={x.toFixed(1)} y1={y.toFixed(1)} x2={(x - 6).toFixed(1)} y2={(y + 18).toFixed(1)} />;
            })}
          </g>
        </g>
      );
    case "clouds":
      return (
        <g>
          <Sky u={u} stops={["#9ec3f6", "#cdb8f2", "#f6c4d8"]} />
          <g fill="#fff">
            {[[20, 352, 46], [80, 336, 40], [140, 350, 50], [206, 336, 44], [268, 350, 46], [50, 386, 46], [170, 390, 60], [280, 392, 44]].map(([x, y, r]) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
            ))}
          </g>
          <g fill="#f8dbe7" opacity="0.7">
            <circle cx="60" cy="110" r="16" /><circle cx="80" cy="104" r="20" /><circle cx="100" cy="112" r="14" />
          </g>
        </g>
      );
    case "cave":
      return (
        <g>
          <Sky u={u} stops={["#2c1f16", "#1a120c", "#0f0905"]} />
          <g fill="#3e2b1e">
            {[0, 40, 90, 150, 200, 250].map((x, i) => (
              <path key={x} d={`M${x} 0 L${x + 22} ${50 + (i % 3) * 22} L${x + 44} 0 Z`} />
            ))}
          </g>
          <g opacity="0.9">
            <path d="M26 346 L36 300 L46 346 Z" fill="#5ee0d0" /><path d="M40 346 L54 316 L64 346 Z" fill="#9b7bf0" />
            <path d="M240 346 L252 296 L264 346 Z" fill="#9b7bf0" /><path d="M256 346 L268 318 L278 346 Z" fill="#5ee0d0" />
          </g>
          <circle cx="45" cy="330" r="34" fill="#5ee0d0" opacity="0.12" />
          <circle cx="258" cy="328" r="34" fill="#9b7bf0" opacity="0.14" />
          <rect y="344" width={W} height="56" fill="#3a2819" />
        </g>
      );
    case "meadow":
      return (
        <g>
          <Sky u={u} stops={["#b6e2ff", "#eaf8ff"]} />
          <path d="M0 300 Q100 284 200 300 T300 296 V400 H0 Z" fill="#a6db7c" />
          <rect y="328" width={W} height="72" fill="#92cf6a" />
          {Array.from({ length: 40 }, (_, i) => {
            const r = lcg(seed + i * 13);
            const x = r() * W;
            const y = 304 + r() * 92;
            const c = ["#ff8fb1", "#ffd84d", "#ffffff", "#c79bff"][i % 4];
            return <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r={(2 + r() * 2.5).toFixed(1)} fill={c} />;
          })}
        </g>
      );
    case "room":
      return (
        <g>
          <defs>
            <pattern id={`${u}wall`} width="24" height="24" patternUnits="userSpaceOnUse">
              <rect width="24" height="24" fill="#efdfc3" />
              <path d="M12 4 L16 12 L12 20 L8 12 Z" fill="#e2cda8" />
            </pattern>
          </defs>
          <rect width={W} height={H} fill={`url(#${u}wall)`} />
          <rect x="26" y="46" width="92" height="116" fill="#7a5233" />
          <rect x="32" y="52" width="80" height="104" fill="#1f2752" />
          <Stars seed={seed} n={10} y1={56} y2={150} />
          <circle cx="92" cy="80" r="9" fill="#f7e27b" />
          <path d="M72 52 V156 M32 104 H112" stroke="#7a5233" strokeWidth="5" />
          <rect y="314" width={W} height="86" fill="#ad7b50" />
          <g stroke="#946240" strokeWidth="2">
            <line x1="0" y1="340" x2="300" y2="340" /><line x1="0" y1="368" x2="300" y2="368" />
            <line x1="60" y1="314" x2="50" y2="400" /><line x1="160" y1="314" x2="166" y2="400" /><line x1="250" y1="314" x2="266" y2="400" />
          </g>
          <rect y="310" width={W} height="6" fill="#8a5a38" />
        </g>
      );
    case "city":
      return (
        <g>
          <Sky u={u} stops={["#0e1430", "#272657", "#3d3270"]} />
          <Stars seed={seed} n={22} y2={170} />
          <g fill="#1a1e3a">
            {[[0, 220, 44], [44, 180, 38], [82, 240, 30], [112, 160, 44], [156, 210, 36], [192, 150, 46], [238, 230, 30], [268, 190, 32]].map(([x, y, w]) => (
              <rect key={x} x={x} y={y} width={w} height={400 - y} />
            ))}
          </g>
          {Array.from({ length: 46 }, (_, i) => {
            const r = lcg(seed + i * 17);
            const x = r() * 290;
            const y = 170 + r() * 160;
            return <rect key={i} x={x.toFixed(0)} y={y.toFixed(0)} width="5" height="6" fill="#ffd56b" opacity={(0.4 + r() * 0.6).toFixed(2)} />;
          })}
          <rect y="340" width={W} height="60" fill="#111427" />
          <g stroke="#ffd56b" strokeWidth="3" opacity="0.6" strokeDasharray="18 16">
            <line x1="0" y1="372" x2="300" y2="372" />
          </g>
        </g>
      );
    case "aurora":
      return (
        <g>
          <defs>
            <filter id={`${u}blur`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="7" />
            </filter>
          </defs>
          <Sky u={u} stops={["#051220", "#0a2737", "#123a45"]} />
          <Stars seed={seed} n={45} y2={300} />
          <g filter={`url(#${u}blur)`} opacity="0.75">
            <path d="M-20 150 C60 90 110 190 170 120 S260 60 320 110 L320 150 C260 110 220 190 160 170 S60 140 -20 190 Z" fill="#3ef0a0" />
            <path d="M-20 90 C70 40 120 120 190 70 S280 30 320 60 L320 90 C270 70 220 130 170 110 S70 80 -20 120 Z" fill="#8b6cf0" opacity="0.7" />
          </g>
          <path d="M0 338 Q100 318 200 336 T300 332 V400 H0 Z" fill="#e1ecf3" />
          <path d="M0 366 Q120 350 220 364 T300 362 V400 H0 Z" fill="#cbdbe6" />
        </g>
      );
  }
}

// ───────────────────────── subjects (200×200 box) ─────────────────────────

const TICKS = Array.from({ length: 12 }, (_, i) => i * 30);

function Subject({ id, u }: { id: SubjectId; u: string }): ReactNode {
  switch (id) {
    case "whale":
      return (
        <g>
          <path d="M18 112 C18 70 70 50 120 58 C150 63 172 80 176 100 C179 118 168 134 146 142 C112 154 60 152 38 140 C24 132 18 122 18 112 Z" fill="#3d5f91" />
          <path d="M30 128 C60 146 120 148 160 128 C150 142 120 152 84 152 C56 152 38 144 30 128 Z" fill="#c9dcf2" />
          <path d="M172 96 C182 84 190 70 198 62 C196 80 192 92 186 100 C194 106 198 116 198 128 C188 118 180 110 172 108 Z" fill="#33527e" />
          <path d="M88 132 C92 148 84 160 70 166 C74 150 74 140 80 132 Z" fill="#33527e" />
          <g fill="#6f8fc0" opacity="0.5"><circle cx="100" cy="76" r="5" /><circle cx="118" cy="72" r="3.5" /><circle cx="86" cy="84" r="3" /></g>
          <path d="M24 118 C40 124 60 124 76 120" stroke="#25406a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <circle cx="52" cy="104" r="4.5" fill="#0d1b2e" /><circle cx="53.5" cy="102.5" r="1.5" fill="#fff" />
          <g stroke="#bfe0ff" strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.85">
            <path d="M84 56 C80 44 74 38 66 36" /><path d="M88 54 C92 42 98 36 106 34" />
          </g>
        </g>
      );
    case "lighthouse":
      return (
        <g>
          <path d="M100 45 L-30 20 L-30 76 Z" fill="#fff3b0" opacity="0.3" />
          <path d="M100 45 L230 20 L230 76 Z" fill="#fff3b0" opacity="0.3" />
          <path d="M58 197 Q100 180 142 197 Z" fill="#5b5563" />
          <path d="M78 196 L122 196 L114 62 L86 62 Z" fill="#f4efe6" />
          <path d="M80.5 168 L119.5 168 L118 142 L82 142 Z" fill="#d1453b" />
          <path d="M83.6 116 L116.4 116 L115 92 L85 92 Z" fill="#d1453b" />
          <rect x="80" y="56" width="40" height="7" fill="#2e3440" />
          <rect x="86" y="34" width="28" height="22" fill="#ffe58a" />
          <path d="M95 34 V56 M105 34 V56" stroke="#2e3440" strokeWidth="2" />
          <path d="M82 34 L100 16 L118 34 Z" fill="#c13a31" />
          <circle cx="100" cy="14" r="3" fill="#c13a31" />
          <rect x="94" y="178" width="12" height="18" rx="6" fill="#5b4636" />
        </g>
      );
    case "key":
      return (
        <g transform="rotate(-28 100 100)">
          <circle cx="56" cy="100" r="28" fill="none" stroke="#e8b64c" strokeWidth="13" />
          <circle cx="56" cy="100" r="9" fill="none" stroke="#f7d98a" strokeWidth="3" />
          <rect x="80" y="94" width="104" height="12" rx="4" fill="#e8b64c" />
          <rect x="150" y="104" width="10" height="22" rx="2" fill="#e8b64c" />
          <rect x="166" y="104" width="10" height="15" rx="2" fill="#e8b64c" />
          <path d="M86 97 H178" stroke="#fbe39a" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M40 84 C46 76 58 74 66 78" stroke="#fbe39a" strokeWidth="3" fill="none" strokeLinecap="round" />
        </g>
      );
    case "door":
      return (
        <g>
          <path d="M60 196 L140 196 L178 206 L22 206 Z" fill="#fff4c9" opacity="0.45" />
          <path d="M52 196 V80 A48 48 0 0 1 148 80 V196 Z" fill="#3b2a20" />
          <path d="M60 196 V82 A40 40 0 0 1 140 82 V196 Z" fill="#fff4c9" />
          <path d="M60 196 V82 Q70 56 94 46 L94 204 Z" fill="#8a5a3b" />
          <path d="M66 110 L88 102 M66 150 L88 146" stroke="#6e4630" strokeWidth="3" />
          <circle cx="86" cy="132" r="4" fill="#e8b64c" />
        </g>
      );
    case "clock":
      return (
        <g>
          <rect x="92" y="16" width="16" height="14" rx="3" fill="#a0763f" />
          <circle cx="100" cy="104" r="74" fill="#a0763f" />
          <circle cx="100" cy="104" r="64" fill="#f6ecd6" />
          {TICKS.map((a) => (
            <line key={a} x1="100" y1="46" x2="100" y2={a % 90 === 0 ? 58 : 53} stroke="#5b4636" strokeWidth={a % 90 === 0 ? 4 : 2.5} transform={`rotate(${a} 100 104)`} />
          ))}
          <line x1="100" y1="104" x2="100" y2="66" stroke="#2b2b2b" strokeWidth="5" strokeLinecap="round" transform="rotate(-40 100 104)" />
          <line x1="100" y1="104" x2="100" y2="54" stroke="#2b2b2b" strokeWidth="3" strokeLinecap="round" transform="rotate(70 100 104)" />
          <circle cx="100" cy="104" r="6" fill="#c0392b" />
        </g>
      );
    case "tree":
      return (
        <g>
          <path d="M90 196 C92 160 88 140 80 120 L92 118 C98 135 102 140 106 118 L118 120 C110 140 108 165 112 196 Z" fill="#6b4a2f" />
          <circle cx="100" cy="82" r="52" fill="#4f9a55" />
          <circle cx="58" cy="102" r="36" fill="#5aa860" />
          <circle cx="142" cy="100" r="38" fill="#458a4b" />
          <circle cx="100" cy="48" r="34" fill="#66b56b" />
          <g fill="#7cc77f" opacity="0.6"><circle cx="84" cy="56" r="10" /><circle cx="60" cy="92" r="8" /><circle cx="122" cy="76" r="9" /></g>
        </g>
      );
    case "bird":
      return (
        <g>
          <path d="M60 108 L24 96 L30 116 L22 130 L62 118 Z" fill="#c0392b" />
          <ellipse cx="100" cy="106" rx="42" ry="26" fill="#e9573f" />
          <path d="M80 118 C100 132 126 126 138 106 C128 128 100 136 80 118 Z" fill="#f5b7a5" />
          <circle cx="140" cy="92" r="18" fill="#e9573f" />
          <path d="M156 89 L174 95 L156 100 Z" fill="#f6b93b" />
          <circle cx="145" cy="88" r="3" fill="#1d1d1d" />
          <path d="M92 100 C82 60 60 40 38 34 C54 60 62 84 70 106 Z" fill="#c0392b" />
        </g>
      );
    case "cat":
      return (
        <g>
          <path d="M140 186 C176 182 184 150 168 128" stroke="#2f2f3a" strokeWidth="12" fill="none" strokeLinecap="round" />
          <path d="M60 196 C52 150 64 118 100 112 C136 118 148 150 140 196 Z" fill="#2f2f3a" />
          <circle cx="100" cy="90" r="32" fill="#2f2f3a" />
          <path d="M72 76 L76 44 L96 64 Z" fill="#2f2f3a" /><path d="M128 76 L124 44 L104 64 Z" fill="#2f2f3a" />
          <path d="M77 66 L79 52 L88 62 Z" fill="#c97b8b" /><path d="M123 66 L121 52 L112 62 Z" fill="#c97b8b" />
          <ellipse cx="88" cy="90" rx="6" ry="8" fill="#f5d547" /><ellipse cx="112" cy="90" rx="6" ry="8" fill="#f5d547" />
          <rect x="87" y="83" width="2.4" height="14" rx="1" fill="#111" /><rect x="111" y="83" width="2.4" height="14" rx="1" fill="#111" />
          <path d="M97 102 L103 102 L100 106 Z" fill="#e88a9a" />
          <g stroke="#9a9aa8" strokeWidth="1.3"><line x1="60" y1="100" x2="86" y2="104" /><line x1="60" y1="108" x2="86" y2="107" /><line x1="140" y1="100" x2="114" y2="104" /><line x1="140" y1="108" x2="114" y2="107" /></g>
        </g>
      );
    case "fox":
      return (
        <g>
          <path d="M136 190 C176 186 188 150 176 118 C168 140 156 160 132 170 Z" fill="#e67e22" />
          <path d="M176 118 C182 130 184 142 180 152 C174 142 170 130 176 118 Z" fill="#fbeee0" />
          <path d="M62 196 C56 150 70 122 100 116 C130 122 144 150 138 196 Z" fill="#e67e22" />
          <path d="M84 196 C82 160 90 136 100 130 C110 136 118 160 116 196 Z" fill="#fbeee0" />
          <path d="M66 82 L100 122 L134 82 L128 48 L112 68 L88 68 L72 48 Z" fill="#e67e22" />
          <path d="M72 48 L77 64 L84 60 Z M128 48 L123 64 L116 60 Z" fill="#3b2a20" />
          <path d="M78 92 L100 122 L122 92 Q100 102 78 92 Z" fill="#fbeee0" />
          <circle cx="100" cy="118" r="4" fill="#2b2b2b" />
          <ellipse cx="88" cy="88" rx="3.5" ry="5" fill="#2b2b2b" /><ellipse cx="112" cy="88" rx="3.5" ry="5" fill="#2b2b2b" />
        </g>
      );
    case "rabbit":
      return (
        <g>
          <ellipse cx="114" cy="72" rx="9" ry="32" fill="#f4f1ec" transform="rotate(-10 114 72)" />
          <ellipse cx="136" cy="74" rx="9" ry="30" fill="#f4f1ec" transform="rotate(14 136 74)" />
          <ellipse cx="114" cy="74" rx="4" ry="22" fill="#f3b6c2" transform="rotate(-10 114 74)" />
          <ellipse cx="136" cy="76" rx="4" ry="20" fill="#f3b6c2" transform="rotate(14 136 76)" />
          <ellipse cx="96" cy="164" rx="44" ry="32" fill="#f4f1ec" />
          <ellipse cx="96" cy="176" rx="38" ry="16" fill="#e3ddd3" />
          <circle cx="124" cy="122" r="26" fill="#f4f1ec" />
          <circle cx="54" cy="158" r="10" fill="#ffffff" />
          <ellipse cx="118" cy="194" rx="16" ry="6" fill="#e3ddd3" />
          <circle cx="132" cy="118" r="3.5" fill="#3a2a2a" />
          <circle cx="148" cy="126" r="3" fill="#f08aa0" />
        </g>
      );
    case "fish":
      return (
        <g>
          <path d="M148 100 C170 70 196 64 196 64 C186 90 186 110 196 136 C196 136 170 130 148 100 Z" fill="#f5a64a" />
          <path d="M90 68 C100 46 122 48 126 72 Z" fill="#f5a64a" />
          <path d="M40 100 C60 60 130 60 150 100 C130 140 60 140 40 100 Z" fill="#f08a24" />
          <g stroke="#d9701a" strokeWidth="2" fill="none" opacity="0.6">
            <path d="M90 84 C96 92 96 108 90 116" /><path d="M106 82 C112 92 112 108 106 118" /><path d="M122 84 C128 92 128 108 122 116" />
          </g>
          <circle cx="66" cy="94" r="7" fill="#fff" /><circle cx="64.5" cy="94" r="3.5" fill="#222" />
          <path d="M92 124 C98 136 110 138 116 130 Z" fill="#f5a64a" />
        </g>
      );
    case "boat":
      return (
        <g>
          <path d="M102 42 L124 48 L102 54 Z" fill="#c0392b" />
          <rect x="97" y="42" width="5" height="122" fill="#5b3a26" />
          <path d="M104 48 L104 152 L166 152 Z" fill="#f6f1e7" />
          <path d="M94 62 L94 152 L46 152 Z" fill="#e8dfcf" />
          <path d="M28 160 L172 160 L150 192 L50 192 Z" fill="#8b5a3c" />
          <rect x="36" y="163" width="130" height="6" fill="#c0392b" />
        </g>
      );
    case "balloon":
      return (
        <g>
          <path d="M100 18 C152 18 174 58 166 96 C160 124 126 146 114 156 L86 156 C74 146 40 124 34 96 C26 58 48 18 100 18 Z" fill="#e74c3c" />
          <path d="M100 18 C78 30 66 70 74 110 C78 132 84 146 88 156 L100 156 Z" fill="#f1c40f" />
          <path d="M100 18 C122 30 134 70 126 110 C122 132 116 146 112 156 L100 156 Z" fill="#f39c12" />
          <path d="M60 40 C50 60 48 84 56 104" stroke="#ff8c7a" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.6" />
          <g stroke="#6b4a2f" strokeWidth="2"><line x1="88" y1="156" x2="90" y2="172" /><line x1="112" y1="156" x2="110" y2="172" /></g>
          <rect x="84" y="170" width="32" height="22" rx="3" fill="#8b5a3c" />
          <path d="M84 178 H116" stroke="#6b4228" strokeWidth="2" />
        </g>
      );
    case "umbrella":
      return (
        <g>
          <path d="M100 100 V172 Q100 190 84 188 Q74 186 74 176" stroke="#3b2a20" strokeWidth="6" fill="none" strokeLinecap="round" />
          <path d="M20 100 Q100 8 180 100 Q160 88 140 100 Q120 88 100 100 Q80 88 60 100 Q40 88 20 100 Z" fill="#d63031" />
          <path d="M100 24 Q70 50 60 100 M100 24 Q130 50 140 100 M100 24 V100" stroke="#a82424" strokeWidth="2.5" fill="none" />
          <circle cx="100" cy="22" r="4" fill="#3b2a20" />
        </g>
      );
    case "ladder":
      return (
        <g>
          <rect x="64" y="0" width="8" height="196" rx="2" fill="#9c6b3f" />
          <rect x="128" y="0" width="8" height="196" rx="2" fill="#9c6b3f" />
          {Array.from({ length: 9 }, (_, i) => (
            <rect key={i} x="70" y={10 + i * 22} width="60" height="6" rx="2" fill="#b8844f" />
          ))}
        </g>
      );
    case "stairs":
      return (
        <g>
          <path d="M20 196 V172 H50 V148 H80 V124 H110 V100 H140 V76 H170 V52 H196 V196 Z" fill="#d9c7a7" />
          <path d="M20 172 H50 M50 148 H80 M80 124 H110 M110 100 H140 M140 76 H170 M170 52 H196" stroke="#f4ead6" strokeWidth="5" />
          <path d="M196 52 V196" stroke="#b5a07c" strokeWidth="6" />
        </g>
      );
    case "house":
      return (
        <g>
          <rect x="124" y="56" width="16" height="32" fill="#8d3f2e" />
          <rect x="50" y="100" width="100" height="96" fill="#f2d6b3" />
          <path d="M36 106 L100 46 L164 106 Z" fill="#b5523b" />
          <rect x="88" y="146" width="24" height="50" rx="3" fill="#7a4b32" />
          <rect x="60" y="118" width="22" height="22" fill="#ffd970" /><rect x="118" y="118" width="22" height="22" fill="#ffd970" />
          <path d="M71 118 V140 M60 129 H82 M129 118 V140 M118 129 H140" stroke="#b5823e" strokeWidth="2" />
        </g>
      );
    case "castle":
      return (
        <g>
          <rect x="70" y="78" width="60" height="118" fill="#cbc4d8" />
          <rect x="38" y="104" width="32" height="92" fill="#b9b1c9" />
          <rect x="130" y="104" width="32" height="92" fill="#b9b1c9" />
          <path d="M34 106 L54 58 L74 106 Z M126 106 L146 58 L166 106 Z" fill="#6c5ce7" />
          <path d="M66 80 L100 26 L134 80 Z" fill="#7d6ff0" />
          <path d="M100 26 V10 L116 16 L100 22" fill="#e84a6f" stroke="#5b4636" strokeWidth="2" />
          <path d="M86 196 V160 A14 14 0 0 1 114 160 V196 Z" fill="#4a3f5c" />
          <g fill="#ffe08a"><rect x="94" y="100" width="12" height="18" rx="6" /><rect x="48" y="128" width="10" height="14" rx="5" /><rect x="142" y="128" width="10" height="14" rx="5" /></g>
        </g>
      );
    case "crown":
      return (
        <g>
          <path d="M30 140 L30 68 L65 104 L100 48 L135 104 L170 68 L170 140 Z" fill="#f1c40f" />
          <rect x="28" y="128" width="144" height="20" rx="3" fill="#dfa30d" />
          <circle cx="30" cy="66" r="7" fill="#f7dc6f" /><circle cx="100" cy="46" r="8" fill="#f7dc6f" /><circle cx="170" cy="66" r="7" fill="#f7dc6f" />
          <circle cx="62" cy="138" r="6" fill="#e84a6f" /><circle cx="100" cy="138" r="7" fill="#3b8fc4" /><circle cx="138" cy="138" r="6" fill="#2fbf71" />
          <path d="M46 110 L46 88" stroke="#fbe9a0" strokeWidth="4" strokeLinecap="round" />
        </g>
      );
    case "candle":
      return (
        <g>
          <circle cx="100" cy="76" r="44" fill="#ffd27a" opacity="0.25" />
          <ellipse cx="100" cy="193" rx="42" ry="8" fill="#c49a5a" />
          <rect x="80" y="100" width="40" height="92" rx="4" fill="#f5efe1" />
          <path d="M80 108 C84 120 88 122 88 112 C90 124 96 126 96 108 Z" fill="#e9dfc9" />
          <line x1="100" y1="100" x2="100" y2="90" stroke="#3b2a20" strokeWidth="2" />
          <path d="M100 50 C113 68 115 84 100 96 C85 84 87 68 100 50 Z" fill="#ffb347" />
          <path d="M100 68 C106 78 106 88 100 94 C94 88 94 78 100 68 Z" fill="#fff3b0" />
        </g>
      );
    case "book":
      return (
        <g transform="translate(0 30)">
          <path d="M18 146 C50 140 80 142 100 156 C120 142 150 140 182 146 L182 154 C150 148 120 150 100 164 C80 150 50 148 18 154 Z" fill="#7b3f2a" />
          <path d="M100 152 C80 140 50 138 24 144 L24 72 C50 66 80 68 100 80 Z" fill="#fbf6ea" />
          <path d="M100 152 C120 140 150 138 176 144 L176 72 C150 66 120 68 100 80 Z" fill="#f4ecda" />
          <g stroke="#c9bfa8" strokeWidth="2.5" strokeLinecap="round">
            <path d="M36 88 L86 92 M36 102 L86 106 M36 116 L80 120 M114 92 L164 88 M114 106 L164 102 M114 120 L158 116" />
          </g>
          <g fill="#ffe680"><path d="M100 40 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4 Z" /><circle cx="70" cy="44" r="3" /><circle cx="132" cy="36" r="2.5" /></g>
        </g>
      );
    case "eye":
      return (
        <g>
          <path d="M14 100 C50 50 150 50 186 100 C150 150 50 150 14 100 Z" fill="#fdfaf3" stroke="#2b2b2b" strokeWidth="4" />
          <circle cx="100" cy="100" r="36" fill="#3b8fc4" />
          <circle cx="100" cy="100" r="36" fill="none" stroke="#25628a" strokeWidth="5" />
          <circle cx="100" cy="100" r="15" fill="#10151c" />
          <circle cx="110" cy="90" r="6" fill="#fff" />
          <g stroke="#2b2b2b" strokeWidth="3.5" strokeLinecap="round">
            <line x1="50" y1="70" x2="42" y2="56" /><line x1="76" y1="60" x2="72" y2="44" /><line x1="100" y1="57" x2="100" y2="40" /><line x1="124" y1="60" x2="128" y2="44" /><line x1="150" y1="70" x2="158" y2="56" />
          </g>
        </g>
      );
    case "hand":
      return (
        <g>
          <path d="M64 132 C50 118 36 112 30 120 C26 128 42 144 64 164 Z" fill="#f2c9a5" />
          <path d="M62 196 L62 112 C62 100 70 94 78 96 L78 60 C78 50 92 50 92 60 L92 96 L92 42 C92 32 106 32 106 42 L106 96 L106 50 C106 40 120 40 120 50 L120 102 L120 72 C120 62 134 62 134 72 L134 142 C134 172 120 196 100 196 Z" fill="#f2c9a5" />
          <path d="M92 96 V108 M106 96 V108 M120 102 V112" stroke="#d9a982" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M72 150 C86 158 110 158 124 148" stroke="#d9a982" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </g>
      );
    case "moon":
      return (
        <g>
          <path d="M122 22 A80 80 0 1 0 122 178 A64 64 0 1 1 122 22 Z" fill="#f7e27b" />
          <g fill="#e9cd5c" opacity="0.7"><circle cx="70" cy="80" r="8" /><circle cx="60" cy="126" r="11" /><circle cx="90" cy="156" r="6" /></g>
        </g>
      );
    case "sun":
      return (
        <g>
          <g fill="#ffb627">
            {Array.from({ length: 12 }, (_, i) => (
              <path key={i} d="M94 26 L100 6 L106 26 Z" transform={`rotate(${i * 30} 100 100)`} />
            ))}
          </g>
          <circle cx="100" cy="100" r="58" fill="#ffcf40" />
          <circle cx="100" cy="100" r="44" fill="#ffe27a" />
        </g>
      );
    case "star":
      return (
        <g>
          <path d="M100 18 L121 74 L180 76 L134 112 L150 170 L100 136 L50 170 L66 112 L20 76 L79 74 Z" fill="#ffe066" stroke="#f5b700" strokeWidth="5" strokeLinejoin="round" />
          <path d="M100 42 L112 76" stroke="#fff6c2" strokeWidth="5" strokeLinecap="round" />
        </g>
      );
    case "heart":
      return (
        <g>
          <path d="M100 172 C40 130 18 96 30 66 C42 38 82 36 100 66 C118 36 158 38 170 66 C182 96 160 130 100 172 Z" fill="#e84a6f" />
          <path d="M54 72 C60 60 74 58 82 64" stroke="#ffd1dc" strokeWidth="6" fill="none" strokeLinecap="round" />
        </g>
      );
    case "mirror":
      return (
        <g>
          <defs>
            <linearGradient id={`${u}glass`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#e2f2fb" />
              <stop offset="1" stopColor="#87b0d0" />
            </linearGradient>
          </defs>
          <path d="M72 164 L60 196 M128 164 L140 196" stroke="#8a6a2a" strokeWidth="8" strokeLinecap="round" />
          <ellipse cx="100" cy="94" rx="56" ry="76" fill="#c9a24a" />
          <ellipse cx="100" cy="94" rx="45" ry="65" fill={`url(#${u}glass)`} />
          <path d="M76 60 L96 40 M74 84 L112 46" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity="0.7" />
          <circle cx="100" cy="16" r="7" fill="#c9a24a" />
        </g>
      );
    case "teacup":
      return (
        <g>
          <ellipse cx="100" cy="186" rx="72" ry="12" fill="#ebe5da" />
          <path d="M154 122 C184 120 184 156 150 158" stroke="#f8f5ef" strokeWidth="10" fill="none" />
          <path d="M44 110 L156 110 C154 150 132 178 100 178 C68 178 46 150 44 110 Z" fill="#f8f5ef" />
          <path d="M50 134 C80 142 120 142 150 134" stroke="#6c8fd0" strokeWidth="5" fill="none" />
          <ellipse cx="100" cy="110" rx="56" ry="12" fill="#e8dfd0" />
          <ellipse cx="100" cy="112" rx="48" ry="8" fill="#b06a3b" />
        </g>
      );
    case "cage":
      return (
        <g>
          <circle cx="100" cy="40" r="8" fill="none" stroke="#c99a3a" strokeWidth="4" />
          <g stroke="#c99a3a" strokeWidth="4.5" fill="none">
            <path d="M50 180 V100 A50 50 0 0 1 150 100 V180" />
            <path d="M75 180 V96 Q78 62 100 50" /><path d="M100 180 V50" /><path d="M125 180 V96 Q122 62 100 50" />
            <path d="M50 140 H150" opacity="0.7" />
          </g>
          <rect x="152" y="128" width="30" height="44" fill="none" stroke="#c99a3a" strokeWidth="4" transform="rotate(24 152 172)" />
          <rect x="42" y="178" width="116" height="16" rx="4" fill="#b8892f" />
        </g>
      );
    case "mask":
      return (
        <g>
          <path d="M40 60 C20 70 10 64 6 56 M160 60 C180 70 190 64 194 56" stroke="#8e44ad" strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M40 50 C70 36 130 36 160 50 C166 100 150 150 100 168 C50 150 34 100 40 50 Z" fill="#f7f3ea" />
          <path d="M62 86 C70 72 86 72 92 86 C84 93 70 93 62 86 Z M108 86 C114 72 130 72 138 86 C130 93 116 93 108 86 Z" fill="#1d1d28" />
          <path d="M70 126 C86 142 114 142 130 126" stroke="#c0392b" strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M52 62 C60 52 74 50 84 56 M148 62 C140 52 126 50 116 56" stroke="#d4a017" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <g fill="#f5b7b1" opacity="0.7"><circle cx="64" cy="112" r="8" /><circle cx="136" cy="112" r="8" /></g>
        </g>
      );
    case "knight":
      return (
        <g>
          <path d="M70 166 C66 130 74 104 84 90 C76 84 70 76 72 64 C84 46 104 38 118 40 C132 30 144 34 148 44 C160 60 166 84 158 98 C150 110 136 108 126 104 C124 120 130 142 136 166 Z" fill="#2d2d36" />
          <path d="M84 90 C92 70 104 56 118 50 M76 120 C80 104 86 96 92 92" stroke="#4d4d5c" strokeWidth="4" fill="none" strokeLinecap="round" />
          <circle cx="124" cy="62" r="4.5" fill="#d9d9e3" />
          <rect x="60" y="164" width="80" height="16" rx="4" fill="#3a3a46" />
          <path d="M48 196 L152 196 L144 178 L56 178 Z" fill="#2d2d36" />
        </g>
      );
    case "snail":
      return (
        <g>
          <path d="M20 194 C40 178 120 178 166 184 C180 186 190 174 188 162 C186 152 176 150 172 158 L160 178 C130 170 60 170 20 194 Z" fill="#b9c38a" />
          <g stroke="#8f9a62" strokeWidth="3" strokeLinecap="round"><line x1="176" y1="156" x2="170" y2="130" /><line x1="184" y1="158" x2="190" y2="132" /></g>
          <circle cx="170" cy="128" r="4" fill="#8f9a62" /><circle cx="190" cy="130" r="4" fill="#8f9a62" />
          <circle cx="96" cy="128" r="52" fill="#c8814a" />
          <path d="M98 130 C98 120 112 120 112 132 C112 146 90 148 86 132 C82 112 112 104 122 124 C132 146 110 168 86 160 C60 150 60 110 86 98" stroke="#8f5530" strokeWidth="6" fill="none" strokeLinecap="round" />
        </g>
      );
    case "mushroom":
      return (
        <g>
          <path d="M80 196 C82 160 82 140 86 120 L114 120 C118 140 118 160 120 196 Z" fill="#f3ead8" />
          <path d="M30 124 L170 124 C150 136 50 136 30 124 Z" fill="#e8d6bf" />
          <path d="M24 124 C24 70 60 44 100 44 C140 44 176 70 176 124 Z" fill="#d6312f" />
          <g fill="#fff"><circle cx="64" cy="88" r="10" /><circle cx="104" cy="66" r="12" /><circle cx="142" cy="92" r="9" /><circle cx="100" cy="104" r="7" /><circle cx="44" cy="112" r="6" /></g>
        </g>
      );
    case "butterfly": {
      const wing = (
        <g>
          <path d="M98 100 C70 50 30 40 26 70 C22 96 60 110 98 104 Z" fill="#8e7cc3" />
          <path d="M98 106 C66 110 40 130 52 152 C64 170 90 140 98 112 Z" fill="#b39ddb" />
          <circle cx="56" cy="74" r="8" fill="#f7e27b" /><circle cx="66" cy="136" r="5" fill="#f7e27b" />
        </g>
      );
      return (
        <g>
          {wing}
          <g transform="translate(200 0) scale(-1 1)">{wing}</g>
          <ellipse cx="100" cy="106" rx="5" ry="30" fill="#3b2a4a" />
          <path d="M98 78 C92 62 86 56 80 52 M102 78 C108 62 114 56 120 52" stroke="#3b2a4a" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </g>
      );
    }
    case "jellyfish":
      return (
        <g>
          <g stroke="#f7b8d6" strokeWidth="4" fill="none" strokeLinecap="round" opacity="0.75">
            <path d="M58 104 C50 130 66 150 56 184" /><path d="M80 104 C74 132 88 156 80 190" /><path d="M100 104 C96 134 108 158 100 194" /><path d="M120 104 C126 132 112 156 120 190" /><path d="M142 104 C150 130 134 150 144 184" />
          </g>
          <path d="M40 100 C40 50 70 30 100 30 C130 30 160 50 160 100 C150 94 140 104 130 98 C120 104 110 94 100 100 C90 94 80 104 70 98 C60 104 50 94 40 100 Z" fill="#f49ac1" opacity="0.88" />
          <path d="M62 70 C70 52 86 44 100 44" stroke="#ffd6ea" strokeWidth="6" fill="none" strokeLinecap="round" />
        </g>
      );
    case "paperboat":
      return (
        <g transform="translate(0 24)">
          <path d="M30 140 L170 140 L140 170 L60 170 Z" fill="#ece6d8" />
          <path d="M60 140 L100 56 L140 140 Z" fill="#fbf9f4" />
          <path d="M60 140 L100 56 L100 140 Z" fill="#e9e3d4" />
          <path d="M30 140 L60 140 L100 170 L60 170 Z" fill="#ddd6c6" />
        </g>
      );
    case "kite":
      return (
        <g>
          <path d="M100 150 C110 166 96 176 108 190 M10 196 L100 150" stroke="#5b4636" strokeWidth="2" fill="none" />
          <path d="M100 18 L152 80 L100 150 L48 80 Z" fill="#e74c3c" />
          <path d="M100 18 L152 80 L100 80 Z" fill="#f1c40f" />
          <path d="M100 80 L48 80 L100 150 Z" fill="#3498db" />
          <path d="M100 18 V150 M48 80 H152" stroke="#7a5233" strokeWidth="2.5" />
          <path d="M98 162 L110 158 L106 170 Z M102 178 L114 176 L108 188 Z" fill="#f1c40f" />
        </g>
      );
    case "train":
      return (
        <g>
          <path d="M56 110 L52 80 L76 80 L72 110 Z" fill="#1f2d3a" />
          <rect x="40" y="110" width="90" height="52" rx="10" fill="#2c3e50" />
          <rect x="120" y="86" width="52" height="76" rx="4" fill="#c0392b" />
          <rect x="114" y="80" width="64" height="10" rx="3" fill="#1f2d3a" />
          <rect x="132" y="98" width="28" height="22" rx="3" fill="#ffe08a" />
          <circle cx="44" cy="128" r="7" fill="#ffe08a" />
          <path d="M40 162 L20 184 L54 184 Z" fill="#7f8c8d" />
          <g fill="#34495e" stroke="#95a5a6" strokeWidth="3"><circle cx="70" cy="178" r="16" /><circle cx="108" cy="178" r="16" /><circle cx="150" cy="176" r="18" /></g>
        </g>
      );
    case "owl":
      return (
        <g>
          <path d="M56 70 L48 38 L78 60 Z M144 70 L152 38 L122 60 Z" fill="#7a5c43" />
          <ellipse cx="100" cy="122" rx="56" ry="68" fill="#8d6e53" />
          <ellipse cx="100" cy="142" rx="36" ry="44" fill="#dcc6a8" />
          <g stroke="#b59a78" strokeWidth="2.5" fill="none" strokeLinecap="round"><path d="M84 132 l6 6 l6 -6 M104 132 l6 6 l6 -6 M92 152 l6 6 l6 -6" /></g>
          <circle cx="78" cy="96" r="22" fill="#f4e9d8" /><circle cx="122" cy="96" r="22" fill="#f4e9d8" />
          <circle cx="78" cy="96" r="12" fill="#f39c12" /><circle cx="122" cy="96" r="12" fill="#f39c12" />
          <circle cx="78" cy="96" r="6" fill="#1b1b1b" /><circle cx="122" cy="96" r="6" fill="#1b1b1b" />
          <path d="M94 110 L106 110 L100 124 Z" fill="#e0a040" />
          <path d="M84 188 l-6 8 M92 190 l0 8 M108 190 l0 8 M116 188 l6 8" stroke="#e0a040" strokeWidth="3" strokeLinecap="round" />
        </g>
      );
    case "hourglass":
      return (
        <g>
          <rect x="54" y="32" width="6" height="150" fill="#7a5233" /><rect x="140" y="32" width="6" height="150" fill="#7a5233" />
          <path d="M64 32 C64 80 96 92 96 106 C96 120 64 132 64 180 L136 180 C136 132 104 120 104 106 C104 92 136 80 136 32 Z" fill="#dff1fb" opacity="0.65" stroke="#bcd7e8" strokeWidth="2" />
          <path d="M74 70 C82 88 96 96 100 104 C104 96 118 88 126 70 Z" fill="#e8c27a" />
          <path d="M68 180 C78 150 92 144 100 140 C108 144 122 150 132 180 Z" fill="#e8c27a" />
          <line x1="100" y1="104" x2="100" y2="142" stroke="#e8c27a" strokeWidth="2" />
          <rect x="46" y="20" width="108" height="14" rx="4" fill="#7a5233" />
          <rect x="46" y="178" width="108" height="14" rx="4" fill="#7a5233" />
        </g>
      );
    case "bottle":
      return (
        <g>
          <path d="M60 150 C40 150 40 120 60 112 L120 92 C130 88 136 92 140 98 L150 96 L156 112 L146 116 C148 124 144 130 136 132 L76 156 C70 158 64 156 60 150 Z" fill="#9fd3c7" opacity="0.78" />
          <rect x="70" y="118" width="58" height="17" rx="8" fill="#f3e3c3" transform="rotate(-20 99 126)" />
          <path d="M96 116 L102 136" stroke="#c0392b" strokeWidth="3" transform="rotate(-20 99 126)" />
          <rect x="150" y="96" width="14" height="16" rx="3" fill="#a5714a" transform="rotate(-20 157 104)" />
          <path d="M62 124 C66 118 74 114 84 112" stroke="#ffffff" strokeWidth="4" fill="none" strokeLinecap="round" opacity="0.7" />
        </g>
      );
    case "chair":
      return (
        <g>
          <rect x="56" y="38" width="10" height="94" rx="2" fill="#8a5a38" /><rect x="134" y="38" width="10" height="94" rx="2" fill="#8a5a38" />
          <rect x="56" y="48" width="88" height="11" rx="2" fill="#a5714a" /><rect x="56" y="78" width="88" height="11" rx="2" fill="#a5714a" />
          <rect x="52" y="122" width="96" height="16" rx="3" fill="#a5714a" />
          <rect x="58" y="138" width="9" height="58" fill="#8a5a38" /><rect x="133" y="138" width="9" height="58" fill="#8a5a38" />
          <rect x="74" y="138" width="7" height="48" fill="#6e4630" /><rect x="119" y="138" width="7" height="48" fill="#6e4630" />
        </g>
      );
    case "deer":
      return (
        <g>
          <g stroke="#6b4a2f" strokeWidth="4" fill="none" strokeLinecap="round">
            <path d="M150 58 C146 40 136 30 128 26 M142 42 L132 44 M156 58 C162 40 172 32 182 30 M168 38 L176 46" />
          </g>
          <g fill="#a87347"><rect x="62" y="130" width="7" height="66" rx="3" /><rect x="80" y="134" width="7" height="62" rx="3" /><rect x="112" y="134" width="7" height="62" rx="3" /><rect x="128" y="130" width="7" height="66" rx="3" /></g>
          <ellipse cx="96" cy="122" rx="50" ry="24" fill="#b9814f" />
          <path d="M126 114 L140 70 L160 74 L150 122 Z" fill="#b9814f" />
          <ellipse cx="158" cy="66" rx="17" ry="11" fill="#b9814f" />
          <path d="M172 66 C178 66 180 72 174 74" fill="#3b2a20" />
          <path d="M144 58 L136 48 L150 54 Z" fill="#a87347" />
          <circle cx="160" cy="62" r="2.5" fill="#1b1b1b" />
          <g fill="#f3e1c6" opacity="0.85"><circle cx="80" cy="110" r="3.5" /><circle cx="96" cy="106" r="3" /><circle cx="112" cy="110" r="3.5" /><circle cx="88" cy="120" r="2.5" /></g>
          <path d="M46 112 C40 108 40 102 46 100" stroke="#f3e1c6" strokeWidth="6" fill="none" strokeLinecap="round" />
        </g>
      );
  }
}

// ───────────────────────── accents ─────────────────────────

const BEHIND: ReadonlySet<ExtraId> = new Set<ExtraId>(["rainbow", "shadow", "footprints", "lightning", "shooting"]);

function Extra({ id, seed, ground, u }: { id: ExtraId; seed: number; ground: number; u: string }): ReactNode {
  const r = lcg(seed * 7 + 3);
  const scatter = (n: number, y1: number, y2: number) => Array.from({ length: n }, () => ({ x: 10 + r() * 280, y: y1 + r() * (y2 - y1), a: r() * 360, s: 0.7 + r() * 0.6 }));
  switch (id) {
    case "thread":
      return (
        <g stroke="#d63031" strokeWidth="3.5" fill="none" strokeLinecap="round">
          <path d="M-10 300 C60 240 90 360 150 300 S230 210 310 270" />
          <path d="M150 300 C136 280 168 272 160 296" />
        </g>
      );
    case "footprints":
      return (
        <g fill="#000" opacity="0.28">
          {Array.from({ length: 7 }, (_, i) => {
            const t = i / 6;
            const x = 30 + t * 110;
            const y = Math.min(396, ground + 46 - t * 40);
            const side = i % 2 === 0 ? -6 : 6;
            return <ellipse key={i} cx={x} cy={y + side} rx="6" ry="3.5" transform={`rotate(-20 ${x} ${y + side})`} />;
          })}
        </g>
      );
    case "petals":
      return (
        <g fill="#f8a5c2">
          {scatter(16, 20, 390).map((p, i) => (
            <ellipse key={i} cx={p.x} cy={p.y} rx={5 * p.s} ry={3 * p.s} transform={`rotate(${p.a} ${p.x} ${p.y})`} opacity="0.9" />
          ))}
        </g>
      );
    case "bubbles":
      return (
        <g stroke="#ffffff" strokeWidth="1.8" fill="#ffffff" fillOpacity="0.12" opacity="0.8">
          {scatter(13, 20, 380).map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={3 + p.s * 7} />
          ))}
        </g>
      );
    case "fireflies":
      return (
        <g>
          <defs>
            <radialGradient id={`${u}ff`}>
              <stop offset="0" stopColor="#fff9b0" />
              <stop offset="1" stopColor="#fff9b0" stopOpacity="0" />
            </radialGradient>
          </defs>
          {scatter(16, 60, 380).map((p, i) => (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r={9 * p.s} fill={`url(#${u}ff)`} />
              <circle cx={p.x} cy={p.y} r="1.8" fill="#fffde0" />
            </g>
          ))}
        </g>
      );
    case "feathers":
      return (
        <g>
          {scatter(5, 40, 360).map((p, i) => (
            <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.a}) scale(${p.s})`}>
              <path d="M0 -16 C8 -8 8 8 0 16 C-8 8 -8 -8 0 -16 Z" fill="#ffffff" opacity="0.9" />
              <line x1="0" y1="-16" x2="0" y2="20" stroke="#d8d8e0" strokeWidth="1.2" />
            </g>
          ))}
        </g>
      );
    case "planes":
      return (
        <g>
          {[[48, 90, -12], [226, 60, 14], [210, 180, -8]].map(([x, y, a], i) => (
            <g key={i} transform={`translate(${x} ${y}) rotate(${a})`}>
              <path d="M-40 6 C-28 0 -18 4 -10 2" stroke="#ffffff" strokeWidth="1.6" strokeDasharray="3 4" fill="none" opacity="0.8" />
              <path d="M0 0 L26 6 L0 12 L6 6 Z" fill="#fdfbf6" />
              <path d="M6 6 L26 6 L4 16 Z" fill="#e5e0d4" />
            </g>
          ))}
        </g>
      );
    case "notes":
      return (
        <g fill="#2b2140" stroke="#2b2140">
          {[[52, 120], [86, 80], [222, 96], [248, 150], [196, 60]].map(([x, y], i) => (
            <g key={i} transform={`translate(${x} ${y}) rotate(${i % 2 ? 12 : -10})`} opacity="0.85">
              <ellipse cx="0" cy="0" rx="6" ry="4.5" transform="rotate(-20)" stroke="none" />
              <line x1="5" y1="-1" x2="5" y2="-24" strokeWidth="2.2" />
              {i % 2 === 0 && <path d="M5 -24 C12 -20 14 -14 10 -10" strokeWidth="2.2" fill="none" />}
            </g>
          ))}
        </g>
      );
    case "drops":
      return (
        <g fill="#8ec5f0" opacity="0.85">
          {scatter(14, 20, 380).map((p, i) => (
            <path key={i} d="M0 -9 C5 -2 6 3 0 7 C-6 3 -5 -2 0 -9 Z" transform={`translate(${p.x} ${p.y}) scale(${p.s})`} />
          ))}
        </g>
      );
    case "person":
      return (
        <g fill="#1d1b2a" transform={`translate(56 ${ground})`}>
          <circle cx="0" cy="-34" r="5.5" />
          <path d="M-6 -27 L6 -27 L8 -10 L4 -10 L3 0 L-3 0 L-4 -10 L-8 -10 Z" />
        </g>
      );
    case "shadow":
      return <path d={`M150 ${ground} C200 ${ground + 6} 260 ${ground + 22} 310 ${ground + 30} L310 ${ground + 44} C250 ${ground + 34} 190 ${ground + 16} 130 ${ground + 6} Z`} fill="#000" opacity="0.38" />;
    case "smoke":
      return (
        <g stroke="#ffffff" strokeWidth="6" fill="none" strokeLinecap="round" opacity="0.5">
          <path d="M150 150 C136 120 166 100 150 70 C138 50 156 34 150 14" />
          <path d="M126 170 C112 146 132 126 120 100" opacity="0.7" />
          <path d="M176 168 C190 144 170 124 182 98" opacity="0.7" />
        </g>
      );
    case "lightning":
      return (
        <g>
          <rect width={W} height={H} fill="#fff" opacity="0.1" />
          <path d="M70 10 L40 90 L64 90 L36 170 L104 70 L78 70 L100 10 Z" fill="#fff6b0" stroke="#ffe066" strokeWidth="2" />
        </g>
      );
    case "rainbow":
      return (
        <g fill="none" strokeWidth="8" opacity="0.72">
          {["#e74c3c", "#f39c12", "#f1c40f", "#2ecc71", "#3498db", "#8e44ad"].map((c, i) => (
            <path key={c} d={`M${10 + i * 8} 300 A${140 - i * 8} ${140 - i * 8} 0 0 1 ${290 - i * 8} 300`} stroke={c} />
          ))}
        </g>
      );
    case "shooting":
      return (
        <g>
          <defs>
            <linearGradient id={`${u}tail`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="1" stopColor="#fffbe0" />
            </linearGradient>
          </defs>
          <path d="M120 40 L262 92 L258 100 Z" fill={`url(#${u}tail)`} />
          <circle cx="262" cy="96" r="4.5" fill="#fffbe0" />
          <path d="M20 120 L104 150 L102 155 Z" fill={`url(#${u}tail)`} opacity="0.7" />
        </g>
      );
    case "leaves":
      return (
        <g>
          {scatter(11, 20, 390).map((p, i) => (
            <path key={i} d="M0 -10 C8 -4 8 4 0 10 C-8 4 -8 -4 0 -10 Z" fill={["#e67e22", "#c0392b", "#d4a017", "#a0522d"][i % 4]} transform={`translate(${p.x} ${p.y}) rotate(${p.a}) scale(${p.s})`} opacity="0.92" />
          ))}
        </g>
      );
  }
}

// ───────────────────────── composition ─────────────────────────

function placed(sub: SubjectId, mod: ModId, ground: number | null, u: string): ReactNode {
  const air = AIR.has(sub) || ground === null || mod === "upside" || mod === "bubble";
  const inner = mod === "upside" ? <g transform="rotate(180 100 100)"><Subject id={sub} u={u} /></g> : <Subject id={sub} u={u} />;
  const g = ground ?? 330;
  const base = mod === "giant" ? 1.3 : mod === "tiny" ? 0.5 : mod === "bubble" ? 0.66 : 1;
  const at = (cx: number, s: number, flip = false) => {
    const lift = mod === "float" ? 70 : 0;
    const ty = air ? (mod === "bubble" ? 200 : 196 - (mod === "giant" ? 0 : 0)) - 100 * s : g - lift - 196 * s;
    const tx = cx - 100 * s;
    return (
      <g transform={`translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${s})`}>
        {flip ? <g transform="translate(200 0) scale(-1 1)">{inner}</g> : inner}
      </g>
    );
  };
  if (mod === "double") {
    return (
      <g>
        {at(88, 0.62)}
        {at(212, 0.62, true)}
      </g>
    );
  }
  return (
    <g>
      {mod === "float" && !air && <ellipse cx="150" cy={g} rx={62 * base} ry="8" fill="#000" opacity="0.22" />}
      {at(150, base)}
    </g>
  );
}

function CardArtInner({ id, grain = false }: { id: number; grain?: boolean }) {
  const raw = useId();
  const u = `ds${raw.replace(/[^a-zA-Z0-9]/g, "")}`;
  const c = cardOf(id);
  const ground = GROUND[c.bg];
  const g = ground ?? 330;
  const seed = id * 131 + 17;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="block h-full w-full" aria-hidden focusable="false">
      <defs>
        <radialGradient id={`${u}vig`} cx="50%" cy="46%" r="70%">
          <stop offset="0.62" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.42" />
        </radialGradient>
        <radialGradient id={`${u}aura`}>
          <stop offset="0" stopColor="#fff6c8" stopOpacity="0.85" />
          <stop offset="0.55" stopColor="#ffe9a0" stopOpacity="0.28" />
          <stop offset="1" stopColor="#ffe9a0" stopOpacity="0" />
        </radialGradient>
        {grain && (
          <filter id={`${u}grain`}>
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
        )}
      </defs>
      <Background bg={c.bg} u={u} seed={seed} />
      {c.extra && BEHIND.has(c.extra) && <Extra id={c.extra} seed={seed} ground={g} u={u} />}
      {c.mod === "glow" && <circle cx="150" cy={AIR.has(c.subject) || ground === null ? 196 : g - 100} r="130" fill={`url(#${u}aura)`} />}
      {c.mod === "bubble" && <circle cx="150" cy="200" r="98" fill="#bfe6ff" opacity="0.16" />}
      {placed(c.subject, c.mod, ground, u)}
      {c.mod === "bubble" && (
        <g>
          <circle cx="150" cy="200" r="98" fill="none" stroke="#ffffff" strokeWidth="3" opacity="0.75" />
          <path d="M92 150 C104 128 126 116 150 114" stroke="#ffffff" strokeWidth="7" fill="none" strokeLinecap="round" opacity="0.6" />
          <ellipse cx="150" cy="306" rx="52" ry="8" fill="#000" opacity="0.18" />
        </g>
      )}
      {c.extra && !BEHIND.has(c.extra) && <Extra id={c.extra} seed={seed} ground={g} u={u} />}
      <rect width={W} height={H} fill={`url(#${u}vig)`} />
      {grain && <rect width={W} height={H} filter={`url(#${u}grain)`} opacity="0.09" />}
    </svg>
  );
}

/** One dream card picture (fills its box; give the box a 3:4 aspect ratio). Memoised: boards re-render every clock tick. */
const CardArt = memo(CardArtInner);
export default CardArt;
