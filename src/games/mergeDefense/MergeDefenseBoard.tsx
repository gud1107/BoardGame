"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import SeatName from "@/games/shared/bot/SeatName";
import { useFitToWindowBottom, useFullscreenGrowWidth, useWideFullscreen } from "@/components/common/useWideFullscreen";
import {
  BOARD_H,
  BOARD_W,
  GRADE_COLORS,
  GRADE_NAMES,
  boardLimit,
  MAX_GRADE,
  MAX_UPGRADE,
  PREP_TICKS,
  SEND_EVERY,
  TICK_MS,
  TICKS_PER_SEC,
  UNIT_KINDS,
  UNITS,
  WAVE_TICKS,
  canMerge,
  GAMBLE_COST,
  GAMBLE_ODDS,
  MAPS,
  sanitizeMap,
  sanitizeDifficulty,
  selectMap,
  slotAtPoint,
  fieldLoad,
  isBossWave,
  mergePairs,
  pathPoint,
  slotCenter,
  summonCost,
  wakeCost,
  BRACE_MAX,
  braceCost,
  FOCUS_MAX,
  focusCost,
  critStats,
  stunTicks,
  upgradeCost,
  killGold,
  COMBO,
  MINION_CAP,
  HIRE_KINDS,
  HIRES,
  hireCost,
  sendCost,
  SKILLS,
  SKILL_IDS,
  unitSkills,
  type SkillId,
  type UnitKind,
  SEND_INCOME,
  unitRange,
  AUTO_PARTS,
  AUTO_UPGRADE_MIN_GOLD,
  AUTO_GAMBLE_SAVE,
  type AutoPart,
  DAMAGE_TYPE_LABEL,
  MOB_INFO,
  sellValue,
  waveComposition,
  defenceProfile,
  type MobKind,
  unitDamage,
  unitInterval,
  type Action,
  type Board,
  type Mob,
  type Unit,
  type MergeDefenseState,
  type SeatIndex,
} from "./engine";
import { coverageFor, drawBoard, drawBoardOverlay3D, drawFx, SEAT_COLORS, type BoardProj, type Fx } from "./render";
import type { DefenseScene } from "./three/defenseScene";
import { webglAvailable } from "../chess/three/webgl";
import { SKILL_FX_MS } from "./skillFx";
import * as audio from "./mergeDefenseAudio";
import RulebookModal from "./RulebookModal";
import MapIntro from "./MapIntro";
import GemGuide from "./GemGuide";
import EventLog, { TowerName, type LogEntry } from "./EventLog";
import { AugmentChips, AugmentPicker } from "./AugmentPicker";
import AugmentBook from "./AugmentBook";
import { augmentPreview, type AugPreview } from "./augmentPreview";
import { AUGMENTS, AUG_TIER_INFO, augTotals } from "./augments";
import { AUTO_DEFAULT, AUTO_PRESET_NAME_MAX, autoPresetLink, describeAutoConfig, sameAutoConfig, upsertAutoPreset, type AutoConfig, type AutoPreset } from "./autoSettings";
import SuiteSoundHud from "@/components/audio/SuiteSoundHud";
import { useSuiteBgm } from "@/lib/audio/useProceduralSuite";
import { getMergeDefenseBgm } from "./mergeDefenseBgm";

interface Props {
  state: MergeDefenseState;
  mySeat: SeatIndex;
  names: Record<SeatIndex, string>;
  onAction: (action: Action) => void;
  /** 🤖 자동: the bot plays my board (driven by the game component). */
  autoPlay?: boolean;
  onToggleAuto?: () => void;
  /** What 자동 may do + its conditions, and the player's saved presets. */
  autoConfig?: AutoConfig;
  onAutoConfig?: (c: AutoConfig) => void;
  autoPresets?: AutoPreset[];
  onAutoPresets?: (list: AutoPreset[]) => void;
  /** 자동 switches itself on at each match start. */
  autoOnStart?: boolean;
  onAutoOnStart?: (on: boolean) => void;
  /** The room picked 🎲 — the intro card spins before landing on the map. */
  randomMap?: boolean;
  /** My best wave on this match's map/mode/difficulty, for the intro card. */
  mapBest?: number;
}

const AUTO_PART_LABEL: Record<AutoPart, string> = {
  build: "🎲 소환·💎 도박 (도박 자리 없으면 일반 유닛 판매)",
  merge: "🔀 합성",
  upgrade: "⬆️ 강화·집중·결속·기절 해제",
  move: "↔️ 좋은 칸으로 옮기기",
  attack: "⚔️ 보내기·몬스터 구매",
};

interface Banner {
  key: number;
  text: string;
  sub?: string;
  tone: "wave" | "boss" | "danger" | "good";
}

const MAX_FX = 320;
/** 타격감: damage numbers for one mob are grouped over this window. */
const DMG_NUMBER_MS = 280;
/** Per-viewer 타격감 toggles (remembered in localStorage). */
interface FxPrefs {
  shake: boolean;
  numbers: boolean;
  hitstop: boolean;
  slowmo: boolean;
  skills: boolean;
}
const FX_PREFS_KEY = "merge-defense:fx";
const FX_DEFAULT: FxPrefs = { shake: true, numbers: true, hitstop: true, slowmo: true, skills: true };
/** Always-on skill accents replay at most this often per tower (procs are never throttled). */
const PASSIVE_SKILL_FX_GAP_MS = 380;
/** Which always-on skills show an accent for a shot of `kind` at `grade` (pts = hit positions). */
function passiveSkillFx(kind: UnitKind, grade: number, pts: number[]): SkillId[] {
  const out: SkillId[] = [];
  if (kind === "archer") {
    if (grade >= 2) out.push("bleed");
    if (grade >= 3) out.push("weakspot");
  } else if (kind === "mage") {
    if (grade >= 2) out.push("gravity");
    if (grade >= 3) out.push("burn");
  } else if (kind === "frost") {
    if (grade >= 2 && grade < 4 && pts.length > 2) out.push("shards");
    if (grade >= 4) out.push("blizzard");
  } else if (kind === "thunder") {
    if (grade >= 4) out.push("overload");
  } else if (kind === "poison") {
    if (grade >= 3 && pts.length > 2) out.push("plague");
    if (grade >= 4) out.push("corrode");
  } else if (kind === "cannon") {
    out.push("shrapnel");
    if (grade >= 2) out.push("apshell");
  } else if (kind === "holy") {
    if (grade >= 2 && pts.length > 2) out.push("radiance");
  } else if (kind === "liberty") {
    out.push("torchlight");
  } else if (kind === "thinker") {
    if (grade >= 2) out.push("insight");
  }
  return out;
}
/** Screen shake for the big procs. */
const SKILL_SHAKE: Partial<Record<SkillId, [number, number]>> = {
  execute: [2.6, 170],
  shockwave: [2, 150],
  freeze: [1.2, 110],
  shock: [1.4, 120],
  concuss: [2.4, 160],
  freedom: [2.2, 160],
  epiphany: [2.6, 170],
  chainblast: [3, 200],
  judgment: [2, 160],
  tornado: [1.8, 220],
};
/** Procs worth a callout on an opponent's minimap (so you feel them getting strong). */
const MINI_CALLOUT: ReadonlySet<SkillId> = new Set(["execute", "freeze", "shock", "shockwave", "concuss", "chainblast", "judgment", "tornado", "amplify", "freedom", "epiphany"]);
/** Slow motion: playback rate and peak zoom; each trigger sets its own length and tint. */
const SLOWMO = { rate: 0.25, zoom: 0.14 };
/** Crit combo callout (the chain itself is counted by the engine); shown from COMBO_MIN. */
const COMBO_GAP_MS = COMBO.gapTicks * TICK_MS;
const COMBO_MIN = 4;
function loadFxPrefs(): FxPrefs {
  try {
    const v = JSON.parse(window.localStorage.getItem(FX_PREFS_KEY) ?? "null");
    return v && typeof v === "object" ? { ...FX_DEFAULT, ...v } : FX_DEFAULT;
  } catch {
    return FX_DEFAULT;
  }
}
const fmtDmg = (v: number) => (v >= 10000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`);
/** Gold gains this close together stack into one "+N" pop. */
const GOLD_POP_MERGE_MS = 700;
/** Ring + gentle pulse on an action button that can be pressed right now. */
const READY_RING = "ring-2 ring-white/80 ring-offset-1 ring-offset-transparent motion-safe:animate-[md-ready_1.4s_ease-in-out_infinite] light:ring-slate-900/60";
const GUIDE_KEY = "merge-defense:guide";
/**
 * 🧭 guide: a number = "자동" — shown through the prep and that many opening
 * waves, then it hides itself. The button cycles 자동 2 → 3 → 5 → ON → OFF.
 */
type GuideMode = 2 | 3 | 5 | "on" | "off";
const GUIDE_CYCLE: GuideMode[] = [2, 3, 5, "on", "off"];
const GUIDE_DEFAULT: GuideMode = 3;
function guideVisible(mode: GuideMode, wave: number): boolean {
  return mode === "on" || (typeof mode === "number" && wave <= mode);
}
/** Attack range the guide assumes for a new build (grade-1 average). */
const BUILD_RANGE = 140;
const SKILL_COLOR: Record<SkillId, string> = {
  torchlight: "#fb923c",
  beacon: "#fdba74",
  liberate: "#5eead4",
  freedom: "#2dd4bf",
  ponder: "#fde68a",
  insight: "#e7e5e4",
  epiphany: "#fde047",
  wisdom: "#fbbf24",
  shrapnel: "#a8a29e",
  apshell: "#e7e5e4",
  concuss: "#fb923c",
  chainblast: "#facc15",
  tithe: "#fde047",
  radiance: "#fef08a",
  judgment: "#fbbf24",
  sanctuary: "#fde68a",
  gust: "#ccfbf1",
  whirl: "#99f6e4",
  tornado: "#5eead4",
  gale: "#2dd4bf",
  rapid: "#fdba74",
  bleed: "#dc2626",
  amplify: "#a78bfa",
  gravity: "#818cf8",
  chill: "#bae6fd",
  shards: "#67e8f9",
  static: "#fef08a",
  conduct: "#fde68a",
  linger: "#86efac",
  weaken: "#bbf7d0",
  weakspot: "#fb923c",
  execute: "#f43f5e",
  burn: "#f97316",
  shockwave: "#c4b5fd",
  freeze: "#7dd3fc",
  blizzard: "#e0f2fe",
  shock: "#fde047",
  overload: "#facc15",
  plague: "#4ade80",
  corrode: "#a3e635",
};
const HIRE_FX_COLOR: Record<(typeof HIRE_KINDS)[number], string> = { swarm: "#f59e0b", wraith: "#818cf8", golem: "#a8a29e", warlord: "#dc2626" };
const MOB_SPARK: Record<string, string> = {
  boss: "#c084fc",
  elite: "#f87171",
  invader: "#f87171",
  fast: "#fcd34d",
  tank: "#cbd5e1",
  golem: "#a8a29e",
  wraith: "#a5b4fc",
  warlord: "#facc15",
};

interface GoldPop {
  key: number;
  amount: number;
  at: number;
  bonus: boolean;
}

function useCanvasSize(ref: React.RefObject<HTMLCanvasElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(el.clientWidth * dpr));
      const h = Math.max(1, Math.round(el.clientHeight * dpr));
      if (el.width !== w) el.width = w;
      if (el.height !== h) el.height = h;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
}

const slotAt = slotAtPoint;

/** Attack numbers for one unit on `board` (upgrades included): per hit, hits/s, reach, damage/s. */
function unitStats(u: Unit, board: Board) {
  const dmg = unitDamage(u, board);
  const perSec = TICKS_PER_SEC / unitInterval(u, board);
  return { dmg, perSec, range: unitRange(u, board), dps: dmg * perSec, type: DAMAGE_TYPE_LABEL[UNITS[u.kind].dmgType] };
}
const fmt1 = (v: number) => (v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1).replace(/\.0$/, ""));

/** The live monster under a tap on `board`'s road (bigger reach for bosses), or null. */
function mobAt(board: Board | undefined, x: number, y: number): Mob | null {
  let best: Mob | null = null;
  let bestD = Infinity;
  for (const m of board?.mobs ?? []) {
    if (m.hp <= 0) continue;
    const p = pathPoint(m.trav);
    const d = Math.hypot(p.x - x, p.y - y);
    const reach = m.kind === "boss" || m.kind === "warlord" || m.kind === "golem" ? 24 : 17;
    if (d <= reach && d < bestD) {
      best = m;
      bestD = d;
    }
  }
  return best;
}

type BoardView = "3d" | "2d";
const VIEW_KEY = "merge-defense:view";
/** 3D by default; 2D when WebGL is missing or the viewer picked it. */
function initialView(): BoardView {
  if (!webglAvailable()) return "2d";
  try {
    return window.localStorage.getItem(VIEW_KEY) === "2d" ? "2d" : "3d";
  } catch {
    return "3d";
  }
}
function initialQuality(): "high" | "low" {
  if (typeof window === "undefined") return "low";
  return window.innerWidth >= 768 && (navigator.hardwareConcurrency ?? 4) >= 4 ? "high" : "low";
}
/** Height (board units) at which a tap on the 3D board is read — pad tops, so towers stay tappable. */
const TAP_HEIGHT = 7;
/** Effects float at monster-body height over the 3D board. */
const FX_HEIGHT = 9;

const GAMBLE_ODDS_TEXT = GAMBLE_ODDS.map((o) => `${o.grade ? GRADE_NAMES[o.grade] : "꽝"} ${o.pct}%`).join(" · ");

export default function MergeDefenseBoard({ state, mySeat, names, onAction, autoPlay = false, onToggleAuto, autoConfig = AUTO_DEFAULT, onAutoConfig, autoPresets = [], onAutoPresets, autoOnStart = false, onAutoOnStart, randomMap = false, mapBest }: Props) {
  // Fortress Pulse BGM (mergeDefenseBgm.ts) — brass + taiko on boss waves.
  useSuiteBgm(getMergeDefenseBgm, state.phase === "playing", isBossWave(state.wave) ? 1 : 0);
  const { parts: autoParts, upgradeMinGold: autoUpgradeGold, gambleSave: autoGambleSave } = autoConfig;
  const onAutoParts = onAutoConfig && ((parts: AutoPart[]) => onAutoConfig({ ...autoConfig, parts }));
  const onAutoUpgradeGold = onAutoConfig && ((upgradeMinGold: number) => onAutoConfig({ ...autoConfig, upgradeMinGold }));
  const onAutoGambleSave = onAutoConfig && ((gambleSave: number) => onAutoConfig({ ...autoConfig, gambleSave }));
  const [presetName, setPresetName] = useState("");
  /** Name of the preset whose share link was just copied (brief ✓). */
  const [copiedPreset, setCopiedPreset] = useState<string | null>(null);
  // Geometry helpers read the active map — point them at this match's before anything draws.
  selectMap(state.map);
  const map = MAPS[sanitizeMap(state.map)];
  const mainRef = useRef<HTMLCanvasElement | null>(null);
  const miniRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const lastMiniRef = useRef(0);
  const stateRef = useRef(state);
  const stateAtRef = useRef(0);
  const fxRef = useRef<Fx[]>([]);
  const lastEventIdRef = useRef<number>(Math.max(0, ...state.events.map((e) => e.id)));
  const prevRef = useRef<MergeDefenseState>(state);

  const [rawSelected, setSelected] = useState<number | null>(null);
  const [rawBuildSlot, setBuildSlot] = useState<number | null>(null);
  const buildSlotRef = useRef<number | null>(null);
  const [rawTarget, setTarget] = useState<SeatIndex | null>(null);
  const aimRef = useRef<Record<number, number>>({});
  const selectedRef = useRef<number | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const dropTargetRef = useRef<number | null>(null);
  const dragFromRef = useRef<number | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  /** Every banner also lands here — on phones the side log is the only place they show. */
  const [eventLog, setEventLog] = useState<LogEntry[]>([]);
  const waveRef = useRef(state.wave);
  const lastBuzzRef = useRef(0);
  useEffect(() => {
    waveRef.current = state.wave;
  }, [state.wave]);
  const [rulebookOpen, setRulebookOpen] = useState(false);
  const [augBookOpen, setAugBookOpen] = useState(false);
  const bannerKey = useRef(0);
  const [goldPop, setGoldPop] = useState<GoldPop | null>(null);
  const bornAtRef = useRef<Record<number, { t: number; big: boolean }>>({});
  // 타격감 state (render-only): hit flashes, grouped damage numbers, tower recoil, screen shake.
  const hitsRef = useRef(new Map<number, number>());
  const dmgRef = useRef(new Map<number, { acc: number; shown: number; magic?: number }>());
  const firedRef = useRef<Record<number, number>>({});
  /** Last time each skill's name callout was shown (rate limit). */
  const skillCalloutRef = useRef<Partial<Record<SkillId, number>>>({});
  /** Last always-on skill accent per "slot:skill" (rate limit). */
  const passiveFxRef = useRef<Record<string, number>>({});
  /** Callouts drawn over each opponent's minimap (big procs, 영웅+ merges). */
  const miniFxRef = useRef<Record<number, Fx[]>>({});
  /** Last minimap callout per seat (rate limit so a strong board doesn't paint over itself). */
  const miniCalloutAtRef = useRef<Record<number, number>>({});

  /** "스킬 해금" callout when a merge / gamble lands on a skill grade (영웅·전설) or empowers them (신화). */
  function skillUnlockFx(unit: Unit | null | undefined, grade: number, c: { x: number; y: number }, t0: number) {
    if (!unit || unit.grade !== grade || grade < 2) return;
    const fresh = unitSkills(unit).filter((id) => SKILLS[id].grade === grade);
    const text = grade >= MAX_GRADE ? "✦ 스킬 강화!" : fresh.length ? `${SKILLS[fresh[0]].emoji} ${SKILLS[fresh[0]].name} 해금!` : null;
    if (text) fxRef.current.push({ type: "text", x: c.x, y: c.y - 40, text, color: "#f0abfc", t0, dur: 1300, size: 14 });
  }
  const shakeRef = useRef({ t0: 0, dur: 0, amp: 0 });
  /** Hit-stop: while performance.now() < until, the main board renders this frozen frame. */
  const hitStopRef = useRef<{ until: number; at: number; alpha: number; state: MergeDefenseState | null }>({ until: 0, at: 0, alpha: 0, state: null });
  const [fxPrefs, setFxPrefs] = useState<FxPrefs>(() => (typeof window === "undefined" ? FX_DEFAULT : loadFxPrefs()));
  const fxPrefsRef = useRef(fxPrefs);
  const [fxMenuOpen, setFxMenuOpen] = useState(false);
  const [autoMenuOpen, setAutoMenuOpen] = useState(false);
  /** Short "🤖 자동 켜짐/꺼짐" toast under the 자동 button — so the switch reads without color or sound. */
  const [autoToast, setAutoToast] = useState<{ on: boolean; key: number } | null>(null);
  const autoPlayRef = useRef(autoPlay);
  /** Tapped monster (info card) — by id, so it follows the monster until it dies. */
  const [selectedMobId, setSelectedMobId] = useState<number | null>(null);
  const selectedMobRef = useRef<number | null>(null);
  useEffect(() => {
    selectedMobRef.current = selectedMobId;
  }, [selectedMobId]);
  // 3D board (default) / classic 2D canvas. three.js loads only when 3D is shown.
  const [canWebgl, setCanWebgl] = useState(webglAvailable);
  const [view, setView] = useState<BoardView>(initialView);
  const [quality] = useState(initialQuality);
  const glRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<DefenseScene | null>(null);
  // Page fullscreen. The stacked column already runs past a 1080p screen at 640px, so on a
  // wide screen it splits into "HUD + board on the left | stats + shop on the right" and the
  // left side grows (or shrinks, down to 480px) until the board meets the window's bottom.
  // Elsewhere the 640px column just grows into any room left under it.
  const wideFs = useWideFullscreen();
  const growRef = useRef<HTMLDivElement | null>(null);
  useFullscreenGrowWidth(growRef, 640, wideFs ? 480 : 640);
  const sideRef = useFitToWindowBottom<HTMLDivElement>(wideFs);
  /** Latest board→screen map of the 3D view (null → the 2D board is drawn). */
  const projRef = useRef<BoardProj | null>(null);
  const toggleView = () => {
    const next: BoardView = view === "3d" ? "2d" : "3d";
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* not remembered */
    }
  };
  useEffect(() => {
    if (view !== "3d") return;
    let alive = true;
    import("./three/defenseScene")
      .then((m) => {
        if (!alive || !glRef.current) return;
        try {
          sceneRef.current = m.createDefenseScene(glRef.current, quality);
        } catch {
          // No usable WebGL context after all → classic board, button hidden.
          setCanWebgl(false);
          setView("2d");
        }
      })
      .catch(() => alive && setView("2d"));
    return () => {
      alive = false;
      sceneRef.current?.dispose();
      sceneRef.current = null;
      projRef.current = null;
    };
  }, [view, quality]);
  /** 판매 is two taps: the first arms it for this slot (button turns into "정말 판매?"). */
  const [sellArm, setSellArm] = useState<number | null>(null);
  // Only a board that mounts at the very start of a match plays the map intro (not a reconnect).
  const [introOn] = useState(() => state.tick < 2 * TICKS_PER_SEC);
  /** Slow motion: from `start` (real ms) for `ms` the main board replays `state` at SLOWMO.rate, zoomed on (x, y), edges tinted `tint`. */
  const slowRef = useRef<{ start: number; ms: number; state: MergeDefenseState | null; x: number; y: number; tint: string }>({
    start: 0,
    ms: 0,
    state: null,
    x: 0,
    y: 0,
    tint: "20,0,0",
  });
  /** Crit combo on my board: chain length, last crit time, when the count last rose. */
  const comboRef = useRef({ count: 0, last: 0, best: 0, settled: true });
  /** White flash that hides the snap back to live play after slow motion. */
  const flashRef = useRef(0);
  useEffect(() => {
    fxPrefsRef.current = fxPrefs;
    try {
      window.localStorage.setItem(FX_PREFS_KEY, JSON.stringify(fxPrefs));
    } catch {
      /* not remembered */
    }
  }, [fxPrefs]);
  const [guide, setGuide] = useState<GuideMode>(() => {
    try {
      const v = typeof window === "undefined" ? null : window.localStorage.getItem(GUIDE_KEY);
      return GUIDE_CYCLE.find((m) => String(m) === v) ?? GUIDE_DEFAULT;
    } catch {
      return GUIDE_DEFAULT;
    }
  });
  const guideRef = useRef(guide);
  useEffect(() => {
    guideRef.current = guide;
    try {
      window.localStorage.setItem(GUIDE_KEY, String(guide));
    } catch {
      /* storage blocked — guide just won't be remembered */
    }
  }, [guide]);
  const [hitVol, setHitVol] = useState(audio.getHitVolume);

  useCanvasSize(mainRef);

  const me = state.boards[mySeat];
  const firstAliveOther = state.boards.findIndex((b, i) => i !== mySeat && b.alive);
  const resolvedView = me.alive || firstAliveOther < 0 ? mySeat : firstAliveOther;
  const viewRef = useRef(resolvedView);
  useEffect(() => {
    viewRef.current = resolvedView;
  }, [resolvedView]);
  const others = state.boards.map((_, i) => i).filter((i) => i !== resolvedView);

  // A selection goes stale once that slot empties (merged away, etc.); a
  // build spot once something stands on it.
  const selected = rawSelected !== null && me.units[rawSelected] ? rawSelected : null;
  const buildSlot = rawBuildSlot !== null && !me.units[rawBuildSlot] ? rawBuildSlot : null;
  useEffect(() => {
    selectedRef.current = selected;
    buildSlotRef.current = buildSlot;
  }, [selected, buildSlot]);
  // 유닛 대결 target: the chosen opponent while alive, else the next living one.
  const nextAlive = (() => {
    for (let i = 1; i < state.playerCount; i++) {
      const seat = (mySeat + i) % state.playerCount;
      if (state.boards[seat].alive) return seat;
    }
    return null;
  })();
  const target = rawTarget !== null && rawTarget !== mySeat && state.boards[rawTarget]?.alive ? rawTarget : nextAlive;
  useEffect(() => {
    dropTargetRef.current = dropTarget;
  }, [dropTarget]);

  const selectedUnit = selected !== null ? me.units[selected] : null;

  function showBanner(b: Omit<Banner, "key">) {
    bannerKey.current += 1;
    const key = bannerKey.current;
    setBanner({ ...b, key });
    // Sound-off players still feel a boss coming: one short buzz on phones that support it.
    // (at most once per 8s — a boss wave's preview and arrival come ~5s apart).
    if (b.tone === "boss" && typeof navigator !== "undefined" && Date.now() - lastBuzzRef.current > 8000) {
      lastBuzzRef.current = Date.now();
      navigator.vibrate?.([60, 40, 60]);
    }
    setEventLog((l) => [...l, { ...b, key, wave: waveRef.current }].slice(-40));
  }

  // New state → spawn FX + sounds from what changed.
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = state;
    stateRef.current = state;
    stateAtRef.current = performance.now();
    const now = performance.now();
    const view = viewRef.current;
    const fx = fxRef.current;
    const board = state.boards[view];
    const prevBoard = prev.boards[view];
    const audible = typeof document !== "undefined" && document.visibilityState === "visible";

    // Gold earned (kills, wave bonus) — positive deltas only; spending isn't highlighted.
    const gained = Math.floor(state.boards[mySeat].gold) - Math.floor(prev.boards[mySeat]?.gold ?? 0);
    if (gained > 0 && state.tick !== prev.tick) {
      const bonus = state.events.some((e) => e.id > lastEventIdRef.current && e.type === "wave");
      setGoldPop((g) =>
        g && now - g.at < GOLD_POP_MERGE_MS && g.bonus === bonus
          ? { key: g.key, amount: g.amount + gained, at: now, bonus }
          : { key: (g?.key ?? 0) + 1, amount: gained, at: now, bonus },
      );
    }

    const shake = (amp: number, dur: number) => {
      if (!fxPrefsRef.current.shake) return;
      const cur = shakeRef.current;
      const left = cur.amp * Math.max(0, 1 - (now - cur.t0) / (cur.dur || 1));
      if (amp >= left) shakeRef.current = { t0: now, dur, amp };
    };

    if (state.tick !== prev.tick && board) {
      const crits = new Set(board.shots.filter((sh) => sh.crit && sh.target !== undefined).map((sh) => sh.target!));
      // Which damage type hit each mob this tick: its shot's type for a main target, else
      // (splash / chain) this tick's latest shot, else (no shots — poison ticks) magic.
      const hitType = new Map<number, "physical" | "magic">();
      for (const sh of board.shots) if (sh.target !== undefined) hitType.set(sh.target, UNITS[sh.kind].dmgType);
      const tickType = board.shots.length ? UNITS[board.shots[board.shots.length - 1].kind].dmgType : null;
      // Hits: every mob that lost HP since the last state flashes; damage is
      // pooled per mob and shown as a number at most every DMG_NUMBER_MS
      // (a critical hit flushes at once, in gold with a "!").
      if (prevBoard) {
        const before = new Map(prevBoard.mobs.map((m) => [m.id, m.hp]));
        for (const m of board.mobs) {
          const was = before.get(m.id);
          if (was === undefined || m.hp >= was) continue;
          const lost = was - Math.max(0, m.hp);
          hitsRef.current.set(m.id, now);
          const d = dmgRef.current.get(m.id) ?? { acc: 0, shown: 0, magic: 0 };
          d.acc += lost;
          const type = hitType.get(m.id) ?? tickType ?? "magic";
          if (type === "magic") d.magic = (d.magic ?? 0) + lost;
          const crit = crits.has(m.id);
          if ((crit || now - d.shown >= DMG_NUMBER_MS) && d.acc >= 1) {
            const p = pathPoint(m.trav);
            const big = d.acc >= m.maxHp * 0.2;
            if (fxPrefsRef.current.numbers && view === mySeat) {
              fx.push(
                crit
                  ? { type: "text", x: p.x + ((m.id * 7) % 11) - 5, y: p.y - 20, text: `${fmtDmg(d.acc)}!`, color: "#facc15", t0: now, dur: 800, size: big ? 17 : 14 }
                  : {
                      type: "text",
                      x: p.x + ((m.id * 7) % 11) - 5,
                      y: p.y - 16,
                      text: fmtDmg(d.acc),
                      // 물리 orange / 마법 violet (by most of the pooled damage); bigger chunks brighter.
                      color: (d.magic ?? 0) * 2 > d.acc ? (big ? "#c084fc" : "#e9d5ff") : big ? "#fb923c" : "#fed7aa",
                      t0: now,
                      dur: big ? 700 : 520,
                      size: big ? 13 : 9,
                    },
              );
            }
            d.acc = 0;
            d.magic = 0;
            d.shown = now;
          }
          dmgRef.current.set(m.id, d);
        }
        // Forget mobs that are long gone.
        if (dmgRef.current.size > 200) {
          const live = new Set(board.mobs.map((m) => m.id));
          for (const id of dmgRef.current.keys()) if (!live.has(id)) dmgRef.current.delete(id);
          for (const id of hitsRef.current.keys()) if (!live.has(id)) hitsRef.current.delete(id);
        }
      }
      for (const shot of board.shots) {
        if (shot.pts.length < 2) continue;
        const c = slotCenter(shot.slot);
        const from = { x: c.x, y: c.y + 6 + (shot.kind === "archer" ? -19 : 0) };
        aimRef.current[shot.slot] = Math.atan2(shot.pts[1] - from.y, shot.pts[0] - from.x);
        fx.push({ type: "shot", kind: shot.kind, grade: shot.grade, from, pts: shot.pts, t0: now, dur: shot.kind === "mage" ? 380 : shot.kind === "archer" ? 260 : 220 });
        let critPitch = 1;
        if (shot.crit && view === mySeat) {
          // The engine owns the chain (it pays rewards); the callout just mirrors it.
          const cb = comboRef.current;
          cb.count = board.critChain ?? 1;
          cb.last = now;
          cb.best = Math.max(cb.best, cb.count);
          cb.settled = false;
          critPitch = 1 + Math.min(cb.count - 1, 12) * 0.05;
        }
        if (audible) audio.playTowerHit(shot.kind, shot.grade, false, !!shot.crit && view === mySeat, critPitch);
        firedRef.current[shot.slot] = now;
        if (fx.length < MAX_FX - 40) {
          const t0 = now + (shot.kind === "archer" ? 140 : 60);
          fx.push({ type: "impact", x: shot.pts[0], y: shot.pts[1] - 4, color: shot.crit ? "#facc15" : UNITS[shot.kind].color, size: (8 + shot.grade * 2) * (shot.crit ? 1.8 : 1), t0, dur: shot.crit ? 260 : 180, seed: shot.slot + state.tick });
          if (shot.crit) fx.push({ type: "ring", x: shot.pts[0], y: shot.pts[1] - 4, color: "#fde047", r0: 4, r1: 22, t0, dur: 240 });
          const skillFx = fxPrefsRef.current.skills;
          if (skillFx) {
            const big = shot.grade >= MAX_GRADE;
            const at = { x: shot.pts[0], y: shot.pts[1] - 4 };
            for (const skill of passiveSkillFx(shot.kind, shot.grade, shot.pts)) {
              const key = `${shot.slot}:${skill}`;
              if (now - (passiveFxRef.current[key] ?? 0) < PASSIVE_SKILL_FX_GAP_MS) continue;
              passiveFxRef.current[key] = now;
              fx.push({ type: "skill", skill, ...at, pts: shot.pts, from, big, t0, dur: SKILL_FX_MS[skill] ?? 500, seed: shot.slot * 31 + state.tick });
            }
            if (shot.skill) {
              fx.push({ type: "skill", skill: shot.skill, ...at, pts: shot.pts, from, big, t0, dur: SKILL_FX_MS[shot.skill] ?? 600, seed: shot.slot * 17 + state.tick });
              const sh = SKILL_SHAKE[shot.skill];
              if (sh) shake(sh[0] * (big ? 1.4 : 1), sh[1]);
              if (audible) audio.playSkillProc(shot.skill);
            }
          }
          if (shot.skill) {
            const sk = SKILLS[shot.skill];
            const color = SKILL_COLOR[shot.skill];
            if (!skillFx) for (let i = 0; i < shot.pts.length; i += 2) fx.push({ type: "ring", x: shot.pts[i], y: shot.pts[i + 1] - 4, color, r0: 6, r1: shot.skill === "shockwave" ? 34 : 20, t0, dur: 320 });
            // Name callout at most once per skill per 0.9s so frequent procs don't flood the board.
            if (now - (skillCalloutRef.current[shot.skill] ?? 0) > 900) {
              skillCalloutRef.current[shot.skill] = now;
              fx.push({ type: "text", x: shot.pts[0], y: shot.pts[1] - 22, text: `${sk.emoji} ${sk.name}`, color, t0, dur: 700, size: 12 });
            }
          }
        }
        if (shot.crit && shot.grade >= 3) shake(1.2, 90);
      }
      // Opponents' big procs: a bold callout on their minimap so you see them getting strong.
      state.boards.forEach((b, seat) => {
        if (seat === view || !b.alive) return;
        const shot = b.shots.find((sh) => sh.skill && MINI_CALLOUT.has(sh.skill));
        if (!shot || !shot.skill || now - (miniCalloutAtRef.current[seat] ?? 0) < 700) return;
        miniCalloutAtRef.current[seat] = now;
        const sk = SKILLS[shot.skill];
        const list = (miniFxRef.current[seat] ??= []);
        const color = SKILL_COLOR[shot.skill];
        list.push({ type: "ring", x: shot.pts[0], y: shot.pts[1], color, r0: 10, r1: 70, t0: now, dur: 600 });
        list.push({ type: "text", x: Math.min(BOARD_W - 80, Math.max(80, shot.pts[0])), y: Math.max(40, shot.pts[1] - 20), text: `${sk.emoji} ${sk.name}!`, color, t0: now, dur: 1100, size: 46 });
      });
      // 주술사 heal pulses on the viewed board.
      for (const m of board.mobs) {
        if (m.kind !== "shaman" || m.healAt !== state.tick) continue;
        const p = pathPoint(m.trav);
        fx.push({ type: "ring", x: p.x, y: p.y - 4, color: "#4ade80", r0: 6, r1: 40, t0: now, dur: 520 });
        fx.push({ type: "text", x: p.x, y: p.y - 22, text: "+치유", color: "#86efac", t0: now, dur: 700, size: 11 });
      }
      // Other living boards: a faint, muffled patter so you can hear them fight.
      if (audible) {
        state.boards.forEach((b, seat) => {
          if (seat === view || !b.alive) return;
          const shot = b.shots[0];
          if (shot) audio.playTowerHit(shot.kind, shot.grade, true);
        });
      }
      if (prevBoard && prevBoard.mobs.length > 0) {
        const alive = new Set(board.mobs.map((m) => m.id));
        let coins = 0;
        for (const m of prevBoard.mobs) {
          if (alive.has(m.id)) continue;
          // Kill pop + coins flying toward the gold counter (own board only).
          {
            const q = pathPoint(m.trav);
            fx.push({ type: "ring", x: q.x, y: q.y, color: "#ffffff", r0: 3, r1: m.kind === "boss" ? 40 : 16, t0: now, dur: 220 });
            if (view === mySeat && coins < 4) {
              const n = m.kind === "boss" || m.kind === "warlord" ? 6 : m.kind === "normal" || m.kind === "fast" ? 1 : 2;
              for (let i = 0; i < n && coins < 8; i++, coins++) {
                fx.push({ type: "coin", x: q.x, y: q.y, tx: 46, ty: BOARD_H + 18, t0: now + i * 40, dur: 620, seed: m.id + i * 1.7 });
              }
            }
            if (m.kind === "tank" || m.kind === "elite" || m.kind === "golem" || m.kind === "invader") shake(1.6, 140);
          }
          const p = pathPoint(m.trav);
          const color = MOB_SPARK[m.kind] ?? "#bef264";
          fx.push({ type: "spark", x: p.x, y: p.y, color, t0: now, dur: m.kind === "boss" || m.kind === "warlord" ? 900 : 380, seed: m.id });
          if (m.kind === "boss") fx.push({ type: "ring", x: p.x, y: p.y, color: "#facc15", r0: 10, r1: 70, t0: now, dur: 700 });
          if (view === mySeat) fx.push({ type: "text", x: p.x, y: p.y - 10, text: `+${Math.round(killGold(m.kind, state.wave) * (1 + augTotals(state.boards[mySeat]?.augments).killGold))}`, color: "#fde047", t0: now, dur: 750, size: m.kind === "boss" ? 16 : 11 });
        }
      }
    }

    const fresh = state.events.filter((e) => e.id > lastEventIdRef.current);
    if (fresh.length > 0) lastEventIdRef.current = fresh[fresh.length - 1].id;
    for (const ev of fresh) {
      if ((ev.type === "merge" || ev.type === "gamble") && ev.seat !== view && ev.grade >= 3) {
        const u = state.boards[ev.seat]?.units[ev.slot];
        if (u) {
          const c = slotCenter(ev.slot);
          const list = (miniFxRef.current[ev.seat] ??= []);
          list.push({ type: "ring", x: c.x, y: c.y, color: GRADE_COLORS[ev.grade], r0: 10, r1: 60, t0: now, dur: 700 });
          list.push({ type: "text", x: Math.min(BOARD_W - 90, Math.max(90, c.x)), y: Math.max(40, c.y - 24), text: `⬆ ${GRADE_NAMES[ev.grade]} ${UNITS[u.kind].name}`, color: GRADE_COLORS[ev.grade], t0: now, dur: 1400, size: 40 });
        }
      }
      if (ev.type === "wave") {
        if (ev.boss) {
          shake(3.5, 380);
          showBanner({ text: `👑 WAVE ${ev.wave} — 보스 등장!`, sub: `4초마다 졸개를 불러요(최대 ${MINION_CAP[state.difficulty ?? "normal"]}마리) → 그다음엔 광폭화`, tone: "boss" });
          if (audible) audio.playBossWave();
        } else if (ev.wave === 1 || ev.wave % 5 === 1) {
          showBanner({ text: `WAVE ${ev.wave}`, tone: "wave" });
        }
        continue;
      }
      if (ev.type === "send" && ev.to === mySeat) {
        showBanner({ text: `🔥 ${names[ev.seat] ?? "상대"}님이 정예 몬스터를 보냈어요!`, tone: "danger" });
        if (audible) audio.playEliteIncoming();
        continue;
      }
      if (ev.type === "invade") {
        const what = `${GRADE_NAMES[ev.grade]} ${UNITS[ev.kind].name}`;
        if (ev.to === mySeat) {
          showBanner({ text: `⚔️ ${names[ev.seat] ?? "상대"}님이 ${what}를 보냈어요!`, sub: "막아내세요!", tone: "danger" });
          if (ev.to === view) fx.push({ type: "portal", color: "#ef4444", label: `침략자 ${GRADE_NAMES[ev.grade]} ${UNITS[ev.kind].name}`, t0: now, dur: 1400, seed: ev.id });
          if (audible) audio.playEliteIncoming();
        } else if (ev.seat === mySeat) {
          showBanner({ text: `⚔️ ${what} → ${names[ev.to] ?? "상대"}`, sub: ev.income ? `💰 웨이브 수입 +${ev.income} (매 웨이브 +${state.boards[mySeat]?.income ?? 0})` : undefined, tone: "good" });
          if (audible) audio.playSendUnit();
        }
        continue;
      }
      if (ev.type === "jam" && ev.blocked) {
        // Max 결속: the jam bounces off a shield — and back onto the sender.
        if (ev.to === view) {
          fx.push({ type: "ring", x: BOARD_W / 2, y: BOARD_H / 2, color: "#93c5fd", r0: 20, r1: 110, t0: now, dur: 600 });
          fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2, text: "결속 — 견제 막음!", color: "#bfdbfe", t0: now, dur: 1100, size: 17 });
        }
        if (ev.seat === view && ev.reflected !== undefined) {
          const t = slotCenter(ev.reflected);
          fx.push({ type: "smash", x: t.x - 6, y: -6, tx: t.x, ty: t.y + 6, t0: now, dur: 600, seed: ev.id });
          fx.push({ type: "text", x: t.x, y: t.y - 30, text: "반격!", color: "#93c5fd", t0: now + 150, dur: 900, size: 13 });
          shake(2.4, 200);
        }
        if (ev.to === mySeat) {
          showBanner({ text: `🛡️ ${names[ev.seat] ?? "상대"}님의 콤보 견제를 막았어요!`, sub: ev.reflected !== undefined ? "반격 — 상대의 가장 강한 타워를 잠깐 기절시켰어요" : "결속 3단계 = 견제 면역", tone: "good" });
        } else if (ev.seat === mySeat) {
          showBanner({ text: `🛡️ ${names[ev.to] ?? "상대"}님의 결속에 견제가 막혔어요`, sub: ev.reflected !== undefined ? "반격당해 내 가장 강한 타워가 잠깐 기절!" : undefined, tone: "danger" });
          if (audible && ev.reflected !== undefined) audio.playBossSmash();
        }
        continue;
      }
      if (ev.type === "jam") {
        // 유닛 대결 combo harassment: bolts drop onto the stunned towers.
        if (ev.to === view) {
          for (const slot of ev.slots) {
            const t = slotCenter(slot);
            fx.push({ type: "smash", x: t.x + 6, y: -6, tx: t.x, ty: t.y + 6, t0: now, dur: 600, seed: ev.id + slot });
          }
          shake(3, 240);
        }
        if (ev.to === mySeat) {
          showBanner({ text: `⚡ ${names[ev.seat] ?? "상대"}님의 치명타 콤보 견제!`, sub: `타워 ${ev.slots.length}개 기절 — ⚡ 기절 해제로 깨울 수 있어요`, tone: "danger" });
          if (audible) audio.playBossSmash();
        } else if (ev.seat === mySeat) {
          showBanner({ text: `⚡ 콤보 견제 → ${names[ev.to] ?? "상대"}`, sub: `상대 타워 ${ev.slots.length}개 기절`, tone: "good" });
        }
        continue;
      }
      if (ev.type === "hire") {
        const what = `${HIRES[ev.mob].emoji} ${HIRES[ev.mob].name}`;
        if (ev.to === mySeat) {
          // A bought 전쟁군주 is a boss-level threat → same boss tone (phone strip + board glow) as a boss wave.
          if (ev.mob === "warlord") showBanner({ text: `👹 ${names[ev.seat] ?? "상대"}님이 전쟁군주를 보냈어요!`, sub: HIRES.warlord.desc, tone: "boss" });
          else showBanner({ text: `👾 ${names[ev.seat] ?? "상대"}님이 ${what}을(를) 보냈어요!`, sub: HIRES[ev.mob].desc, tone: "danger" });
          if (audible) audio.playEliteIncoming();
        } else if (ev.seat === mySeat) {
          showBanner({ text: `👾 ${what} → ${names[ev.to] ?? "상대"}`, sub: ev.income ? `💰 웨이브 수입 +${ev.income} (매 웨이브 +${state.boards[mySeat]?.income ?? 0})` : undefined, tone: "good" });
          if (audible) audio.playSendUnit();
        }
        if (ev.to === view) fx.push({ type: "portal", color: HIRE_FX_COLOR[ev.mob], label: `${HIRES[ev.mob].name} 등장!`, t0: now, dur: 1500, seed: ev.id });
        continue;
      }
      if (ev.type === "aug-round") {
        const t = AUG_TIER_INFO[ev.tier];
        showBanner({ text: `✨ 증강 선택! ${t.mark} ${t.name}`, sub: "세 장 중 한 장 — 15초 안에 고르세요", tone: "good" });
        if (audible) audio.playSummon(true);
        continue;
      }
      if (ev.type === "augment") {
        const def = AUGMENTS[ev.aug];
        if (def && ev.seat === mySeat) {
          fx.push({ type: "ring", x: BOARD_W / 2, y: BOARD_H / 2, color: AUG_TIER_INFO[def.tier].color, r0: 10, r1: 110, t0: now, dur: 700 });
          fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2, text: `${def.emoji} ${def.name}${ev.auto ? " (자동)" : ""}`, color: AUG_TIER_INFO[def.tier].color, t0: now, dur: 1500, size: 20 });
          if (audible) audio.playUpgrade();
        }
        if (def && ev.seat !== mySeat) {
          bannerKey.current += 1;
          const key = bannerKey.current;
          setEventLog((l) => [...l, { key, text: `${names[ev.seat] ?? "상대"} ✨ ${def.emoji} ${def.name}`, sub: def.desc, tone: "wave" as const, wave: waveRef.current }].slice(-40));
        }
        continue;
      }
      if (ev.type === "out") {
        if (ev.seat === mySeat) {
          showBanner({ text: "💀 방어선 붕괴!", sub: "다른 플레이어를 관전합니다", tone: "danger" });
          if (audible) audio.playOut();
        } else {
          showBanner({ text: `💥 ${names[ev.seat] ?? "상대"} 탈락!`, tone: "good" });
        }
        continue;
      }
      if (ev.seat !== view) continue;
      const mine = ev.seat === mySeat;
      switch (ev.type) {
        case "summon": {
          const c = slotCenter(ev.slot);
          fx.push({ type: "ring", x: c.x, y: c.y, color: GRADE_COLORS[ev.grade], r0: 6, r1: 32, t0: now, dur: 380 });
          bornAtRef.current[ev.slot] = { t: now, big: false };
          if (ev.lucky) fx.push({ type: "text", x: c.x, y: c.y - 20, text: "행운! 희귀", color: GRADE_COLORS[2], t0: now, dur: 1100, size: 15 });
          if (mine && audible) audio.playSummon(ev.lucky);
          break;
        }
        case "merge": {
          const c = slotCenter(ev.slot);
          const color = GRADE_COLORS[ev.grade];
          // Evolution: the spent unit streams in, then a light pillar crowns the new grade.
          if (ev.from !== undefined) fx.push({ type: "absorb", from: slotCenter(ev.from), to: c, color: GRADE_COLORS[ev.grade - 1], t0: now, dur: 380 });
          fx.push({ type: "evolve", x: c.x, y: c.y + 4, color, grade: ev.grade, t0: now + 180, dur: 900 + ev.grade * 120 });
          bornAtRef.current[ev.slot] = { t: now + 200, big: true };
          if (ev.grade >= 4) shake(ev.grade >= 5 ? 5 : 3, 320);
          // 신화 merge on my board: let the evolution pillar land in slow motion.
          if (ev.grade >= 5 && mine && fxPrefsRef.current.slowmo && !(typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)) {
            slowRef.current = { start: now + 150, ms: 800, state, x: c.x, y: c.y, tint: "60,10,30" };
            flashRef.current = now + 950;
            shakeRef.current = { ...shakeRef.current, t0: now + 950 };
          }
          fx.push({ type: "spark", x: c.x, y: c.y, color: GRADE_COLORS[ev.grade], t0: now, dur: 650, seed: ev.id });
          fx.push({ type: "ring", x: c.x, y: c.y, color: GRADE_COLORS[ev.grade], r0: 10, r1: 46, t0: now, dur: 550 });
          fx.push({ type: "text", x: c.x, y: c.y - 22, text: `진화! ${GRADE_NAMES[ev.grade]}`, color, t0: now + 200, dur: 1100, size: ev.grade >= 4 ? 20 : 15 });
          skillUnlockFx(state.boards[ev.seat]?.units[ev.slot], ev.grade, c, now + 700);
          if (mine && audible) audio.playMerge(ev.grade);
          break;
        }
        case "gamble": {
          const c = slotCenter(ev.slot);
          fx.push({ type: "spark", x: c.x, y: c.y, color: GRADE_COLORS[ev.grade], t0: now, dur: 800, seed: ev.id });
          fx.push({ type: "evolve", x: c.x, y: c.y + 4, color: GRADE_COLORS[ev.grade], grade: ev.grade, t0: now, dur: 800 + ev.grade * 120 });
          bornAtRef.current[ev.slot] = { t: now, big: true };
          fx.push({ type: "text", x: c.x, y: c.y - 22, text: `💎 ${GRADE_NAMES[ev.grade]}!`, color: GRADE_COLORS[ev.grade], t0: now, dur: 1200, size: 18 });
          skillUnlockFx(state.boards[ev.seat]?.units[ev.slot], ev.grade, c, now + 500);
          if (mine && audible) audio.playGamble(true);
          break;
        }
        case "gamble-fail":
          fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2, text: "💎 꽝…", color: "#e5e7eb", t0: now, dur: 1100, size: 22 });
          if (mine && audible) audio.playGamble(false);
          break;
        case "sell": {
          const c = slotCenter(ev.slot);
          fx.push({ type: "ring", x: c.x, y: c.y, color: "#facc15", r0: 6, r1: 34, t0: now, dur: 450 });
          fx.push({ type: "text", x: c.x, y: c.y - 18, text: `판매 +🪙${ev.gold}`, color: "#fde047", t0: now, dur: 1000, size: 15 });
          if (mine && audible) audio.playUpgrade();
          break;
        }
        case "upgrade":
          fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2, text: `${UNITS[ev.kind].emoji} 강화 Lv.${ev.level}`, color: UNITS[ev.kind].color, t0: now, dur: 900, size: 18 });
          if (mine && audible) audio.playUpgrade();
          break;
        case "rage": {
          const p = pathPoint(ev.trav);
          fx.push({ type: "ring", x: p.x, y: p.y, color: "#ef4444", r0: 8, r1: 46, t0: now, dur: 700 });
          fx.push({ type: "text", x: p.x, y: p.y < 45 ? p.y + 34 : p.y - 34, text: "광폭화!", color: "#fca5a5", t0: now, dur: 1200, size: 14 });
          if (mine) showBanner({ text: `😡 ${ev.boss ? "보스" : "전쟁군주"} 광폭화!`, sub: "졸개를 다 불렀어요 — 이제 6초마다 가까운 타워를 2초 기절시켜요", tone: "danger" });
          break;
        }
        case "smash": {
          const p = pathPoint(ev.trav);
          const t = slotCenter(ev.slot);
          fx.push({ type: "smash", x: p.x, y: p.y + 6, tx: t.x, ty: t.y + 6, t0: now, dur: 650, seed: ev.id });
          shake(3, 220);
          if (mine && audible) audio.playBossSmash();
          break;
        }
        case "split": {
          const p = pathPoint(ev.trav);
          fx.push({ type: "split", x: p.x, y: p.y, t0: now, dur: 750, seed: ev.id });
          shake(2.4, 200);
          if (mine && audible) audio.playGolemSplit();
          break;
        }
        case "call": {
          // Find the minion that just appeared behind the caller for the tether end.
          const p = pathPoint(ev.trav);
          const s2 = pathPoint(Math.max(0, ev.trav - 6));
          fx.push({ type: "call", x: p.x, y: p.y, sx: s2.x, sy: s2.y + 4, color: ev.boss ? "#a855f7" : "#dc2626", t0: now, dur: 800, seed: ev.id });
          // Top road: put the label under the caller so it stays on the board.
          fx.push({ type: "text", x: p.x, y: p.y < 45 ? p.y + 34 : p.y - (ev.boss ? 36 : 30), text: "졸개 소환!", color: ev.boss ? "#e9d5ff" : "#fecaca", t0: now, dur: 800, size: 11 });
          if (mine && audible) audio.playMinionCall(ev.boss);
          break;
        }
        case "boss-kill":
          shake(ev.rage ? 8 : 6, ev.rage ? 520 : 420);
          // Hit-stop: hold the killing frame for a beat before the shake kicks in.
          {
            const calm = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
            const stop = fxPrefsRef.current.hitstop && !calm ? (ev.rage ? 170 : 110) : 0;
            if (stop) hitStopRef.current = { until: now + stop, at: now + 50, alpha: 1, state };
            // Berserk kill: after the freeze, replay the moment in slow motion,
            // zoomed on where the boss fell, then flash back to live play.
            if (ev.rage && fxPrefsRef.current.slowmo && !calm) {
              const fell = prevBoard?.mobs.find((m) => (m.kind === "boss" || m.kind === "warlord") && !board.mobs.some((b) => b.id === m.id));
              const p = fell ? pathPoint(fell.trav) : { x: BOARD_W / 2, y: BOARD_H / 2 };
              slowRef.current = { start: now + stop, ms: 700, state, x: p.x, y: p.y, tint: "20,0,0" };
              flashRef.current = now + stop + 700;
              shakeRef.current = { ...shakeRef.current, t0: now + stop + 700 };
            } else if (stop) {
              shakeRef.current = { ...shakeRef.current, t0: now + stop };
            }
          }
          if (ev.rage) {
            // Berserk kill: bigger, redder callout with the bonus spelled out.
            const who = ev.warlord ? "광폭 전쟁군주 처치!" : "광폭 보스 처치!";
            fx.push({ type: "ring", x: BOARD_W / 2, y: BOARD_H / 2, color: "#f87171", r0: 20, r1: 120, t0: now, dur: 900 });
            fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2 - 16, text: who, color: "#fca5a5", t0: now, dur: 1700, size: 22 });
            fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2 + 12, text: `보너스 +${ev.gold ?? 0}골드 · 보석 +${ev.gems ?? 1}`, color: "#fde047", t0: now + 150, dur: 1600, size: 15 });
          } else {
            fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2 - 10, text: "보스 처치! +💎2", color: "#facc15", t0: now, dur: 1500, size: 22 });
          }
          if (mine && audible) audio.playBossKill();
          break;
        case "focus": {
          const cs = critStats(ev.level);
          fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2, text: `집중 Lv.${ev.level} — 치명타 ${Math.round(cs.chance * 100)}% ×${cs.mult.toFixed(2)}`, color: "#facc15", t0: now, dur: 1100, size: 16 });
          if (mine && audible) audio.playUpgrade();
          break;
        }
        case "combo": {
          const label = ev.gems ? `${ev.count} 콤보! 보석 +${ev.gems}` : `${ev.count} 콤보 보너스! +${ev.gold}골드`;
          fx.push({ type: "ring", x: BOARD_W / 2, y: BOARD_H * 0.3, color: ev.gems ? "#e879f9" : "#facc15", r0: 10, r1: 80, t0: now, dur: 600 });
          fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H * 0.3 + 34, text: label, color: ev.gems ? "#f5d0fe" : "#fde047", t0: now, dur: 1300, size: 15 });
          shake(2.2, 160);
          if (mine && audible) audio.playSummon(true);
          break;
        }
        case "brace":
          fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2, text: `결속 Lv.${ev.level} — 기절 ${(stunTicks(ev.level) / 20).toFixed(1)}초`, color: "#cbd5e1", t0: now, dur: 1100, size: 17 });
          if (mine && audible) audio.playUpgrade();
          break;
        case "wake":
          fx.push({ type: "ring", x: BOARD_W / 2, y: BOARD_H / 2, color: "#fde047", r0: 10, r1: 90, t0: now, dur: 600 });
          fx.push({ type: "text", x: BOARD_W / 2, y: BOARD_H / 2, text: `기절 해제! ×${ev.count}`, color: "#fde047", t0: now, dur: 1000, size: 18 });
          if (mine && audible) audio.playUpgrade();
          break;
      }
    }

    // Drop finished effects; cap the list.
    const live = fx.filter((f) => now - f.t0 < f.dur);
    fxRef.current = live.length > MAX_FX ? live.slice(live.length - MAX_FX) : live;
  }, [state, mySeat, names]);

  // Fade the "+N gold" pop shortly after the last gain.
  useEffect(() => {
    if (!goldPop) return;
    const t = window.setTimeout(() => setGoldPop((g) => (g?.key === goldPop.key && g.at === goldPop.at ? null : g)), 1300);
    return () => window.clearTimeout(t);
  }, [goldPop]);

  // 🤖 자동 switched (by me, or by "판 시작 때 자동 켜기"): toast + a cue + a tap on phones.
  useEffect(() => {
    if (autoPlayRef.current === autoPlay) return;
    autoPlayRef.current = autoPlay;
    setAutoToast((t) => ({ on: autoPlay, key: (t?.key ?? 0) + 1 }));
    audio.playAutoToggle(autoPlay);
    if (typeof navigator !== "undefined") navigator.vibrate?.(autoPlay ? [30, 40, 30] : 40);
  }, [autoPlay]);
  useEffect(() => {
    if (!autoToast) return;
    const t = window.setTimeout(() => setAutoToast((x) => (x?.key === autoToast.key ? null : x)), 1800);
    return () => window.clearTimeout(t);
  }, [autoToast]);

  // Clear banners after a moment.
  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(() => setBanner((b) => (b?.key === banner.key ? null : b)), banner.tone === "boss" ? 3500 : 1900);
    return () => window.clearTimeout(t);
  }, [banner]);

  // Render loop.
  useEffect(() => {
    let raf = 0;
    const reduceMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const loop = () => {
      const real = performance.now();
      const hs = hitStopRef.current;
      const frozen = real < hs.until && hs.state !== null;
      const sl = slowRef.current;
      const slowT = !frozen && sl.state && real >= sl.start && real < sl.start + sl.ms ? (real - sl.start) / sl.ms : -1;
      const slow = slowT >= 0;
      const now = frozen ? hs.at : slow ? sl.start + (real - sl.start) * SLOWMO.rate : real;
      const s = frozen ? hs.state! : slow ? sl.state! : stateRef.current;
      // Slow motion extrapolates mobs forward from the kill state at the slowed clock.
      const alpha = frozen ? hs.alpha : slow ? 1 + ((real - sl.start) * SLOWMO.rate) / TICK_MS : Math.min(1, (now - stateAtRef.current) / TICK_MS);
      const live = stateRef.current;
      const liveAlpha = Math.min(1, (real - stateAtRef.current) / TICK_MS);
      const view = viewRef.current;
      const main = mainRef.current;
      if (main) {
        const ctx = main.getContext("2d");
        if (ctx) {
          const k = main.width / BOARD_W;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, main.width, main.height);
          // Screen shake (skipped for "reduce motion").
          const sh = shakeRef.current;
          const sk = sh.dur > 0 && !reduceMotion ? Math.max(0, 1 - (now - sh.t0) / sh.dur) : 0;
          const ox = sk > 0 ? (Math.random() * 2 - 1) * sh.amp * sk : 0;
          const oy = sk > 0 ? (Math.random() * 2 - 1) * sh.amp * sk : 0;
          // Slow-motion zoom eases in and back out around the fallen boss.
          const z = slow ? 1 + SLOWMO.zoom * Math.sin(slowT * Math.PI) : 1;
          const zx = slow ? sl.x - sl.x * z : 0;
          const zy = slow ? sl.y - sl.y * z : 0;
          const board = s.boards[view];
          const sel = view === mySeat ? selectedRef.current : null;
          const highlight = new Set<number>();
          if (sel !== null) board.units.forEach((_, i) => canMerge(board, sel, i) && highlight.add(i));
          // Guide range: the unit being moved (selected / dragged), else a fresh build.
          const mine = view === mySeat && s.phase === "playing" && board.alive;
          const moving = dragFromRef.current ?? sel;
          const movingUnit = moving !== null ? board.units[moving] : null;
          const guideOn = guideVisible(guideRef.current, s.wave);
          const coverage = mine && guideOn ? coverageFor(movingUnit ? unitRange(movingUnit) : BUILD_RANGE) : null;
          const drawOpts = {
            alpha: s.phase === "playing" ? alpha : 0,
            now,
            selected: sel,
            buildSlot: view === mySeat ? buildSlotRef.current : null,
            highlight,
            dropTarget: dropTargetRef.current,
            aim: aimRef.current,
            coverage,
            bornAt: bornAtRef.current,
            hits: hitsRef.current,
            firedAt: firedRef.current,
            limit: boardLimit(s, s.boards[view]),
          };
          // 3D board: the WebGL scene draws the world, this canvas becomes its
          // overlay (HP bars, labels, effects) through the scene's board→screen map.
          const scene3d = sceneRef.current;
          const proj = scene3d
            ? scene3d.render({
                board,
                alpha: drawOpts.alpha,
                now,
                selected: sel,
                buildSlot: drawOpts.buildSlot,
                highlight,
                dropTarget: drawOpts.dropTarget,
                coverage,
                bornAt: bornAtRef.current,
                hits: hitsRef.current,
                firedAt: firedRef.current,
                aim: aimRef.current,
                selectedMob: selectedMobRef.current,
                shake: { x: ox, y: oy },
                zoom: { z, x: sl.x, y: sl.y },
              })
            : null;
          projRef.current = proj;
          if (proj) {
            const dpr = main.clientWidth > 0 ? main.width / main.clientWidth : 1;
            drawBoardOverlay3D(ctx, board, drawOpts, proj, dpr);
            ctx.setTransform(proj.a * dpr, proj.b * dpr, proj.c * dpr, proj.d * dpr, (proj.e + proj.hx * FX_HEIGHT) * dpr, (proj.f + proj.hy * FX_HEIGHT) * dpr);
            drawFx(ctx, fxRef.current, now);
            ctx.setTransform(k, 0, 0, k, 0, 0);
          } else {
            ctx.setTransform(k * z, 0, 0, k * z, (ox + zx) * k, (oy + zy) * k);
            drawBoard(ctx, board, drawOpts);
            drawFx(ctx, fxRef.current, now);
          }
          const cb = comboRef.current;
          const comboAge = real - cb.last;
          // Chain just broke → one settlement callout ("콤보 종료 ×N", gold if it's this match's best).
          if (!cb.settled && comboAge > COMBO_GAP_MS) {
            cb.settled = true;
            if (view === mySeat && cb.count >= COMBO_MIN) {
              const best = cb.count >= cb.best && cb.count >= COMBO.goldAt;
              fxRef.current.push({ type: "ring", x: BOARD_W / 2, y: BOARD_H * 0.3, color: best ? "#facc15" : "#e5e7eb", r0: 30, r1: 70, t0: real, dur: 420 });
              fxRef.current.push({ type: "text", x: BOARD_W / 2, y: BOARD_H * 0.3, text: `콤보 종료 ×${cb.count}`, color: best ? "#facc15" : "#e5e7eb", t0: real, dur: 1000, size: best ? 18 : 15 });
              if (best) fxRef.current.push({ type: "text", x: BOARD_W / 2, y: BOARD_H * 0.3 + 22, text: "이번 판 최고 콤보!", color: "#fde68a", t0: real + 120, dur: 1000, size: 11 });
            }
          }
          if (view === mySeat && cb.count >= COMBO_MIN && comboAge <= COMBO_GAP_MS) {
            // 치명타 콤보: pops on every new crit, warms from gold to red as it climbs.
            ctx.save();
            ctx.setTransform(k, 0, 0, k, 0, 0);
            const pop = 1 + 0.35 * Math.max(0, 1 - comboAge / 160);
            const fade = comboAge < COMBO_GAP_MS ? 1 : 1 - (comboAge - COMBO_GAP_MS) / 500;
            ctx.globalAlpha = Math.max(0, fade);
            ctx.translate(BOARD_W / 2, BOARD_H * 0.3);
            ctx.scale(pop, pop);
            ctx.font = `900 ${Math.min(26, 16 + cb.count)}px system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineWidth = 5;
            ctx.strokeStyle = "rgba(0,0,0,0.75)";
            const label = `치명타 ${cb.count} 콤보!`;
            ctx.strokeText(label, 0, 0);
            ctx.fillStyle = cb.count >= COMBO.gemAt ? "#e879f9" : cb.count >= COMBO.goldAt ? "#f43f5e" : cb.count >= 7 ? "#fb923c" : "#fde047";
            ctx.fillText(label, 0, 0);
            // Next milestone still open this wave.
            const meB = s.boards[mySeat];
            const goldOpen = meB?.comboGoldWave !== s.wave && cb.count < COMBO.goldAt;
            const gemOpen = COMBO.gems && meB?.comboGemWave !== s.wave && cb.count < COMBO.gemAt;
            const hint = goldOpen ? `${COMBO.goldAt}콤보 보너스까지 ${COMBO.goldAt - cb.count}` : gemOpen ? `${COMBO.gemAt}콤보 보석까지 ${COMBO.gemAt - cb.count}` : "";
            if (hint) {
              ctx.font = "800 10px system-ui, sans-serif";
              ctx.lineWidth = 3;
              ctx.strokeText(hint, 0, 18);
              ctx.fillStyle = "#e5e7eb";
              ctx.fillText(hint, 0, 18);
            }
            ctx.restore();
          }
          if (frozen) {
            // A faint white wash sells the freeze.
            ctx.fillStyle = "rgba(255,255,255,0.12)";
            ctx.fillRect(-10, -10, BOARD_W + 20, BOARD_H + 20);
          }
          if (slow) {
            // Cinematic vignette while time crawls.
            ctx.setTransform(k, 0, 0, k, 0, 0);
            const v = ctx.createRadialGradient(BOARD_W / 2, BOARD_H / 2, BOARD_H * 0.35, BOARD_W / 2, BOARD_H / 2, BOARD_W * 0.75);
            v.addColorStop(0, "rgba(0,0,0,0)");
            v.addColorStop(1, `rgba(${sl.tint},${0.45 * Math.sin(slowT * Math.PI)})`);
            ctx.fillStyle = v;
            ctx.fillRect(0, 0, BOARD_W, BOARD_H);
          }
          const fl = real - flashRef.current;
          if (fl >= 0 && fl < 220) {
            ctx.setTransform(k, 0, 0, k, 0, 0);
            ctx.fillStyle = `rgba(255,255,255,${0.45 * (1 - fl / 220)})`;
            ctx.fillRect(0, 0, BOARD_W, BOARD_H);
          }
        }
      }
      // Opponent minimaps at ~30fps — tiny, and a full board redraw each for every frame.
      const drawMinis = real - lastMiniRef.current >= 32;
      if (drawMinis) lastMiniRef.current = real;
      miniRefs.current.forEach((c, seat) => {
        if (!c || seat === view || !drawMinis) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.round(c.clientWidth * dpr);
        const h = Math.round(c.clientHeight * dpr);
        if (c.width !== w) c.width = w;
        if (c.height !== h) c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx || w === 0) return;
        const k = w / BOARD_W;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.setTransform(k, 0, 0, k, 0, 0);
        drawBoard(ctx, live.boards[seat], { alpha: live.phase === "playing" ? liveAlpha : 0, now: real, mini: true, limit: boardLimit(live, live.boards[seat]) });
        const mfx = miniFxRef.current[seat];
        if (mfx && mfx.length) {
          miniFxRef.current[seat] = mfx.filter((f) => real - f.t0 < f.dur);
          drawFx(ctx, miniFxRef.current[seat], real);
        }
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mySeat]);

  const interactive = me.alive && state.phase === "playing" && resolvedView === mySeat;
  // ✨ "what each offered card does for my board now" — recomputed only when the board's make-up changes, not every tick.
  const offerCards = me.augOffer?.cards.join(",") ?? "";
  // ✨ 증강 카드가 뜨면 내 화면에서만 등급별 소리 (회차당 1번 — 다시 뽑기는 따로)
  const offerSound = interactive && me.augOffer ? `${me.augOffer.round}:${me.augOffer.tier}` : null;
  useEffect(() => {
    if (offerSound) audio.playAugOffer(offerSound.split(":")[1] as "silver" | "gold" | "prism");
  }, [offerSound]);
  const boardKey = `${state.wave}|${me.focus ?? 0}|${me.brace ?? 0}|${me.gems}|${Math.floor(me.gold / 10)}|${me.summons}|${(me.augments ?? []).join(",")}|${me.units.map((u) => (u ? `${u.kind}${u.grade}` : "-")).join("")}|${Object.values(me.upgrades).join("")}`;
  const augPreviews = useMemo(() => {
    if (!offerCards) return undefined;
    const out: Record<string, AugPreview | null> = {};
    for (const id of offerCards.split(",")) out[id] = augmentPreview(state, me, id);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offerCards, boardKey]);
  /** A selected own unit → a big 판매 button sits right next to 소환. */
  const sellable = interactive && selectedUnit != null;

  function toLogical(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const P = projRef.current;
    if (P) {
      // 3D: invert the board→screen map at pad-top height.
      const sx = e.clientX - rect.left - P.e - P.hx * TAP_HEIGHT;
      const sy = e.clientY - rect.top - P.f - P.hy * TAP_HEIGHT;
      const det = P.a * P.d - P.b * P.c || 1;
      return { x: (P.d * sx - P.c * sy) / det, y: (P.a * sy - P.b * sx) / det };
    }
    return { x: ((e.clientX - rect.left) / rect.width) * BOARD_W, y: ((e.clientY - rect.top) / rect.height) * BOARD_H };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!interactive) return;
    const { x, y } = toLogical(e);
    const slot = slotAt(x, y);
    dragFromRef.current = slot !== null && me.units[slot] ? slot : null;
    if (dragFromRef.current !== null) e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const from = dragFromRef.current;
    if (from === null) return;
    const { x, y } = toLogical(e);
    const slot = slotAt(x, y);
    const next = slot !== null && slot !== from ? slot : null;
    if (next !== dropTargetRef.current) setDropTarget(next);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    // A tap on the road (not a pad) opens that monster's card — also while spectating.
    if (dragFromRef.current === null) {
      const p = toLogical(e);
      if (slotAt(p.x, p.y) === null) {
        const mob = mobAt(state.boards[resolvedView], p.x, p.y);
        setSelectedMobId(mob ? mob.id : null);
        if (mob) {
          setSelected(null);
          setBuildSlot(null);
          return;
        }
      }
    }
    if (!interactive) return;
    const from = dragFromRef.current;
    dragFromRef.current = null;
    setDropTarget(null);
    const { x, y } = toLogical(e);
    const slot = slotAt(x, y);
    // Drag onto a matching unit → merge; anywhere else on the grid → move/swap.
    if (from !== null && slot !== null && slot !== from) {
      onAction(canMerge(me, from, slot) ? { type: "merge", a: from, b: slot } : { type: "move", a: from, b: slot });
      setSelected(null);
      setBuildSlot(null);
      return;
    }
    // Tap logic: an empty cell becomes the build spot.
    if (slot === null) {
      setSelected(null);
      setBuildSlot(null);
      return;
    }
    if (!me.units[slot]) {
      if (selected !== null) {
        // Selected unit + tap on an empty cell → move it there.
        onAction({ type: "move", a: selected, b: slot });
        setSelected(null);
        return;
      }
      setBuildSlot(buildSlot === slot ? null : slot);
      return;
    }
    setBuildSlot(null);
    if (selected === null || selected === slot) {
      setSelected(selected === slot ? null : slot);
      return;
    }
    if (canMerge(me, selected, slot)) {
      onAction({ type: "merge", a: selected, b: slot });
      setSelected(null);
    } else {
      setSelected(slot);
    }
  }

  const guideShown = guideVisible(guide, state.wave);
  const limit = boardLimit(state, me);
  const load = fieldLoad(me);
  const loadPct = Math.min(1, load / limit);
  const cost = summonCost(me);
  const stunnedCount = me.units.filter((u) => u?.stun).length;
  const wakeNow = wakeCost(state.wave);
  const braceLevel = me.brace ?? 0;
  const focusLevel = me.focus ?? 0;
  const freeSlots = me.units.filter((u) => !u).length;
  const pairs = useMemo(() => mergePairs(me), [me]);
  const onBoard = Object.fromEntries(UNIT_KINDS.map((k) => [k, me.units.filter((u) => u?.kind === k).length])) as Record<(typeof UNIT_KINDS)[number], number>;
  const viewBoard = state.boards[resolvedView];
  const selectedMob = selectedMobId !== null ? (viewBoard?.mobs.find((m) => m.id === selectedMobId && m.hp > 0) ?? null) : null;
  // 보내기·구매 only exist in 유닛 대결 — leave them out of the 자동 menu otherwise.
  const shownParts = AUTO_PARTS.filter((p) => p !== "attack" || state.mode === "versus");
  const autoPartial = shownParts.some((p) => !autoParts.includes(p));
  const canSummon = interactive && me.gold >= cost && buildSlot !== null;
  const canGamble = interactive && me.gems >= GAMBLE_COST && buildSlot !== null;
  const canMergeNow = interactive && pairs.length > 0;
  const versus = state.mode === "versus";
  const sendCdSec = Math.ceil(me.sendCd / TICKS_PER_SEC);
  const sendPrice = selectedUnit ? sendCost(selectedUnit.grade, state.wave) : null;
  const canSend = interactive && versus && sendPrice !== null && me.gold >= sendPrice && me.sendCd === 0 && state.wave >= 1 && target !== null;
  const waveLeftTicks = state.tick < PREP_TICKS ? PREP_TICKS - state.tick : WAVE_TICKS - ((state.tick - PREP_TICKS) % WAVE_TICKS);
  const nextWave = state.tick < PREP_TICKS ? 1 : state.wave + 1;
  const nextIsBoss = isBossWave(nextWave);

  // 웨이브 예고: 5s before a wave that brings more than plain monsters, say what's coming
  // and which damage type it shrugs off (HP-weighted armor vs resist).
  const previewWave = state.phase === "playing" && waveLeftTicks <= 5 * TICKS_PER_SEC && waveLeftTicks > 4 * TICKS_PER_SEC ? nextWave : null;
  useEffect(() => {
    if (previewWave === null) return;
    const comp = waveComposition(state, previewWave);
    const special = (Object.keys(comp) as MobKind[]).filter((k) => k !== "normal");
    if (special.length === 0) return;
    const order: MobKind[] = ["boss", "tank", "fast", "normal"];
    const parts = order.filter((k) => comp[k]).map((k) => `${MOB_INFO[k].emoji} ${MOB_INFO[k].name} ${comp[k]}`);
    const def = defenceProfile(comp);
    const gap = def.armor - def.resist;
    const tip =
      gap >= 0.05 ? "방어력 높음 → ✨ 마법 타워 추천" : gap <= -0.05 ? "마법 저항 높음 → ⚔️ 물리 타워 추천" : "방어력·마법 저항 비슷 → 고르게";
    showBanner({ text: `다음 WAVE ${previewWave}: ${parts.join(" · ")}`, sub: tip, tone: comp.boss ? "boss" : "wave" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewWave]);

  const bannerTone: Record<Banner["tone"], string> = {
    wave: "border-sky-300/40 bg-sky-500/25 text-sky-50",
    boss: "border-amber-300/60 bg-gradient-to-r from-purple-700/80 to-amber-600/80 text-amber-50",
    danger: "border-rose-300/50 bg-rose-600/70 text-rose-50",
    good: "border-emerald-300/50 bg-emerald-600/60 text-emerald-50",
  };

  return (
    <div
      ref={wideFs ? undefined : growRef}
      className={wideFs ? "grid w-full grid-cols-[minmax(0,1fr)_22rem] items-start gap-3 select-none" : "mx-auto flex w-full max-w-[640px] flex-col gap-2 pb-20 select-none sm:pb-0"}
      onPointerDown={audio.unlockHitSounds}
    >
      {/* left half in wide fullscreen; `contents` (no box) otherwise */}
      <div ref={wideFs ? growRef : undefined} className={wideFs ? "mx-auto flex w-full min-w-0 flex-col gap-2" : "contents"}>
      <style>{`@keyframes md-pop{0%{transform:scale(.6);opacity:0}70%{transform:scale(1.06);opacity:1}100%{transform:scale(1)}}@keyframes md-gold-rise{0%{transform:translateY(4px) scale(.8);opacity:0}15%{transform:translateY(0) scale(1.15);opacity:1}70%{opacity:1}100%{transform:translateY(-14px) scale(1);opacity:0}}@keyframes md-ready{0%,100%{filter:brightness(1)}50%{filter:brightness(1.18)}}@keyframes md-gold-glow{0%{text-shadow:0 0 0 rgba(250,204,21,0);transform:scale(1)}25%{text-shadow:0 0 12px rgba(250,204,21,.95);transform:scale(1.18)}100%{text-shadow:0 0 0 rgba(250,204,21,0);transform:scale(1)}}`}</style>
      {/* Wave HUD */}
      {/* Phone widths: labels collapse to icons (checked at 375px) — full words come back from sm. */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs whitespace-nowrap text-white/80 sm:gap-2 sm:px-3 light:border-slate-200 light:bg-white light:text-slate-700">
        <span className="font-bold text-white light:text-slate-900">
          {state.wave === 0 ? "준비 시간" : `🌊 WAVE ${state.wave}`}
          {state.difficulty && state.difficulty !== "normal" && (
            <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${state.difficulty === "hard" ? "bg-rose-500/25 text-rose-200 light:text-rose-700" : "bg-emerald-500/25 text-emerald-200 light:text-emerald-700"}`}>
              {state.difficulty === "hard" ? "🔥" : "🌱"}
              <span className="hidden sm:inline"> {state.difficulty === "hard" ? "어려움" : "쉬움"}</span>
            </span>
          )}
        </span>
        <span className={nextIsBoss ? "font-semibold text-amber-300 light:text-amber-600" : ""}>
          {nextIsBoss ? "👑 보스" : "⏱"}
          <span className="hidden sm:inline">{nextIsBoss ? "" : " 다음 웨이브"}</span> {Math.ceil(waveLeftTicks / (1000 / TICK_MS))}초
        </span>
        <span className={`${state.wave === 0 ? "inline" : "hidden sm:inline"} text-white/60 light:text-slate-500`} title={map.desc}>
          {map.emoji} {map.name}
        </span>
        <span className="flex gap-1">
          <button
            onClick={() => {
              const i = audio.HIT_VOLUMES.findIndex((v) => v.value === hitVol);
              const next = audio.HIT_VOLUMES[(i + 1) % audio.HIT_VOLUMES.length].value;
              audio.setHitVolume(next);
              setHitVol(next);
              if (next > 0) audio.playTowerHit("archer", 1);
            }}
            title="타워 타격음 크기 (사이트 효과음 볼륨과 곱해져요)"
            className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] hover:border-white/30 light:border-slate-300"
          >
            {hitVol === 0 ? "🔇" : hitVol < 1 ? "🔈" : hitVol > 1 ? "🔊" : "🔉"}
            <span className="hidden sm:inline"> 타격음 {audio.HIT_VOLUMES.find((v) => v.value === hitVol)?.label}</span>
          </button>
          {onToggleAuto && (
            <span className="relative">
              {/* One tap toggles; the ▾ beside it opens what 자동 is allowed to do. */}
              <span className={`inline-flex overflow-hidden rounded-full border text-[11px] font-bold ${autoPlay ? "border-sky-300/70 bg-sky-500/30 text-sky-50 light:border-sky-400 light:bg-sky-50 light:text-sky-700" : "border-white/15 hover:border-white/30 light:border-slate-300"}`}>
                <button
                  onClick={() => {
                    onToggleAuto();
                    setAutoMenuOpen(false);
                  }}
                  aria-pressed={autoPlay}
                  title={autoPlay ? "🤖 자동 켜짐 — 한 번 누르면 꺼져요" : "🤖 자동 꺼짐 — 한 번 누르면 AI가 내 보드를 대신 운영해요"}
                  className="py-0.5 pr-1 pl-2"
                >
                  🤖<span className="hidden sm:inline"> 자동</span> {autoPlay ? (autoPartial ? "부분" : "ON") : "OFF"}
                </button>
                <button
                  onClick={() => setAutoMenuOpen((o) => !o)}
                  aria-expanded={autoMenuOpen}
                  aria-label="자동 모드 설정"
                  title="자동 설정 — 무엇을 맡길지 고르기"
                  className="border-l border-white/20 py-0.5 light:border-slate-300 pr-1.5 pl-1 opacity-80"
                >
                  ▾
                </button>
              </span>
              {autoToast && !autoMenuOpen && (
                <span
                  key={autoToast.key}
                  role="status"
                  className={`pointer-events-none absolute top-7 left-0 z-30 animate-[md-pop_0.35s_ease-out] rounded-lg border px-2 py-1 text-[12px] font-bold whitespace-nowrap shadow-lg ${autoToast.on ? "border-sky-300/70 bg-sky-900/95 text-sky-50 light:border-sky-400 light:bg-sky-50 light:text-sky-800" : "border-white/20 bg-slate-900/95 text-white light:border-slate-300 light:bg-white light:text-slate-700"}`}
                >
                  {autoToast.on ? "🤖 자동 켜짐 ▶ AI가 운영 중" : "✋ 자동 꺼짐 — 직접 운영"}
                </span>
              )}
              {autoMenuOpen && (
                <div className="absolute top-7 left-0 z-30 flex w-52 flex-col gap-1 rounded-xl border border-white/15 bg-slate-900/95 p-2 text-[12px] whitespace-normal text-white shadow-xl light:border-slate-200 light:bg-white light:text-slate-800">
                  <button
                    onClick={() => {
                      onToggleAuto();
                      setAutoMenuOpen(false);
                    }}
                    aria-pressed={autoPlay}
                    className={`rounded-lg px-2 py-1.5 text-left font-bold ${autoPlay ? "bg-sky-500/30 text-sky-50 light:bg-sky-100 light:text-sky-800" : "bg-white/10 light:bg-slate-100"}`}
                  >
                    🤖 자동 {autoPlay ? "켜짐 — 눌러서 끄기" : "꺼짐 — 눌러서 켜기"}
                  </button>
                  {onAutoOnStart && (
                    <button
                      onClick={() => onAutoOnStart(!autoOnStart)}
                      aria-pressed={autoOnStart}
                      className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] hover:bg-white/10 light:hover:bg-slate-100"
                      title="다음 판부터, 판이 시작되면 지금(마지막) 설정 그대로 자동이 켜져요"
                    >
                      <span>▶ 판 시작 때 자동 켜기</span>
                      <span className={autoOnStart ? "text-emerald-300 light:text-emerald-600" : "opacity-40"}>{autoOnStart ? "ON" : "OFF"}</span>
                    </button>
                  )}
                  <p className="px-1 pt-1 text-[10px] font-semibold text-white/50 light:text-slate-400">AI에게 맡길 것</p>
                  {shownParts.map((part) => (
                    <button
                      key={part}
                      onClick={() => onAutoParts?.(autoParts.includes(part) ? autoParts.filter((p) => p !== part) : [...autoParts, part])}
                      aria-pressed={autoParts.includes(part)}
                      className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-left hover:bg-white/10 light:hover:bg-slate-100"
                    >
                      <span>{AUTO_PART_LABEL[part]}</span>
                      <span className={autoParts.includes(part) ? "text-emerald-300 light:text-emerald-600" : "opacity-40"}>{autoParts.includes(part) ? "ON" : "OFF"}</span>
                    </button>
                  ))}
                  {autoParts.includes("build") && onAutoGambleSave && (
                    <div className="flex flex-col gap-1 rounded-lg bg-white/5 px-2 py-1.5 light:bg-slate-50">
                      <span className="text-[10px] font-semibold text-white/60 light:text-slate-500">💎 도박은 보석이 이만큼 모이면 한꺼번에</span>
                      <div className="grid grid-cols-4 gap-1 text-[10px]">
                        {AUTO_GAMBLE_SAVE.map((n) => (
                          <button
                            key={n}
                            onClick={() => onAutoGambleSave(n)}
                            aria-pressed={autoGambleSave === n}
                            className={`rounded-md border py-0.5 ${autoGambleSave === n ? "border-sky-300 bg-sky-400/25 text-sky-50 light:border-sky-400 light:bg-sky-50 light:text-sky-800" : "border-white/15 light:border-slate-300"}`}
                          >
                            {n === 1 ? "바로" : `💎${n}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {autoParts.includes("upgrade") && onAutoUpgradeGold && (
                    <div className="flex flex-col gap-1 rounded-lg bg-white/5 px-2 py-1.5 light:bg-slate-50">
                      <span className="text-[10px] font-semibold text-white/60 light:text-slate-500">⬆️ 강화는 골드가 이만큼 있을 때만</span>
                      <div className="grid grid-cols-5 gap-1 text-[10px]">
                        {AUTO_UPGRADE_MIN_GOLD.map((g) => (
                          <button
                            key={g}
                            onClick={() => onAutoUpgradeGold(g)}
                            aria-pressed={autoUpgradeGold === g}
                            className={`rounded-md border py-0.5 font-mono ${autoUpgradeGold === g ? "border-amber-300 bg-amber-400/25 text-amber-100 light:border-amber-400 light:bg-amber-50 light:text-amber-800" : "border-white/15 light:border-slate-300"}`}
                          >
                            {g === 0 ? "항상" : g >= 1000 ? `${g / 1000}k` : g}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="mt-1 grid grid-cols-3 gap-1 text-[11px]">
                    {(
                      [
                        ["전부", AUTO_PARTS],
                        ["소환만", ["build"]],
                        ["합성만", ["merge"]],
                      ] as const
                    ).map(([label, parts]) => (
                      <button key={label} onClick={() => onAutoParts?.([...parts])} className="rounded-md border border-white/15 py-1 hover:border-white/40 light:border-slate-300">
                        {label}
                      </button>
                    ))}
                  </div>
                  {onAutoPresets && (
                    <div className="mt-1 flex flex-col gap-1 border-t border-white/10 pt-1.5 light:border-slate-200">
                      <span className="px-1 text-[10px] font-semibold text-white/50 light:text-slate-400">📌 내 프리셋 (맡길 일 + 조건)</span>
                      {autoPresets.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {autoPresets.map((p, i) => (
                            <span
                              key={`${p.name}-${i}`}
                              className={`flex items-center rounded-full border text-[11px] ${sameAutoConfig(p, autoConfig) ? "border-emerald-300 bg-emerald-500/20 text-emerald-50 light:border-emerald-400 light:bg-emerald-50 light:text-emerald-800" : "border-white/15 light:border-slate-300"}`}
                            >
                              <button
                                onClick={() => onAutoConfig?.({ parts: [...p.parts], upgradeMinGold: p.upgradeMinGold, gambleSave: p.gambleSave })}
                                className="py-0.5 pr-1 pl-2"
                                title={`이 프리셋 적용 — ${describeAutoConfig(p)}`}
                              >
                                {p.name}
                              </button>
                              <button
                                onClick={() => {
                                  navigator.clipboard
                                    ?.writeText(autoPresetLink(p))
                                    .then(() => {
                                      setCopiedPreset(p.name);
                                      window.setTimeout(() => setCopiedPreset((n) => (n === p.name ? null : n)), 1500);
                                    })
                                    .catch(() => {});
                                }}
                                className="py-0.5 pr-1 opacity-60 hover:opacity-100"
                                aria-label={`${p.name} 프리셋 공유 링크 복사`}
                                title="친구에게 보낼 링크 복사"
                              >
                                {copiedPreset === p.name ? "✓" : "🔗"}
                              </button>
                              <button onClick={() => onAutoPresets(autoPresets.filter((_, k) => k !== i))} className="py-0.5 pr-1.5 opacity-50 hover:opacity-100" aria-label={`${p.name} 프리셋 삭제`}>
                                ✕
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <form
                        className="flex gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const name = presetName.trim().slice(0, AUTO_PRESET_NAME_MAX);
                          if (!name) return;
                          // Same name overwrites; otherwise append (oldest dropped past the cap).
                          onAutoPresets(upsertAutoPreset(autoPresets, { name, ...autoConfig }));
                          setPresetName("");
                        }}
                      >
                        <input
                          value={presetName}
                          onChange={(e) => setPresetName(e.target.value)}
                          maxLength={AUTO_PRESET_NAME_MAX}
                          placeholder="지금 설정 이름"
                          className="min-w-0 flex-1 rounded-md border border-white/15 bg-black/30 px-1.5 py-0.5 text-[11px] text-white placeholder:text-white/30 light:border-slate-300 light:bg-white light:text-slate-900"
                        />
                        <button type="submit" disabled={!presetName.trim()} className="rounded-md border border-white/20 px-2 text-[11px] font-semibold disabled:opacity-40 light:border-slate-300">
                          저장
                        </button>
                      </form>
                    </div>
                  )}
                  {autoParts.length === 0 && <p className="px-1 text-[10px] text-amber-300 light:text-amber-600">맡길 것이 없어서 켜도 아무것도 안 해요.</p>}
                </div>
              )}
            </span>
          )}
          {canWebgl && (
            <button
              onClick={toggleView}
              title={view === "3d" ? "평면(2D) 보드로 보기" : "입체(3D) 보드로 보기"}
              className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] hover:border-white/30 light:border-slate-300"
            >
              {view === "3d" ? "🖼️" : "🧊"}
              <span className="hidden sm:inline"> {view === "3d" ? "2D로" : "3D로"}</span>
            </button>
          )}
          <button
            onClick={() => setGuide((g) => GUIDE_CYCLE[(GUIDE_CYCLE.indexOf(g) + 1) % GUIDE_CYCLE.length])}
            title="빈 칸마다 길을 얼마나 덮는지(%) 보여줘요 — ★가 가장 좋은 자리. 누를 때마다 자동(2·3·5웨이브까지) → 항상 ON → OFF"
            className={`rounded-full border px-2 py-0.5 text-[11px] ${guideShown ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200 light:border-emerald-400 light:bg-emerald-50 light:text-emerald-700" : "border-white/15 hover:border-white/30 light:border-slate-300"}`}
          >
            🧭<span className="hidden sm:inline"> 가이드</span> {typeof guide === "number" ? `~W${guide}` : guide === "on" ? "ON" : "OFF"}
          </button>
          <span className="relative">
            <button
              onClick={() => setFxMenuOpen((o) => !o)}
              aria-expanded={fxMenuOpen}
              title="타격감 연출 설정"
              className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] hover:border-white/30 light:border-slate-300"
            >
              ⚙️
            </button>
            {fxMenuOpen && (
              <div className="absolute top-7 right-0 z-30 flex w-44 flex-col gap-1 rounded-xl border border-white/15 bg-slate-900/95 p-2 text-[12px] text-white shadow-xl light:border-slate-200 light:bg-white light:text-slate-800">
                <p className="px-1 text-[10px] font-semibold text-white/50 light:text-slate-400">타격감 연출</p>
                {(
                  [
                    ["shake", "📳 화면 흔들림"],
                    ["numbers", "🔢 데미지 숫자 (내 보드)"],
                    ["hitstop", "⏸️ 보스 처치 멈춤"],
                    ["slowmo", "🎬 슬로모션 (광폭 보스·신화)"],
                    ["skills", "✨ 스킬 이펙트"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setFxPrefs((p) => ({ ...p, [key]: !p[key] }))}
                    aria-pressed={fxPrefs[key]}
                    className="flex items-center justify-between rounded-lg px-2 py-1 hover:bg-white/10 light:hover:bg-slate-100"
                  >
                    <span>{label}</span>
                    <span className={`rounded-full px-1.5 text-[10px] font-bold ${fxPrefs[key] ? "bg-emerald-500/30 text-emerald-200 light:text-emerald-700" : "bg-white/10 text-white/50 light:bg-slate-100 light:text-slate-400"}`}>
                      {fxPrefs[key] ? "ON" : "OFF"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </span>
          <SuiteSoundHud suite={getMergeDefenseBgm} icon="🏰" label="Fortress Pulse" preview="preview" showSfx={false} />
          {state.augments && (
            <button onClick={() => setAugBookOpen(true)} title="✨ 증강 비교 — 모두의 증강과 다음 증강 시각" className="rounded-full border border-fuchsia-300/40 px-2 py-0.5 text-[11px] hover:border-fuchsia-300/80 light:border-fuchsia-300">
              ✨<span className="hidden sm:inline"> 증강</span>
            </button>
          )}
          <button onClick={() => setRulebookOpen(true)} className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] hover:border-white/30 light:border-slate-300">
            📖<span className="hidden sm:inline"> 룰</span>
          </button>
        </span>
      </div>

      {/* Opponents */}
      <div className="flex justify-center gap-2">
        {others.map((seat) => {
          const b = state.boards[seat];
          const oppLoad = fieldLoad(b);
          const oppLimit = boardLimit(state, b);
          const l = Math.min(1, oppLoad / oppLimit);
          return (
            <div
              key={seat}
              onClick={() => versus && seat !== mySeat && b.alive && setTarget(seat)}
              className={`flex w-[min(32%,170px)] flex-col gap-0.5 rounded-lg ${versus && seat === target ? "ring-2 ring-rose-400 ring-offset-2 ring-offset-transparent" : ""} ${versus && seat !== mySeat ? "cursor-pointer" : ""}`}
            >
              <div className="flex items-center gap-1 text-[11px] text-white/70 light:text-slate-600">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: SEAT_COLORS[seat] }} />
                <span className="truncate"><SeatName>{names[seat] ?? ""}</SeatName></span>
                {seat === mySeat && <span className="text-white/55">(나)</span>}
                {versus && seat === target && <span className="ml-auto text-[10px] font-bold text-rose-300">🎯</span>}
              </div>
              <canvas
                ref={(el) => {
                  miniRefs.current[seat] = el;
                }}
                className="aspect-[400/280] w-full rounded-lg"
              />
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10 light:bg-slate-200">
                <div className={`h-full ${l > 0.75 ? "bg-rose-500" : l > 0.5 ? "bg-amber-400" : "bg-emerald-400"}`} style={{ width: `${l * 100}%` }} />
              </div>
              <div className="flex items-center justify-between gap-1 font-mono text-[10px] leading-tight">
                {b.alive ? (
                  <>
                    <span className="text-white/70 light:text-slate-600">👾 몬스터</span>
                    <span className={`font-bold ${l > 0.75 ? "animate-pulse text-rose-300 light:text-rose-600" : l > 0.5 ? "text-amber-300 light:text-amber-600" : "text-white/80 light:text-slate-700"}`}>
                      {oppLoad}
                      <span className="text-rose-300/90 light:text-rose-600">/{oppLimit}마리</span>
                    </span>
                  </>
                ) : (
                  <span className="w-full text-center font-sans font-bold text-rose-300/80 light:text-rose-600">💀 탈락</span>
                )}
              </div>
              {state.augments && (b.augments?.length ?? 0) > 0 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setAugBookOpen(true);
                  }}
                  aria-label={`${names[seat]}의 증강 보기`}
                  className="text-left"
                >
                  <AugmentChips ids={b.augments} compact />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* 유닛 대결: send a unit / buy monsters — kept up here, beside the target picker, so the site's 🎲 button never covers it on mobile. */}
      {versus && (
        <div className="flex flex-col gap-1 rounded-xl border border-rose-400/25 bg-rose-950/30 px-2 py-1.5 light:border-rose-200 light:bg-rose-50">
          <div className="flex items-center justify-between text-[11px] text-rose-100/80 light:text-rose-700">
            <span className="font-bold">⚔️ 공격 → {target !== null ? names[target] : "-"}</span>
            <span className="opacity-80">{me.sendCd > 0 ? `재사용 ${sendCdSec}초` : state.wave < 1 ? "1웨이브부터" : `보낼 때마다 가격의 ${Math.round(SEND_INCOME.rate * 100)}%가 웨이브 수입으로`}</span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            <button
              disabled={!canSend}
              onClick={() => {
                if (selected === null || target === null) return;
                onAction({ type: "send", slot: selected, to: target });
              }}
              title={`고른 유닛의 복제본을 골드로 보내요 — 내 유닛은 그대로 남고, 가격의 ${Math.round(SEND_INCOME.rate * 100)}%만큼 웨이브 수입이 늘어요`}
              className="flex flex-col items-center rounded-lg bg-gradient-to-b from-rose-500 to-red-800 py-1 text-white shadow-[0_3px_0_#7f1d1d] transition active:translate-y-0.5 active:shadow-none disabled:opacity-40"
            >
              <span className="text-[13px] leading-tight font-black">⚔️ 보내기</span>
              <span className="font-mono text-[9px] font-semibold opacity-85">{sendPrice === null ? "유닛 선택" : `🪙${sendPrice}`}</span>
            </button>
            {HIRE_KINDS.map((kind) => {
              const def = HIRES[kind];
              const price = hireCost(kind, state.wave);
              const locked = state.wave < def.minWave;
              const ok = interactive && me.sendCd === 0 && state.wave >= 1 && !locked && me.gold >= price && target !== null;
              return (
                <button
                  key={kind}
                  disabled={!ok}
                  title={def.desc}
                  onClick={() => target !== null && onAction({ type: "hire", mob: kind, to: target })}
                  className="flex flex-col items-center rounded-lg border border-rose-300/25 bg-black/30 py-1 text-white transition hover:border-rose-300/60 disabled:opacity-40 light:border-rose-200 light:bg-white light:text-slate-900"
                >
                  <span className="text-[13px] leading-tight">{def.emoji}</span>
                  <span className="text-[9px] leading-tight font-bold">{def.name}</span>
                  <span className="font-mono text-[9px] opacity-75">{locked ? `W${def.minWave}~` : `🪙${price}`}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main board */}
      <div
        className={
          view === "3d"
            ? "relative aspect-[400/280] w-full overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1120_75%)] shadow-[0_10px_30px_-12px_rgba(0,0,0,0.8)] light:bg-[radial-gradient(ellipse_at_50%_35%,#e2e8f0_0%,#94a3b8_80%)]"
            : "relative"
        }
      >
        {view === "3d" && <canvas ref={glRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />}
        <canvas
          ref={mainRef}
          className={view === "3d" ? "absolute inset-0 h-full w-full touch-none" : "aspect-[400/280] w-full touch-none rounded-2xl shadow-[0_10px_30px_-12px_rgba(0,0,0,0.8)]"}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            dragFromRef.current = null;
            setDropTarget(null);
          }}
        />
        {interactive && stunnedCount > 0 && (
          <button
            onClick={() => onAction({ type: "wake" })}
            disabled={me.gold < wakeNow}
            className="absolute top-2 right-2 animate-pulse rounded-full border border-amber-200/70 bg-gradient-to-b from-amber-400 to-orange-600 px-3 py-1.5 text-xs font-black text-white shadow-lg transition active:scale-95 disabled:animate-none disabled:opacity-50"
            title="광폭화한 보스에게 기절당한 타워를 모두 바로 깨워요"
          >
            ⚡ 기절 해제 ×{stunnedCount} <span className="font-mono">🪙{wakeNow}</span>
          </button>
        )}
        {resolvedView !== mySeat && (
          <div className="pointer-events-none absolute top-2 left-2 rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-white">
            👀 {names[resolvedView]} 관전 중
          </div>
        )}
        {interactive && me.augOffer && (
          <AugmentPicker board={me} tick={state.tick} previews={augPreviews} onPick={(id) => {
              audio.playAugPick();
              onAction({ type: "augment", id });
            }}
            onReroll={() => {
              audio.playAugReroll();
              onAction({ type: "reroll" });
            }}
          />
        )}
        {introOn && <MapIntro map={sanitizeMap(state.map)} random={randomMap} best={mapBest} difficulty={sanitizeDifficulty(state.difficulty)} />}
        {selectedMob &&
          (() => {
            const info = MOB_INFO[selectedMob.kind];
            const p = pathPoint(selectedMob.trav);
            const hpPct = Math.max(0, Math.min(1, selectedMob.hp / selectedMob.maxHp));
            const speed = selectedMob.speed * (selectedMob.slowT > 0 ? 1 - selectedMob.slowPct : 1);
            const pct = (v: number) => `${Math.round(v * 100)}%`;
            const tip =
              info.armor - info.resist >= 0.15 ? "✨ 마법 타워가 잘 통해요" : info.resist - info.armor >= 0.15 ? "⚔️ 물리 타워가 잘 통해요" : null;
            // On the left half of the board the card sits right, and vice versa, so it never covers the monster.
            const side = p.x < BOARD_W / 2 ? "right-1.5" : "left-1.5";
            return (
              <>
                <span
                  className="pointer-events-none absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_10px_rgba(255,255,255,0.8)] motion-safe:animate-pulse"
                  style={{ left: `${(p.x / BOARD_W) * 100}%`, top: `${(p.y / BOARD_H) * 100}%` }}
                />
                <div className={`absolute top-1.5 ${side} z-10 w-48 rounded-xl border border-white/20 bg-slate-950/90 p-2 text-left text-[11px] text-white shadow-xl backdrop-blur-sm`}>
                  <div className="flex items-center justify-between gap-1">
                    <b className="truncate text-xs">
                      {selectedMob.unitKind ? UNITS[selectedMob.unitKind].emoji : info.emoji} {info.name}
                      {selectedMob.grade ? ` ${GRADE_NAMES[selectedMob.grade]}` : ""}
                      {selectedMob.rage ? " 😡" : ""}
                    </b>
                    <button onClick={() => setSelectedMobId(null)} className="px-1 text-white/60 hover:text-white" aria-label="몬스터 정보 닫기">
                      ✕
                    </button>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/15">
                    <div className="h-full rounded-full bg-rose-500" style={{ width: `${hpPct * 100}%` }} />
                  </div>
                  <p className="mt-0.5 font-mono">
                    ❤️ {Math.ceil(selectedMob.hp).toLocaleString()} / {selectedMob.maxHp.toLocaleString()}
                  </p>
                  <div className="mt-1 grid grid-cols-2 gap-1">
                    <span className="rounded-md bg-orange-500/20 px-1 py-0.5 whitespace-nowrap" title="물리 피해(🏹 궁수·⚡ 번개)를 이만큼 덜 받아요">
                      🛡️ 방어력 <b>{pct(info.armor)}</b>
                    </span>
                    <span className="rounded-md bg-violet-500/25 px-1 py-0.5 whitespace-nowrap" title="마법 피해(🔮 마법사·❄️ 서리·☠️ 독)를 이만큼 덜 받아요">
                      ✨ 마저 <b>{pct(info.resist)}</b>
                    </span>
                  </div>
                  <p className="mt-1 text-white/75">
                    👟 속도 {Math.round(speed)}
                    {selectedMob.slowT > 0 && <span className="text-sky-300"> · ❄️ 둔화 {pct(selectedMob.slowPct)}</span>}
                    {selectedMob.poisonT > 0 && <span className="text-emerald-300"> · ☠️ 독 {fmt1(selectedMob.poisonDps)}/초</span>}
                    {(selectedMob.burnT ?? 0) > 0 && <span className="text-orange-300"> · 🔥 화상 {fmt1(selectedMob.burnDps ?? 0)}/초</span>}
                    {(selectedMob.bleedT ?? 0) > 0 && <span className="text-red-300"> · 🩸 출혈 {fmt1(selectedMob.bleedDps ?? 0)}/초</span>}
                    {(selectedMob.stunT ?? 0) > 0 && <span className="text-yellow-200"> · 💫 기절</span>}
                    {(selectedMob.vulnT ?? 0) > 0 && <span className="text-rose-300"> · 🎯 취약 +{pct(selectedMob.vulnPct ?? 0)}</span>}
                  </p>
                  {info.trait && <p className="mt-0.5 break-keep text-white/60">{info.trait}</p>}
                  {tip && <p className="mt-0.5 font-semibold text-amber-200">{tip}</p>}
                </div>
              </>
            );
          })()}
        {banner && (
          <div key={banner.key} className="pointer-events-none absolute inset-x-0 top-[38%] hidden justify-center px-4 sm:flex">
            <div className={`animate-[md-pop_0.35s_ease-out] rounded-2xl border px-4 py-2 text-center shadow-lg backdrop-blur-sm ${bannerTone[banner.tone]}`}>
              <p className="text-base font-black sm:text-lg">{banner.text}</p>
              {banner.sub && <p className="text-[11px] opacity-80">{banner.sub}</p>}
            </div>
          </div>
        )}
        {/* Boss-level news also lights the board frame, so it reads without sound and without the banner. */}
        {banner?.tone === "boss" && (
          <div key={`glow-${banner.key}`} className="pointer-events-none absolute inset-0 rounded-2xl ring-4 ring-amber-400/80 shadow-[inset_0_0_24px_rgba(168,85,247,0.55)] motion-safe:animate-pulse" />
        )}
        {/* Phones: only boss-wave news stays on the board, as a thin one-line strip at the bottom edge (clear of the 📜 tab). */}
        {banner?.tone === "boss" && (
          <div
            key={`boss-${banner.key}`}
            className="pointer-events-none absolute bottom-2 left-2 right-12 flex items-center gap-1 truncate rounded-lg border border-amber-300/50 bg-gradient-to-r from-purple-800/75 to-amber-700/70 px-2 py-0.5 text-[10px] leading-tight text-amber-50 shadow sm:hidden"
          >
            <b className="shrink-0">{banner.text}</b>
            {banner.sub && <span className="truncate opacity-85">· {banner.sub}</span>}
          </div>
        )}
        <EventLog entries={eventLog} />
      </div>
      </div>

      {/* right half in wide fullscreen: scrolls inside instead of pushing the page down */}
      <div ref={sideRef} className={wideFs ? "flex flex-col gap-2 overflow-y-auto" : "contents"}>
      {/* My stats */}
      <div className="flex flex-col gap-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 light:border-slate-200 light:bg-white">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-white/80 light:text-slate-700">
            👾 내 길의 몬스터{" "}
            <b className={`font-mono text-sm ${loadPct > 0.75 ? "text-rose-300 light:text-rose-600" : loadPct > 0.5 ? "text-amber-300 light:text-amber-600" : "text-white light:text-slate-900"}`}>{load}</b>
            마리
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 font-black ${loadPct > 0.75 ? "animate-pulse border-rose-300 bg-rose-600 text-white" : "border-rose-400/60 bg-rose-500/20 text-rose-200 light:border-rose-300 light:bg-rose-50 light:text-rose-600"}`}
            title={`종류와 상관없이 몬스터 1마리 = 1 · ${state.limit ? "방장이 정한 기준" : "인원별 기본 기준"}`}
          >
            💀 {limit}마리 되면 탈락
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <div className="relative h-3 flex-1 overflow-hidden rounded-full bg-white/10 light:bg-slate-200">
            <div
              className={`h-full transition-[width] duration-200 ${loadPct > 0.75 ? "animate-pulse bg-rose-500" : loadPct > 0.5 ? "bg-amber-400" : "bg-emerald-400"}`}
              style={{ width: `${loadPct * 100}%` }}
            />
          </div>
          <span className={`w-14 text-right font-mono font-bold ${loadPct > 0.75 ? "text-rose-300 light:text-rose-600" : "text-white light:text-slate-900"}`}>
            {load}/<span className="text-rose-300 light:text-rose-600">{limit}</span>
          </span>
        </div>
        <p className="text-[10px] leading-tight text-white/45 light:text-slate-400">보스·전쟁군주는 졸개를 다 부르면 광폭화해 타워를 기절시켜요 · 골렘은 쓰러지면 2마리로 갈라져요</p>
        {state.augments && (
          <button onClick={() => setAugBookOpen(true)} className="flex flex-wrap items-center gap-1 text-left text-[10px] text-white/60 light:text-slate-500" title="✨ 증강 비교 열기">
            <span className="font-semibold">✨ 증강</span>
            {me.augments?.length ? <AugmentChips ids={me.augments} /> : <span>웨이브 {"3·10·18"} 시작 때 한 장씩 골라요</span>}
            <span className="text-[10px] underline decoration-dotted opacity-70">비교</span>
          </button>
        )}
        <div className="flex items-center justify-between text-sm font-bold text-white light:text-slate-900">
          <span className="relative">
            <span key={goldPop?.key ?? 0} className={`inline-block ${goldPop ? "animate-[md-gold-glow_0.6s_ease-out] text-amber-300 light:text-amber-600" : ""}`}>
              🪙 {Math.floor(me.gold)}
            </span>
            {goldPop && (
              <span
                key={`${goldPop.key}-${goldPop.amount}`}
                className="pointer-events-none absolute -top-4 left-full ml-1 animate-[md-gold-rise_1.2s_ease-out_forwards] whitespace-nowrap rounded-full bg-amber-400/90 px-1.5 text-[11px] font-black text-amber-950 shadow"
              >
                +{goldPop.amount}
                {goldPop.bonus && <span className="ml-0.5 text-[9px] font-bold">웨이브 보너스</span>}
              </span>
            )}
          </span>
          {versus && (
            <span className="text-xs font-semibold text-amber-200/80 light:text-amber-700" title="보내기·몬스터 구매로 쌓인 수입 — 웨이브마다 보너스와 함께 들어와요">
              💰 +{me.income ?? 0}/W
            </span>
          )}
          <GemGuide board={me} wave={state.wave} />
          <span className="text-xs font-semibold text-white/60 light:text-slate-500" title="이만큼 처치하면 다음 상대에게 정예 몬스터를 보내요">
            🔥 {me.sendMeter}/{SEND_EVERY}
          </span>
          <span className="text-xs font-semibold text-white/60 light:text-slate-500">⚔️ {me.kills}</span>
        </div>
      </div>

      <p className="min-h-[1rem] text-center text-xs text-white/70 light:text-slate-600">
        {selectedUnit ? (
          <>
            <span style={{ color: GRADE_COLORS[selectedUnit.grade] }}>{GRADE_NAMES[selectedUnit.grade]}</span> <TowerName kind={selectedUnit.kind} /> — {UNITS[selectedUnit.kind].desc}
            {selectedUnit.grade < MAX_GRADE ? " · 같은 유닛을 눌러 합성 · 빈 칸을 눌러 이동" : " · 최고 등급 · 빈 칸을 눌러 이동"}
            {(() => {
              const st = unitStats(selectedUnit, me);
              return (
                <span className="mt-1 flex flex-wrap justify-center gap-1 text-[11px]">
                  <span className="rounded-full bg-white/10 px-2 py-0.5 light:bg-slate-100">⚔️ 공격력 <b>{fmt1(st.dmg)}</b> ({st.type})</span>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 light:bg-slate-100">⏱️ 공속 <b>{st.perSec.toFixed(2)}</b>회/초</span>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 light:bg-slate-100">🎯 사거리 <b>{Math.round(st.range)}</b></span>
                  <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-amber-100 light:bg-amber-100 light:text-amber-800">💥 초당 피해 <b>{fmt1(st.dps)}</b></span>
                  {SKILL_IDS.filter((id) => SKILLS[id].kind === selectedUnit.kind).map((id) => {
                    const sk = SKILLS[id];
                    const on = unitSkills(selectedUnit).includes(id);
                    return (
                      <span
                        key={id}
                        title={sk.mythic ? `${sk.desc} · 신화: ${sk.mythic}` : sk.desc}
                        className={`rounded-full px-2 py-0.5 ${on ? "bg-fuchsia-500/25 text-fuchsia-100 light:bg-fuchsia-100 light:text-fuchsia-800" : "bg-white/5 text-white/55 light:bg-slate-50 light:text-slate-400"}`}
                      >
                        {sk.emoji} {sk.name}
                        {on ? (selectedUnit.grade >= MAX_GRADE && sk.mythic ? " ✦" : "") : ` 🔒${GRADE_NAMES[sk.grade]}`}
                      </span>
                    );
                  })}
                </span>
              );
            })()}
          </>
        ) : buildSlot !== null ? (
          "🏗️ 이 칸에 건설해요 — 소환 또는 도박을 누르세요 (점선 원 = 사거리)"
        ) : (
          "빈 칸을 눌러 건설 위치를 고르세요 · 유닛을 끌어서 옮기거나 같은 유닛 위에 놓아 합성"
        )}
      </p>

      {/* Actions — a usable button gets a white ring + soft pulse so it's obvious at a glance. */}
      <div className={`grid gap-2 ${sellable ? "grid-cols-[1.25fr_1.25fr_1fr_1fr]" : "grid-cols-[2fr_1fr_1fr]"}`}>
        <button
          disabled={!canSummon}
          onClick={() => buildSlot !== null && onAction({ type: "summon", slot: buildSlot })}
          className={`rounded-xl bg-gradient-to-b from-amber-400 to-orange-600 py-3 text-sm font-black text-white shadow-[0_4px_0_#9a3412] transition active:translate-y-0.5 active:shadow-none disabled:opacity-40 ${canSummon ? READY_RING : ""}`}
        >
          🎲 소환 <span className="font-mono">🪙{cost}</span>
          <span className="block text-[10px] font-semibold">{freeSlots === 0 ? "자리 없음 — 합성하세요" : buildSlot === null ? "빈 칸을 먼저 선택" : "선택한 칸에 건설"}</span>
        </button>
        {sellable && selectedUnit && (
          <button
            type="button"
            onClick={() => {
              if (sellArm === selected) {
                onAction({ type: "sell", slot: selected! });
                setSelected(null);
                setSellArm(null);
                return;
              }
              const slot = selected;
              setSellArm(slot);
              window.setTimeout(() => setSellArm((a) => (a === slot ? null : a)), 2500);
            }}
            title={`골드로 쓴 금액(🪙${selectedUnit.paid ?? 0})의 80%를 돌려받아요 · 💎도박으로 뽑은 몫은 환급 없음 · 강화 레벨은 그대로`}
            className={`rounded-xl py-3 text-sm font-black text-white transition active:translate-y-0.5 active:shadow-none ${
              sellArm === selected
                ? "bg-gradient-to-b from-rose-500 to-red-700 shadow-[0_4px_0_#7f1d1d] motion-safe:animate-pulse"
                : "bg-gradient-to-b from-yellow-400 to-amber-600 shadow-[0_4px_0_#92400e]"
            }`}
          >
            <span className="block whitespace-nowrap">{sellArm === selected ? "정말 판매?" : "💰 판매"}</span>
            <span className="block font-mono whitespace-nowrap">+🪙{sellValue(selectedUnit, me)}</span>
            <span className="block text-[10px] leading-tight font-semibold break-keep opacity-90">
              {sellArm === selected ? "한 번 더 누르기" : (selectedUnit.paid ?? 0) === 0 ? "💎도박 유닛 환급 없음" : "쓴 골드 80%"}
            </span>
          </button>
        )}
        <button
          disabled={!canGamble}
          title={`💎 도박 확률 — ${GAMBLE_ODDS_TEXT}`}
          onClick={() => buildSlot !== null && onAction({ type: "gamble", slot: buildSlot })}
          className={`rounded-xl bg-gradient-to-b from-sky-400 to-indigo-600 py-3 text-xs font-black text-white shadow-[0_4px_0_#312e81] transition active:translate-y-0.5 active:shadow-none disabled:opacity-40 ${canGamble ? READY_RING : ""}`}
        >
          💎 도박 <span className="font-mono">💎{GAMBLE_COST}</span>
          <span className="block text-[10px] font-semibold opacity-80">{me.gems < GAMBLE_COST ? `보석 부족 · 보스 잡으면 +💎2` : `전설 ${GAMBLE_ODDS.find((o) => o.grade === 4)?.pct}% · 꽝 ${GAMBLE_ODDS.find((o) => o.grade === 0)?.pct}%`}</span>
        </button>
        <button
          disabled={!canMergeNow}
          onClick={() => {
            const [a, b] = pairs[0];
            onAction({ type: "merge", a, b });
            setSelected(null);
          }}
          className={`rounded-xl bg-gradient-to-b from-fuchsia-400 to-purple-700 py-3 text-xs font-black text-white shadow-[0_4px_0_#581c87] transition active:translate-y-0.5 active:shadow-none disabled:opacity-40 ${canMergeNow ? READY_RING : ""}`}
        >
          🔀 합성 <span className="rounded bg-emerald-400/90 px-1 text-[10px] whitespace-nowrap text-emerald-950">무료</span>
          <span className="block text-[10px] font-semibold opacity-80">{pairs.length}쌍 가능</span>
        </button>
      </div>

      {/* Upgrades */}
      <div className="grid grid-cols-5 gap-1">
        {UNIT_KINDS.map((kind) => {
          const level = me.upgrades[kind];
          const maxed = level >= MAX_UPGRADE;
          const price = upgradeCost(level);
          return (
            <button
              key={kind}
              disabled={!interactive || maxed || me.gold < price}
              onClick={() => onAction({ type: "upgrade", kind })}
              title={`${UNITS[kind].emoji} ${UNITS[kind].name} 강화 Lv.${level}${maxed ? " (MAX)" : ` → ${level + 1}: 공격력 +15%`} · ${DAMAGE_TYPE_LABEL[UNITS[kind].dmgType]} 피해 · ${UNITS[kind].desc}`}
              className={`${interactive && !maxed && me.gold >= price ? READY_RING : ""} relative flex min-w-0 flex-col items-center rounded-lg border border-white/10 bg-white/5 pt-1 pb-1.5 text-white transition hover:border-white/30 disabled:opacity-55 light:border-slate-200 light:bg-white light:text-slate-900`}
              style={{ boxShadow: `inset 0 -3px 0 ${UNITS[kind].color}` }}
            >
              {onBoard[kind] > 0 && (
                <span className="absolute -top-1.5 -right-1 rounded-full bg-slate-900 px-1 text-[9px] font-bold text-white ring-1 ring-white/30" title={`내 보드에 ${onBoard[kind]}개`}>
                  ×{onBoard[kind]}
                </span>
              )}
              <span className="text-base leading-none">{UNITS[kind].emoji}</span>
              <TowerName kind={kind} emoji={false} wrap className="my-0.5 max-w-full text-center text-[10px] leading-tight sm:text-[11px]" />
              <span className="text-[10px] font-bold">Lv.{level}</span>
              <span className="font-mono text-[10px] opacity-70">{maxed ? "MAX" : `🪙${price}`}</span>
            </button>
          );
        })}
      </div>

      <p className="-mt-0.5 text-center text-[10px] break-keep text-white/50 light:text-slate-500">
        ⚔️ 물리:{" "}
        {UNIT_KINDS.filter((k) => UNITS[k].dmgType === "physical").map((k) => (
          <TowerName key={k} kind={k} className="mx-0.5 text-[10px]" />
        ))}{" "}
        (방어력에 막힘) &nbsp;|&nbsp; ✨ 마법:{" "}
        {UNIT_KINDS.filter((k) => UNITS[k].dmgType === "magic").map((k) => (
          <TowerName key={k} kind={k} className="mx-0.5 text-[10px]" />
        ))}{" "}
        (마법 저항에 막힘)
      </p>

      {/* Board-wide upgrades */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          disabled={!interactive || focusLevel >= FOCUS_MAX || me.gold < focusCost(focusLevel)}
          onClick={() => onAction({ type: "focus" })}
          title="🎯 집중: 모든 타워의 치명타 확률 +3%p, 치명타 배율 +0.15 (단계마다)"
          className={`flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-left text-white transition hover:border-white/30 disabled:opacity-40 light:border-slate-200 light:bg-white light:text-slate-900 ${!interactive || focusLevel >= FOCUS_MAX || me.gold < focusCost(focusLevel) ? "" : READY_RING}`}
          style={{ boxShadow: "inset 0 -3px 0 #facc15" }}
        >
          <span className="flex flex-col leading-tight">
            <span className="text-[12px] font-bold">🎯 집중 {focusLevel}/{FOCUS_MAX}</span>
            <span className="text-[10px] opacity-70">
              치명타 {Math.round((critStats(focusLevel).chance + augTotals(me.augments).crit) * 100)}% ×{(critStats(focusLevel).mult + augTotals(me.augments).critMult).toFixed(2)}
            </span>
          </span>
          <span className="font-mono text-[10px] opacity-80">{focusLevel >= FOCUS_MAX ? "MAX" : `🪙${focusCost(focusLevel)}`}</span>
        </button>
        <button
          disabled={!interactive || braceLevel >= BRACE_MAX || me.gold < braceCost(braceLevel)}
          onClick={() => onAction({ type: "brace" })}
          title="🛡️ 결속: 광폭화 보스의 기절 시간을 단계마다 25%씩 줄여요 · 3단계(MAX)는 유닛 대결 콤보 견제 면역"
          className={`flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-left text-white transition hover:border-white/30 disabled:opacity-40 light:border-slate-200 light:bg-white light:text-slate-900 ${!interactive || braceLevel >= BRACE_MAX || me.gold < braceCost(braceLevel) ? "" : READY_RING}`}
          style={{ boxShadow: "inset 0 -3px 0 #94a3b8" }}
        >
          <span className="flex flex-col leading-tight">
            <span className="text-[12px] font-bold">🛡️ 결속 {braceLevel}/{BRACE_MAX}</span>
            <span className="text-[10px] opacity-70">
              기절 {(stunTicks(braceLevel) / 20).toFixed(1)}초{versus && braceLevel >= BRACE_MAX ? " · 견제 면역" : ""}
            </span>
          </span>
          <span className="font-mono text-[10px] opacity-80">{braceLevel >= BRACE_MAX ? "MAX" : `🪙${braceCost(braceLevel)}`}</span>
        </button>
      </div>
      </div>

      {rulebookOpen && <RulebookModal onClose={() => setRulebookOpen(false)} />}
      {augBookOpen && <AugmentBook state={state} mySeat={mySeat} names={names} onClose={() => setAugBookOpen(false)} />}
    </div>
  );
}
