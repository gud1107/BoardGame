"use client";

import type { ReactNode } from "react";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import type { VrmModel } from "@/lib/character/avatar";
import { paintedTexture } from "@/games/shared/three/tableKit";

/** 주름 — 세로 명암 줄무늬 (치마·도포 자락이 원뿔이 아니라 천으로 보이게) */
const pleats = () =>
  paintedTexture("life-skit-pleats", 256, 64, (ctx, w, h) => {
    for (let x = 0; x < w; x++) {
      const v = 0.78 + 0.22 * Math.pow(Math.abs(Math.sin((x / w) * Math.PI * 14)), 0.6);
      ctx.fillStyle = 'rgb(' + Math.round(255 * v) + ',' + Math.round(255 * v) + ',' + Math.round(255 * v) + ')';
      ctx.fillRect(x, 0, 1, h);
    }
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "rgba(255,255,255,0.12)");
    g.addColorStop(1, "rgba(0,0,0,0.18)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });

/**
 * 인생 상황극 — 신분에 맞는 옷차림과 화장.
 *
 * 두 겹으로 입힌다:
 *  1. 룩 덮어쓰기 — 같은 VRoid 가족 모델의 옷(정장 재킷·드레스·후드…)을 빌려 입히고 물들이고,
 *     얼굴 화장(섀도·라이너·블러셔·립·하이라이터)과 피부 톤을 배역에 맞춘다.
 *  2. 겉옷 — 조선 배역은 도포·곤룡포·치마저고리·삼베옷을, 현대 배역은 넥타이·사원증·앞치마 같은
 *     표식을 뼈에 붙여 겹쳐 입힌다(사실 모델이나 다른 가족 모델처럼 옷을 못 빌리는 몸에도 보이게).
 */

export type Outfit = { look: (l: PersonLook) => PersonLook; wear: (g: "f" | "m") => Partial<Record<VRMHumanBoneName, ReactNode>> };

const M = ({ c, r = 0.85, m = 0, e }: { c: string; r?: number; m?: number; e?: string }) => <meshStandardMaterial color={c} roughness={r} metalness={m} emissive={e ?? "#000"} emissiveIntensity={e ? 0.35 : 0} />;

/** 몸통을 감싸는 원통 (가슴 뼈 기준, 아래로 내려옴) */
function Tube({ top, bottom, rTop, rBottom, c, sx = 1.12, sz = 0.92, r, fold = false }: { top: number; bottom: number; rTop: number; rBottom: number; c: string; sx?: number; sz?: number; r?: number; fold?: boolean }) {
  const h = top - bottom;
  return (
    <mesh position={[0, (top + bottom) / 2, 0]} scale={[sx, 1, sz]} castShadow>
      <cylinderGeometry args={[rTop, rBottom, h, 28, 1, true]} />
      <meshStandardMaterial color={c} roughness={r ?? 0.9} side={2} map={fold ? pleats() : null} />
    </mesh>
  );
}

/** 팔에 끼우는 소매 (T자세에서 팔이 ±x로 뻗음: 왼팔 +x) */
function Sleeve({ side, len, r0, r1, c, from = 0 }: { side: 1 | -1; len: number; r0: number; r1: number; c: string; from?: number }) {
  return (
    <mesh position={[side * (from + len / 2), 0, 0]} rotation-z={(side * Math.PI) / 2} castShadow>
      <cylinderGeometry args={[r1, r0, len, 18, 1, true]} />
      <meshStandardMaterial color={c} roughness={0.9} side={2} />
    </mesh>
  );
}

function Belt({ y, r, c, sx = 1.12, sz = 0.92, w = 0.04 }: { y: number; r: number; c: string; sx?: number; sz?: number; w?: number }) {
  return (
    <mesh position={[0, y, 0]} scale={[sx, 1, sz]}>
      <cylinderGeometry args={[r, r, w, 28, 1, true]} />
      <meshStandardMaterial color={c} roughness={0.6} side={2} />
    </mesh>
  );
}

/* ───────────── 조선 ───────────── */

/** 남자 겉옷: 몸통(spine) + 아랫자락(hips) + 소매 */
function robe(o: { body: string; trim?: string; belt: string; long: number; sleeve: number; badge?: string; beltR?: number; gold?: boolean }): Partial<Record<VRMHumanBoneName, ReactNode>> {
  return {
    spine: (
      <group>
        <Tube top={0.42} bottom={-0.02} rTop={0.165} rBottom={0.155} c={o.body} />
        {o.trim && (
          // 깃 (V자 동정)
          <mesh position={[0, 0.36, 0.145]} rotation-z={Math.PI / 4}>
            <boxGeometry args={[0.11, 0.11, 0.01]} />
            <meshStandardMaterial color={o.trim} roughness={0.7} />
          </mesh>
        )}
        {o.badge && (
          // 흉배 / 보
          <mesh position={[0, 0.24, 0.158]}>
            <circleGeometry args={[0.07, 24]} />
            <meshStandardMaterial color={o.badge} roughness={0.35} metalness={o.gold ? 0.6 : 0} emissive={o.gold ? "#7a5200" : "#000"} emissiveIntensity={o.gold ? 0.4 : 0} />
          </mesh>
        )}
      </group>
    ),
    hips: (
      <group>
        <Tube top={0.06} bottom={-o.long} rTop={0.165} rBottom={0.16 + o.long * 0.16} c={o.body} fold />
        <Belt y={0.04} r={o.beltR ?? 0.168} c={o.belt} w={0.05} />
      </group>
    ),
    leftUpperArm: <Sleeve side={1} len={0.28} r0={0.055} r1={0.06 + o.sleeve * 0.3} c={o.body} />,
    rightUpperArm: <Sleeve side={-1} len={0.28} r0={0.055} r1={0.06 + o.sleeve * 0.3} c={o.body} />,
    leftLowerArm: <Sleeve side={1} len={0.2} r0={0.06 + o.sleeve * 0.3} r1={0.06 + o.sleeve} c={o.body} />,
    rightLowerArm: <Sleeve side={-1} len={0.2} r0={0.06 + o.sleeve * 0.3} r1={0.06 + o.sleeve} c={o.body} />,
  };
}

/** 여자: 짧은 저고리 + 가슴께부터 땅까지 퍼지는 치마 */
function hanbok(o: { jeogori: string; chima: string; goreum: string; sleeve?: string }): Partial<Record<VRMHumanBoneName, ReactNode>> {
  return {
    chest: (
      <group>
        <Tube top={0.28} bottom={0.08} rTop={0.16} rBottom={0.165} c={o.jeogori} />
        {/* 고름 */}
        <mesh position={[0.035, 0.12, 0.16]} rotation-z={0.15}>
          <boxGeometry args={[0.03, 0.17, 0.008]} />
          <meshStandardMaterial color={o.goreum} roughness={0.5} />
        </mesh>
        <mesh position={[-0.005, 0.12, 0.162]} rotation-z={-0.1}>
          <boxGeometry args={[0.026, 0.13, 0.008]} />
          <meshStandardMaterial color={o.goreum} roughness={0.5} />
        </mesh>
      </group>
    ),
    hips: (
      <group>
        <Tube top={0.34} bottom={0.0} rTop={0.165} rBottom={0.2} c={o.chima} r={0.75} />
        <Tube top={0.0} bottom={-0.9} rTop={0.2} rBottom={0.36} c={o.chima} r={0.75} fold />
      </group>
    ),
    leftUpperArm: <Sleeve side={1} len={0.28} r0={0.055} r1={0.058} c={o.sleeve ?? o.jeogori} />,
    rightUpperArm: <Sleeve side={-1} len={0.28} r0={0.055} r1={0.058} c={o.sleeve ?? o.jeogori} />,
    leftLowerArm: <Sleeve side={1} len={0.2} r0={0.052} r1={0.05} c={o.sleeve ?? o.jeogori} />,
    rightLowerArm: <Sleeve side={-1} len={0.2} r0={0.052} r1={0.05} c={o.sleeve ?? o.jeogori} />,
  };
}

/* ───────────── 현대 표식 ───────────── */

function Tie({ c, pin }: { c: string; pin?: boolean }) {
  return (
    <group position={[0, 0.3, 0.135]} rotation-x={-0.12}>
      <mesh position={[0, 0.02, 0]}>
        <boxGeometry args={[0.03, 0.025, 0.012]} />
        <M c={c} r={0.5} />
      </mesh>
      <mesh position={[0, -0.09, 0.004]}>
        <boxGeometry args={[0.04, 0.2, 0.008]} />
        <M c={c} r={0.5} />
      </mesh>
      {pin && (
        <mesh position={[0, -0.07, 0.01]}>
          <boxGeometry args={[0.05, 0.008, 0.006]} />
          <M c="#e2b33c" r={0.2} m={0.9} />
        </mesh>
      )}
    </group>
  );
}

function Lanyard({ c }: { c: string }) {
  return (
    <group position={[0, 0.2, 0.14]}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.045, 0.08, 0]} rotation-z={s * 0.35}>
          <boxGeometry args={[0.012, 0.2, 0.004]} />
          <M c={c} r={0.6} />
        </mesh>
      ))}
      <mesh position={[0, -0.05, 0.006]}>
        <boxGeometry args={[0.07, 0.095, 0.006]} />
        <M c="#f4f6fa" r={0.4} />
      </mesh>
      <mesh position={[0, -0.035, 0.0105]}>
        <boxGeometry args={[0.03, 0.035, 0.001]} />
        <M c="#7a8aa6" r={0.6} />
      </mesh>
    </group>
  );
}

function Apron({ c }: { c: string }) {
  return (
    <>
      <mesh position={[0, 0.2, 0.15]}>
        <boxGeometry args={[0.2, 0.2, 0.006]} />
        <M c={c} r={0.95} />
      </mesh>
      <mesh position={[0, 0.27, 0.152]}>
        <boxGeometry args={[0.08, 0.02, 0.004]} />
        <M c="#ffffff" r={0.9} />
      </mesh>
    </>
  );
}
function ApronSkirt({ c }: { c: string }) {
  return (
    <mesh position={[0, -0.14, 0.15]} rotation-x={0.05}>
      <boxGeometry args={[0.3, 0.36, 0.006]} />
      <M c={c} r={0.95} />
    </mesh>
  );
}

function Sparkles({ c }: { c: string }) {
  // 무대 의상 어깨 장식 (스팽글)
  return (
    <>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.15, 0.4, 0]}>
          {Array.from({ length: 6 }, (_, i) => (
            <mesh key={i} position={[s * (i % 3) * 0.025, Math.floor(i / 3) * -0.025, 0.04 - (i % 3) * 0.02]}>
              <octahedronGeometry args={[0.014, 0]} />
              <meshStandardMaterial color={c} roughness={0.15} metalness={0.9} emissive={c} emissiveIntensity={0.45} />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}

/* ───────────── 배역별 ───────────── */

/** 같은 가족 모델 중 이 성별의 몸에 맞는 옷 (남: 교복 재킷/후드, 여: …) */
const borrow = (l: PersonLook, f: VrmModel | undefined, m: VrmModel | undefined): Partial<PersonLook> => {
  const from = l.gender === "f" ? f : m;
  return from ? { outfitFrom: from } : {};
};

const KEEP_FACE: Partial<PersonLook> = { mark: "none", glow: false };

export const ROLE_OUTFIT: Record<string, Outfit> = {
  nobi: {
    // 볕에 그을린 피부, 화장기 없음, 주근깨. 삼베 바지저고리.
    look: (l) => ({ ...l, ...KEEP_FACE, skin: l.gender === "f" ? "#d7a57f" : "#c8936b", mark: "freckles", blush: undefined, shadow: undefined, liner: "none", lip: "#b98478", lipStyle: "blur", hat: "none" }),
    wear: (g) =>
      g === "f"
        ? hanbok({ jeogori: "#d9ccb0", chima: "#a99c82", goreum: "#8a7c62" })
        : robe({ body: "#cdbf9f", belt: "#6b5236", long: 0.28, sleeve: 0.01, trim: "#e9e0cc", beltR: 0.17 }),
  },
  yangban: {
    // 단정한 선비 — 옥색 도포, 세조대. 여자는 쪽빛 치마 + 연노랑 저고리 + 자주 고름.
    look: (l) => ({ ...l, ...KEEP_FACE, blush: l.gender === "f" ? "#f0a6a6" : undefined, blushStyle: "side", shadow: l.gender === "f" ? "#c9a58e" : undefined, shadowStyle: "soft", lip: l.gender === "f" ? "#c9485b" : "#b87d74", lipStyle: "blur", hat: "none" }),
    wear: (g) => (g === "f" ? hanbok({ jeogori: "#f6e7b0", chima: "#2f4f8f", goreum: "#7a1f4a" }) : robe({ body: "#d7ebe6", belt: "#c0392b", long: 0.72, sleeve: 0.06, trim: "#ffffff" })),
  },
  king: {
    // 곤룡포 — 붉은 비단, 금빛 보, 옥대. 위엄 있는 화장(또렷한 눈썹 대신 진한 섀도 살짝).
    look: (l) => ({ ...l, ...KEEP_FACE, blush: undefined, shadow: "#7a5a4a", shadowStyle: "soft", liner: "none", lip: "#9e4b44", lipStyle: "blur", glow: true, hat: "none" }),
    wear: () => robe({ body: "#b3261f", belt: "#1b1b22", long: 0.74, sleeve: 0.05, badge: "#e2b33c", gold: true, beltR: 0.19 }),
  },
  chaebol: {
    // 맞춤 정장, 버건디 타이 + 금 타이핀. 피부는 윤광, 정돈된 화장.
    look: (l) => ({ ...l, ...KEEP_FACE, ...borrow(l, "vroid-shino", "vroid-fumiriya"), outfitDye: true, coat: "#1d2540", shirt: "#f4f4f6", shadow: l.gender === "f" ? "#a8786a" : undefined, shadowStyle: "gradient", liner: l.gender === "f" ? "wing" : "none", blush: l.gender === "f" ? "#e79a8f" : undefined, blushStyle: "side", lip: l.gender === "f" ? "#a3263a" : "#b27f76", lipStyle: l.gender === "f" ? "full" : "blur", glow: true }),
    wear: (g) => ({ chest: <Tie c={g === "f" ? "#e2b33c" : "#7a1f2b"} pin={g === "m"} /> }),
  },
  dirt: {
    // 회색 후드, 피곤한 눈가, 반창고. 화장 없음.
    look: (l) => ({ ...l, ...KEEP_FACE, ...borrow(l, "ps-female", "vroid-hair-m"), outfitDye: true, coat: "#6b7280", shirt: "#4b5563", mark: "bandage", shadow: "#8c7c86", shadowStyle: "soft", blush: undefined, liner: "none", lip: "#b88a80", lipStyle: "blur" }),
    wear: () => ({}),
  },
  worker: {
    // 회색 양복 + 남색 타이 + 사원증. 다크서클 살짝.
    look: (l) => ({ ...l, ...KEEP_FACE, ...borrow(l, "vroid-shino", "vroid-fumiriya"), outfitDye: true, coat: "#4b5563", shirt: "#e9eef5", shadow: "#94868e", shadowStyle: "soft", liner: "none", blush: l.gender === "f" ? "#e7a7a0" : undefined, lip: l.gender === "f" ? "#c2665f" : "#b58a80", lipStyle: "blur" }),
    wear: (g) => ({ chest: g === "f" ? <Lanyard c="#2f6fd6" /> : (
      <>
        <Tie c="#2b4a7a" />
        <Lanyard c="#2f6fd6" />
      </>
    ) }),
  },
  ceo: {
    // 검은 재킷, 타이 없음(스타트업 대표), 또렷한 아이라인.
    look: (l) => ({ ...l, ...KEEP_FACE, ...borrow(l, "vroid-d-darkness", "vroid-fumiriya"), outfitDye: true, coat: "#15171c", shirt: "#f2f2f2", liner: "wing", shadow: l.gender === "f" ? "#6c5a5a" : undefined, shadowStyle: "smoky", blush: undefined, lip: l.gender === "f" ? "#9c3b3b" : "#b07a72", lipStyle: l.gender === "f" ? "full" : "blur", glow: true }),
    wear: () => ({}),
  },
  "parent-son": {
    look: (l) => ({ ...l, ...KEEP_FACE, ...borrow(l, "vroid-e", "vroid-hair-m"), outfitDye: true, coat: "#c9b79c", shirt: "#efe6d8", blush: undefined, shadow: "#9a8a8f", shadowStyle: "soft", liner: "none", lip: "#c08479", lipStyle: "blur" }),
    wear: () => ({ chest: <Apron c="#8fbfa0" />, hips: <ApronSkirt c="#8fbfa0" /> }),
  },
  "parent-daughter": {
    look: (l) => ({ ...l, ...KEEP_FACE, ...borrow(l, "vroid-e", "vroid-hair-m"), outfitDye: true, coat: "#d9c3c8", shirt: "#f5ecee", blush: undefined, shadow: "#9a8a8f", shadowStyle: "soft", liner: "none", lip: "#c08479", lipStyle: "blur" }),
    wear: () => ({ chest: <Apron c="#f2b8c6" />, hips: <ApronSkirt c="#f2b8c6" /> }),
  },
  idol: {
    // 무대 메이크업 — 글리터 섀도, 날렵한 라이너, 컬러 렌즈, 별 스티커, 광택 립. 반짝이 무대 의상.
    look: (l) => ({
      ...l,
      ...borrow(l, "vroid-g", "vroid-fumiriya"),
      outfitDye: l.gender === "m",
      coat: "#f1eefc",
      shadow: "#e07ab8",
      shadowStyle: "glitter",
      liner: "wing",
      blush: "#ff8fb1",
      blushStyle: "apple",
      lip: "#e0245e",
      lipStyle: "gloss",
      iris: "#8a6bff",
      mark: "star",
      glow: true,
    }),
    wear: () => ({ chest: <Sparkles c="#ffd6f2" /> }),
  },
};

/** 조선 단역(마님·도련님·대감·사또…) — 남자는 도포, 여자는 치마저고리. 시드로 색만 바꾼다. */
export function npcJoseonWear(g: "f" | "m", seed: number): Partial<Record<VRMHumanBoneName, ReactNode>> {
  if (g === "f") {
    const set = [
      { jeogori: "#f3d9e4", chima: "#8a1f3d", goreum: "#5a1029" },
      { jeogori: "#e8f0d6", chima: "#4a2f6b", goreum: "#c0392b" },
      { jeogori: "#fbf3e1", chima: "#1f5f5a", goreum: "#7a1f4a" },
    ][seed % 3];
    return hanbok(set);
  }
  const body = ["#e7e3d8", "#c9d6e3", "#d8cfe6"][seed % 3];
  return robe({ body, belt: ["#2b4a7a", "#7a1f2b", "#3a3a3a"][seed % 3], long: 0.7, sleeve: 0.06, trim: "#ffffff" });
}

/** 현대 단역 — 같은 세트 분위기에 맞춰 단정하게 (남: 재킷, 여: 원피스) */
export function npcModernLook(l: PersonLook, seed: number): PersonLook {
  // 반팔·반바지 기본 몸 대신: 여자는 원피스, 남자는 재킷+넥타이 몸으로 (단역이라 얼굴은 바뀌어도 된다)
  if (l.gender === "f") return { ...l, model: "vroid-e", outfitDye: false };
  const coats = ["#2d3748", "#5b4636", "#3b4a5f", "#4a4f57"];
  return { ...l, model: "vroid-fumiriya", outfitDye: true, coat: coats[seed % coats.length], shirt: "#f1f1f1" };
}
