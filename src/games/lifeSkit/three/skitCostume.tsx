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

function Belt({ y, r, c, sx = 1.12, sz = 0.92, w = 0.04 }: { y: number; r: number; c: string; sx?: number; sz?: number; w?: number }) {
  return (
    <mesh position={[0, y, 0]} scale={[sx, 1, sz]}>
      <cylinderGeometry args={[r, r, w, 28, 1, true]} />
      <meshStandardMaterial color={c} roughness={0.6} side={2} />
    </mesh>
  );
}

/* ───────────── 조선 ───────────── */

/**
 * 조선 옷차림 — 몸통에 원통을 덧씌우면 모델 옷이 비치고 상자처럼 보여서, 윗몸은 모델 자기 옷(긴소매
 * 재킷/원피스)을 배역 색으로 물들이고(`joseonLook`) 허리 아래 자락만 몸에 붙게 한 겹 더한다.
 * 신분은 소품으로 읽히게: 임금은 금빛 보(흉배)와 옥대, 양반은 붉은 세조대, 노비는 새끼줄 띠.
 */
export function joseonLook(l: PersonLook, color: string): PersonLook {
  return l.gender === "f"
    ? { ...l, model: "vroid-e", hairFrom: "vroid-shino", hairDye: true, hair: "#17110e", outfitDye: true, coat: color, outfitFrom: undefined, shoesFrom: undefined }
    : { ...l, model: "vroid-hair-m", hairFrom: undefined, hairDye: true, hair: "#14100e", outfitDye: true, coat: color, outfitFrom: undefined, shoesFrom: undefined, glasses: false };
}

/** 남자: 허리띠 + 무릎 아래까지 내려오는 자락 (+ 가슴 보) */
function robe(o: { body: string; belt: string; long: number; badge?: string; gold?: boolean; beltW?: number }): Partial<Record<VRMHumanBoneName, ReactNode>> {
  return {
    ...(o.badge
      ? {
          chest: (
            // 흉배 / 보 — 가슴에 붙은 둥근 금빛 수
            <group position={[0, 0.07, 0.118]} rotation-x={-0.12}>
              <mesh>
                <circleGeometry args={[0.062, 28]} />
                <meshStandardMaterial color={o.badge} roughness={0.35} metalness={o.gold ? 0.6 : 0} emissive={o.gold ? "#7a5200" : "#000"} emissiveIntensity={o.gold ? 0.4 : 0} />
              </mesh>
              <mesh position={[0, 0, 0.002]}>
                <ringGeometry args={[0.03, 0.04, 28]} />
                <meshStandardMaterial color="#8a1a14" roughness={0.5} />
              </mesh>
            </group>
          ),
        }
      : {}),
    hips: (
      <group>
        <Tube top={0.03} bottom={-o.long} rTop={0.13} rBottom={0.13 + o.long * 0.17} c={o.body} sx={1.18} sz={0.95} fold />
        <Belt y={-0.13} r={0.162} c={o.belt} sx={1.18} sz={0.98} w={o.beltW ?? 0.04} />
      </group>
    ),
  };
}

/** 여자: 물들인 원피스 위에 고름, 무릎 아래로 땅까지 퍼지는 치맛자락 */
function hanbok(o: { chima: string; goreum: string }): Partial<Record<VRMHumanBoneName, ReactNode>> {
  return {
    chest: (
      <group position={[0, 0.05, 0.11]}>
        <mesh position={[0.03, 0, 0]} rotation-z={0.15}>
          <boxGeometry args={[0.028, 0.15, 0.006]} />
          <meshStandardMaterial color={o.goreum} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.005, 0.003]} rotation-z={-0.1}>
          <boxGeometry args={[0.024, 0.12, 0.006]} />
          <meshStandardMaterial color={o.goreum} roughness={0.5} />
        </mesh>
      </group>
    ),
    hips: <Tube top={0.02} bottom={-0.86} rTop={0.135} rBottom={0.3} c={o.chima} sx={1.15} sz={1} r={0.75} fold />,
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
    look: (l) => ({ ...joseonLook(l, l.gender === "f" ? "#d9ccb0" : "#cdbf9f"), ...KEEP_FACE, skin: l.gender === "f" ? "#d7a57f" : "#c8936b", mark: "freckles", blush: undefined, shadow: undefined, liner: "none", lip: "#b98478", lipStyle: "blur", hat: "none" }),
    wear: (g) =>
      g === "f"
        ? hanbok({ chima: "#a99c82", goreum: "#8a7c62" })
        : robe({ body: "#cdbf9f", belt: "#6b5236", long: 0.22, beltW: 0.03 }),
  },
  yangban: {
    // 단정한 선비 — 옥색 도포, 세조대. 여자는 쪽빛 치마 + 연노랑 저고리 + 자주 고름.
    look: (l) => ({ ...joseonLook(l, l.gender === "f" ? "#f6e7b0" : "#d7ebe6"), ...KEEP_FACE, blush: l.gender === "f" ? "#f0a6a6" : undefined, blushStyle: "side", shadow: l.gender === "f" ? "#c9a58e" : undefined, shadowStyle: "soft", lip: l.gender === "f" ? "#c9485b" : "#b87d74", lipStyle: "blur", hat: "none" }),
    wear: (g) => (g === "f" ? hanbok({ chima: "#2f4f8f", goreum: "#7a1f4a" }) : robe({ body: "#d7ebe6", belt: "#c0392b", long: 0.78, beltW: 0.025 })),
  },
  king: {
    // 곤룡포 — 붉은 비단, 금빛 보, 옥대. 위엄 있는 화장(또렷한 눈썹 대신 진한 섀도 살짝).
    look: (l) => ({ ...joseonLook(l, "#b3261f"), ...KEEP_FACE, blush: undefined, shadow: "#7a5a4a", shadowStyle: "soft", liner: "none", lip: "#9e4b44", lipStyle: "blur", glow: true, hat: "none" }),
    wear: () => robe({ body: "#b3261f", belt: "#1b1b22", long: 0.8, badge: "#e2b33c", gold: true, beltW: 0.05 }),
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

const NPC_HANBOK = [
  { jeogori: "#f3d9e4", chima: "#8a1f3d", goreum: "#5a1029" },
  { jeogori: "#e8f0d6", chima: "#4a2f6b", goreum: "#c0392b" },
  { jeogori: "#fbf3e1", chima: "#1f5f5a", goreum: "#7a1f4a" },
];
const NPC_DOPO = (["#e7e3d8", "#c9d6e3", "#d8cfe6"] as const).map((body, i) => ({ body, belt: ["#2b4a7a", "#7a1f2b", "#3a3a3a"][i] }));

/** 조선 단역(마님·도련님·대감·사또…) — 여자는 저고리 색으로 물들인 원피스 + 치맛자락, 남자는 도포. 시드로 색만 바꾼다. */
export function npcJoseonLook(l: PersonLook, seed: number): PersonLook {
  return joseonLook(l, l.gender === "f" ? NPC_HANBOK[seed % 3].jeogori : NPC_DOPO[seed % 3].body);
}
export function npcJoseonWear(g: "f" | "m", seed: number): Partial<Record<VRMHumanBoneName, ReactNode>> {
  if (g === "f") return hanbok(NPC_HANBOK[seed % 3]);
  return robe({ ...NPC_DOPO[seed % 3], long: 0.78, beltW: 0.025 });
}

/** 현대 단역 — 같은 세트 분위기에 맞춰 단정하게 (남: 재킷, 여: 원피스) */
export function npcModernLook(l: PersonLook, seed: number): PersonLook {
  // 반팔·반바지 기본 몸 대신: 여자는 원피스, 남자는 재킷+넥타이 몸으로 (단역이라 얼굴은 바뀌어도 된다)
  if (l.gender === "f") return { ...l, model: "vroid-e", outfitDye: false };
  const coats = ["#2d3748", "#5b4636", "#3b4a5f", "#4a4f57"];
  return { ...l, model: "vroid-fumiriya", outfitDye: true, coat: coats[seed % coats.length], shirt: "#f1f1f1" };
}
