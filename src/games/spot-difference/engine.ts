/**
 * Pure "틀린 그림 찾기" (Spot the Difference) rules engine — no React, no
 * timers, no DOM. Two team-battle modes share one reducer:
 *
 *  - "builtin": detailed themed SVG scenes (themeScenes.ts) whose 5 diffs
 *    are drawn per match from a larger mutation pool via the seeded RNG.
 *    (The original three fixed-answer shape scenes, scenes.ts, were retired
 *    2026-09-30 once ten themes existed.)
 *  - "photo": the host's own uploaded photo. There is no object-detection
 *    step — instead `generatePhotoDiffSpots` deterministically derives N
 *    click-hit regions (position + which visual "damage" effect to render
 *    there) purely from the shared RNG seed, so every client computes the
 *    identical answer key from the same seed without needing to transmit it
 *    separately (same "derive, don't duplicate" principle as every other
 *    engine's `startGame(seed)"). The actual pixel manipulation (applying
 *    that effect to the photo) is a rendering concern, done in
 *    PhotoStageCanvas.tsx — this file only ever produces coordinates.
 *
 * Scoring is a **team total**, never a turn-by-turn duel: every seat is
 * assigned to team "A" or "B" at `startGame`, and any seat on a team can
 * click at any time — a correct click credits that seat's whole team, not
 * just the clicker (rulebook §3-C "실시간 총합 경쟁"). Winner = whichever
 * team found more spots when the last stage clears or the timer runs out;
 * a tie is a genuine co-win (see `computeTeamRankings`).
 *
 * Same online-multiplayer trust model as every other game here: every
 * connected client holds the FULL state and replays the same
 * `EngineAction`s from a shared seed — no server authority. The one thing
 * that would normally read the wall clock (the wrong-click penalty lock,
 * and the match timer) instead takes its timestamp from the action payload
 * itself (`atMs`, captured by the acting client) so replay stays
 * deterministic across every device — the same trick already used for RNG
 * seeds elsewhere in this project.
 */

export type SeatIndex = number;
export type TeamId = "A" | "B";
/** Upload-mode effects first; the last four are the 📷 실사 사진 pack's realistic, feathered edits (photoPack.ts). */
export type EffectKind = "hue" | "invert" | "blur" | "mosaic" | "mirror" | "tint" | "grayscale" | "enlarge" | "rotate" | "recolor" | "clone";

/** 1 = 🙋 혼자 하기: the lone seat is team A, racing the clock (see `isSoloMatch`). */
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export const WRONG_CLICK_PENALTY_MS = 2000;
export const HINTS_PER_TEAM = 2;
export const MIN_PHOTO_DIFFS = 3;
export const MAX_PHOTO_DIFFS = 10;
export const DEFAULT_TIMER_SECONDS = 90;

/**
 * Bonus rounds (2026-11-16). Builtin mode only — each one reuses a themed
 * scene's art + mutation pool with a twist, so no new artwork is needed:
 *  - mirror: the right panel is the left one flipped horizontally (the board
 *    converts clicks on it back to unflipped coordinates before emitting).
 *  - memory: the original shows alone for MEMORY_PREVIEW_MS, then hides; the
 *    changed picture appears and you click its differences from memory.
 *  - fade: both pictures blur a little more every second (FADE_FULL_MS).
 *  - same: one reference + SAME_CANDIDATES look-alikes; exactly one is
 *    identical. A `pick` action, not a click; first correct team scores
 *    SAME_POINTS, a wrong pick locks the seat for SAME_WRONG_PENALTY_MS and
 *    publicly crosses that candidate out (helping the rival — guess at a cost).
 * Preview/fade timing is UI-local (from each device's own arrival at the
 * stage), not engine-enforced — same "small drift is harmless UX" stance as
 * the match clock.
 */
export type StageKind = "classic" | "mirror" | "memory" | "fade" | "same";
export type BonusKind = Exclude<StageKind, "classic">;
export const BONUS_KINDS: BonusKind[] = ["mirror", "memory", "fade", "same"];
export const MAX_BONUS_ROUNDS = BONUS_KINDS.length;
/** Each bonus round's found difference is worth this many points (classic = 1). */
export const BONUS_POINTS_PER_SPOT = 2;
export const SAME_POINTS = 3;
export const SAME_CANDIDATES = 4;
export const SAME_MUTATIONS_PER_DECOY = 2;
export const SAME_WRONG_PENALTY_MS = 4000;
export const MEMORY_PREVIEW_MS = 5000;
export const MEMORY_DIFFS = 3;
export const FADE_FULL_MS = 30000;
/** Seconds added to the configured match timer per bonus round. */
export const BONUS_EXTRA_SECONDS = 30;

import { tallyAdd, type StatTally } from "@/games/shared/statTally";
import { findThemeScene, pickThemeMutations, THEME_DIFFS_PER_STAGE, THEME_SCENES, themeSpotId, type ThemeScene } from "./themeScenes";
import { findPhotoScene, PHOTO_PACK, pickGallerySpots, type PhotoPackScene } from "./photoPack";

/** Every scene the builtin mode can chain — one per theme. */
export const BUILTIN_STAGE_POOL_SIZE = THEME_SCENES.length;
/** Every real photo the 📷 실사 사진 mode can chain. */
export const GALLERY_STAGE_POOL_SIZE = PHOTO_PACK.length;
/** 🎁 kinds a photo stage supports — `same` needs four rendered look-alikes, which only the drawn themes provide. */
export const GALLERY_BONUS_KINDS: BonusKind[] = ["mirror", "memory", "fade"];

/** Deterministic PRNG + shuffle, shared across every engine — see src/lib/rng.ts. */
import { seededRng, shuffle } from "@/lib/rng";
export { seededRng };
import { botTier, clampBotLevel, pickByLevel, type BotLevel, type BotTier, type ScoredCandidate } from "@/games/shared/bot/botDifficulty";

export interface Spot {
  id: string;
  xPct: number;
  yPct: number;
  rPct: number;
}

export interface PhotoDiffSpot extends Spot {
  effect: EffectKind;
  intensity: number;
  /** `clone` only: where the replacement patch is copied from, relative to the spot (% of width / height). */
  dxPct?: number;
  dyPct?: number;
}

export const EFFECT_KINDS: EffectKind[] = ["hue", "invert", "blur", "mosaic", "mirror", "tint", "grayscale"];

/**
 * Deterministically derives `count` non-overlapping click-hit regions from
 * `seed` alone — the whole "answer key" for photo mode. Pure function, no
 * image data needed: rendering (PhotoStageCanvas.tsx) applies the named
 * `effect` to whatever photo the host uploaded, at these same coordinates.
 */
export function generatePhotoDiffSpots(seed: number, count: number): PhotoDiffSpot[] {
  const clamped = Math.min(Math.max(count, MIN_PHOTO_DIFFS), MAX_PHOTO_DIFFS);
  // Offset from the room's main seed so photo-spot placement doesn't
  // correlate with anything else ever derived from the same seed.
  const rng = seededRng(seed + 1_000_003);
  const spots: PhotoDiffSpot[] = [];
  let attempts = 0;
  while (spots.length < clamped && attempts < clamped * 200) {
    attempts++;
    const xPct = 12 + rng() * 76;
    const yPct = 12 + rng() * 76;
    const rPct = 6 + rng() * 3;
    const tooClose = spots.some((s) => Math.hypot(s.xPct - xPct, s.yPct - yPct) < (s.rPct + rPct) * 1.4);
    if (tooClose) continue;
    const effect = EFFECT_KINDS[Math.floor(rng() * EFFECT_KINDS.length)];
    const intensity = 0.5 + rng() * 0.5;
    spots.push({ id: `photo-${spots.length}`, xPct, yPct, rPct, effect, intensity });
  }
  return spots;
}

export interface StageResult {
  spots: Spot[];
  /** spotId -> which team found it. */
  foundBy: Record<string, TeamId>;
  /** Absent on pre-bonus snapshots = "classic". */
  kind?: StageKind;
  /** Points per found spot (absent = 1). */
  points?: number;
  /** `same` only: active mutation ids per candidate (the identical one is []). */
  candidates?: string[][];
  /** `same` only: candidate index -> seat whose wrong pick crossed it out. */
  wrongPicks?: Record<number, SeatIndex>;
}

export function stageKind(stage: StageResult | undefined): StageKind {
  return stage?.kind ?? "classic";
}

export const SAME_SPOT_PREFIX = "same:";

/** builtin = drawn themes, gallery = bundled real photos (photoPack.ts), photo = the host's upload. */
export type StageSource = { kind: "builtin" } | { kind: "gallery" } | { kind: "photo"; imageDataUrl: string };

export interface ActiveHint {
  team: TeamId;
  spotId: string;
}

export interface SpotDifferenceState {
  playerCount: number;
  /** seat -> team, fixed for the whole match. */
  teamOf: Record<SeatIndex, TeamId>;
  source: StageSource;
  /** builtin: theme id per stage; gallery: photo id per stage (photoPack.ts). Empty for an upload. */
  builtinSceneIds: string[];
  stages: StageResult[];
  currentStageIndex: number;
  /** Configured total match duration — the countdown itself ticks client-side (see useCountdown.ts pattern); this is just the agreed length. */
  timerSeconds: number;
  timeUp: boolean;
  /** seat -> timestamp (ms) until which that seat's clicks are ignored. */
  penalties: Record<SeatIndex, number>;
  /** seat -> where that seat's most recent wrong click landed, so every board can flash a ❌ there (bots included). Optional for older snapshots. */
  lastMiss?: Record<SeatIndex, { xPct: number; yPct: number; atMs: number }>;
  hints: Record<TeamId, number>;
  activeHint: ActiveHint | null;
  phase: "playing" | "gameOver";
  /** Personal-stats counters (src/games/shared/statTally.ts) — see spot-difference/stats.ts. */
  statTally?: StatTally;
}

export type EngineAction =
  | { type: "click"; seat: SeatIndex; xPct: number; yPct: number; atMs: number }
  | { type: "pick"; seat: SeatIndex; index: number; atMs: number }
  | { type: "useHint"; team: TeamId; atMs: number }
  | { type: "timeUp" };

/** 🙋 혼자 하기 — one seat, no rival team: scored as a clear/time-up run, not a team duel. */
export function isSoloMatch(state: Pick<SpotDifferenceState, "playerCount">): boolean {
  return state.playerCount === 1;
}

/** Alternating A/B/A/B/... seat assignment — the only team-split policy this engine offers (see README limitations). */
export function defaultTeamAssignment(playerCount: number): Record<SeatIndex, TeamId> {
  const teamOf: Record<SeatIndex, TeamId> = {};
  for (let seat = 0; seat < playerCount; seat++) teamOf[seat] = seat % 2 === 0 ? "A" : "B";
  return teamOf;
}

export interface StartGameOptions {
  source: StageSource;
  /** Builtin mode only — how many scenes to chain, clamped to [1, BUILTIN_STAGE_POOL_SIZE]. */
  stageCount?: number;
  /** Builtin mode only — themes the host just played (oldest first); they're ordered after every fresh theme. See `nextRecentSceneIds`. */
  recentSceneIds?: string[];
  /** Photo mode only — how many diff regions to generate, clamped to [MIN_PHOTO_DIFFS, MAX_PHOTO_DIFFS]. */
  diffCount?: number;
  /** Builtin mode only — how many bonus rounds (0..MAX_BONUS_ROUNDS), each a distinct kind. */
  bonusRounds?: number;
  /** Configured base timer; BONUS_EXTRA_SECONDS per bonus round is added on top. */
  timerSeconds?: number;
  teamAssignment?: Record<SeatIndex, TeamId>;
}

export function startGame(playerCount: number, seed: number, options: StartGameOptions): SpotDifferenceState {
  if (playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new Error(`Unsupported player count: ${playerCount}`);
  }
  const rng = seededRng(seed);
  const teamOf = options.teamAssignment ?? defaultTeamAssignment(playerCount);

  let stages: StageResult[];
  const builtinSceneIds: string[] = [];
  if (options.source.kind === "builtin") {
    // Recently played themes (host's deck, broadcast in the start payload so
    // every client orders identically) go to the back, oldest first.
    const recent = (options.recentSceneIds ?? []).filter((id) => findThemeScene(id));
    const shuffledThemes = shuffle(
      THEME_SCENES.map((t) => t.id),
      rng,
    );
    const order = [
      ...shuffledThemes.filter((id) => !recent.includes(id)),
      ...recent.filter((id, i) => recent.indexOf(id) === i),
    ];
    const count = Math.min(Math.max(options.stageCount ?? 1, 1), BUILTIN_STAGE_POOL_SIZE);
    const bonusCount = Math.min(Math.max(Math.floor(options.bonusRounds ?? 0), 0), MAX_BONUS_ROUNDS, BUILTIN_STAGE_POOL_SIZE - count);
    const classicIds = order.slice(0, count);
    const bonusIds = order.slice(count, count + bonusCount);
    // Classic picks are drawn first so a no-bonus match is identical to the pre-bonus engine for the same seed.
    const classicStages: StageResult[] = classicIds.map((id) => {
      const theme = findThemeScene(id)!;
      const spots = pickThemeMutations(theme, rng).map((m) => ({ id: themeSpotId(theme.id, m.id), xPct: m.xPct, yPct: m.yPct, rPct: m.rPct }));
      return { spots, foundBy: {} };
    });
    const kinds = bonusCount > 0 ? shuffle([...BONUS_KINDS], rng).slice(0, bonusCount) : [];
    const bonusStages = bonusIds.map((id, i) => buildBonusStage(findThemeScene(id)!, kinds[i], rng));
    // Interleave: classic, bonus, classic, bonus, ... leftover bonuses at the end.
    stages = [];
    for (let i = 0; i < Math.max(classicStages.length, bonusStages.length); i++) {
      if (classicStages[i]) {
        stages.push(classicStages[i]);
        builtinSceneIds.push(classicIds[i]);
      }
      if (bonusStages[i]) {
        stages.push(bonusStages[i]);
        builtinSceneIds.push(bonusIds[i]);
      }
    }
  } else if (options.source.kind === "gallery") {
    const recent = (options.recentSceneIds ?? []).filter((id) => findPhotoScene(id));
    const shuffled = shuffle(
      PHOTO_PACK.map((p) => p.id),
      rng,
    );
    const order = [...shuffled.filter((id) => !recent.includes(id)), ...recent.filter((id, i) => recent.indexOf(id) === i)];
    const count = Math.min(Math.max(options.stageCount ?? 1, 1), GALLERY_STAGE_POOL_SIZE);
    const bonusCount = Math.min(Math.max(Math.floor(options.bonusRounds ?? 0), 0), GALLERY_BONUS_KINDS.length, GALLERY_STAGE_POOL_SIZE - count);
    const classicIds = order.slice(0, count);
    const bonusIds = order.slice(count, count + bonusCount);
    const classicStages: StageResult[] = classicIds.map((id) => ({ spots: pickGallerySpots(findPhotoScene(id)!, rng, THEME_DIFFS_PER_STAGE), foundBy: {} }));
    const kinds = bonusCount > 0 ? shuffle([...GALLERY_BONUS_KINDS], rng).slice(0, bonusCount) : [];
    const bonusStages = bonusIds.map((id, i) => buildGalleryBonusStage(findPhotoScene(id)!, kinds[i], rng));
    stages = [];
    for (let i = 0; i < Math.max(classicStages.length, bonusStages.length); i++) {
      if (classicStages[i]) {
        stages.push(classicStages[i]);
        builtinSceneIds.push(classicIds[i]);
      }
      if (bonusStages[i]) {
        stages.push(bonusStages[i]);
        builtinSceneIds.push(bonusIds[i]);
      }
    }
  } else {
    const diffCount = options.diffCount ?? 5;
    stages = [{ spots: generatePhotoDiffSpots(seed, diffCount), foundBy: {} }];
  }

  return {
    playerCount,
    teamOf,
    source: options.source,
    builtinSceneIds,
    stages,
    currentStageIndex: 0,
    timerSeconds: (options.timerSeconds ?? DEFAULT_TIMER_SECONDS) + BONUS_EXTRA_SECONDS * stages.filter((st) => stageKind(st) !== "classic").length,
    timeUp: false,
    penalties: {},
    hints: { A: HINTS_PER_TEAM, B: HINTS_PER_TEAM },
    activeHint: null,
    phase: "playing",
  };
}

function buildGalleryBonusStage(scene: PhotoPackScene, kind: BonusKind, rng: () => number): StageResult {
  const n = kind === "memory" ? MEMORY_DIFFS : THEME_DIFFS_PER_STAGE;
  return { kind, points: BONUS_POINTS_PER_SPOT, spots: pickGallerySpots(scene, rng, n), foundBy: {} };
}

function buildBonusStage(theme: ThemeScene, kind: BonusKind, rng: () => number): StageResult {
  if (kind === "same") {
    // Decoys each get their own SAME_MUTATIONS_PER_DECOY mutations, disjoint
    // from every other decoy (pools have 8+ candidates), so no two look alike.
    const decoyCount = SAME_CANDIDATES - 1;
    const pool = pickThemeMutations(theme, rng, decoyCount * SAME_MUTATIONS_PER_DECOY).map((m) => m.id);
    const decoys = Array.from({ length: decoyCount }, (_, i) => {
      const ids = pool.slice(i * SAME_MUTATIONS_PER_DECOY, (i + 1) * SAME_MUTATIONS_PER_DECOY);
      return ids.length > 0 ? ids : [pool[i % pool.length]];
    });
    const answer = Math.floor(rng() * SAME_CANDIDATES);
    const candidates = [...decoys];
    candidates.splice(answer, 0, []);
    return {
      kind,
      points: SAME_POINTS,
      candidates,
      wrongPicks: {},
      spots: [{ id: `${SAME_SPOT_PREFIX}${answer}`, xPct: 50, yPct: 50, rPct: 0 }],
      foundBy: {},
    };
  }
  const n = kind === "memory" ? MEMORY_DIFFS : THEME_DIFFS_PER_STAGE;
  const spots = pickThemeMutations(theme, rng, n).map((m) => ({ id: themeSpotId(theme.id, m.id), xPct: m.xPct, yPct: m.yPct, rPct: m.rPct }));
  return { kind, points: BONUS_POINTS_PER_SPOT, spots, foundBy: {} };
}

/** `same` stage: the identical candidate's index (-1 for any other stage). */
export function sameAnswerIndex(stage: StageResult): number {
  const id = stage.spots[0]?.id ?? "";
  return id.startsWith(SAME_SPOT_PREFIX) ? Number(id.slice(SAME_SPOT_PREFIX.length)) : -1;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function isLocked(state: SpotDifferenceState, seat: SeatIndex, atMs: number): boolean {
  const until = state.penalties[seat];
  return until !== undefined && atMs < until;
}

function click(state: SpotDifferenceState, seat: SeatIndex, xPct: number, yPct: number, atMs: number): SpotDifferenceState {
  if (state.phase !== "playing") return state;
  const team = state.teamOf[seat];
  if (!team) return state;
  if (isLocked(state, seat, atMs)) return state;

  const stage = state.stages[state.currentStageIndex];
  if (!stage) return state;
  if (stageKind(stage) === "same") return state; // answered with `pick`, not coordinates
  const hit = stage.spots.find((s) => Math.hypot(s.xPct - xPct, s.yPct - yPct) <= s.rPct);

  if (hit && stage.foundBy[hit.id]) {
    // Someone already found this one — a redundant confirmation, not a miss.
    return state;
  }
  if (!hit) {
    // Wrong click — lock this seat out per the rulebook §4 penalty option.
    return {
      ...state,
      penalties: { ...state.penalties, [seat]: atMs + WRONG_CLICK_PENALTY_MS },
      lastMiss: { ...state.lastMiss, [seat]: { xPct, yPct, atMs } },
      statTally: tallyAdd(state.statTally, seat, "missClicks"),
    };
  }

  return creditFind(state, stage, hit.id, team, seat);
}

function pick(state: SpotDifferenceState, seat: SeatIndex, index: number, atMs: number): SpotDifferenceState {
  if (state.phase !== "playing") return state;
  const team = state.teamOf[seat];
  if (!team || isLocked(state, seat, atMs)) return state;
  const stage = state.stages[state.currentStageIndex];
  if (!stage || stageKind(stage) !== "same" || !stage.candidates) return state;
  if (!Number.isInteger(index) || index < 0 || index >= stage.candidates.length) return state;
  if (stage.wrongPicks?.[index] !== undefined) return state; // already crossed out
  if (index === sameAnswerIndex(stage)) return creditFind(state, stage, stage.spots[0].id, team, seat);
  const newStage: StageResult = { ...stage, wrongPicks: { ...stage.wrongPicks, [index]: seat } };
  return {
    ...state,
    stages: state.stages.map((s, i) => (i === state.currentStageIndex ? newStage : s)),
    penalties: { ...state.penalties, [seat]: atMs + SAME_WRONG_PENALTY_MS },
    statTally: tallyAdd(state.statTally, seat, "missClicks"),
  };
}

/** Records `spotId` as found by `team`, then advances the stage / ends the match when it was the stage's last. */
function creditFind(state: SpotDifferenceState, stage: StageResult, spotId: string, team: TeamId, seat: SeatIndex): SpotDifferenceState {
  const foundBy = { ...stage.foundBy, [spotId]: team };
  const newStage: StageResult = { ...stage, foundBy };
  const stages = state.stages.map((s, i) => (i === state.currentStageIndex ? newStage : s));
  const activeHint = state.activeHint?.spotId === spotId ? null : state.activeHint;
  const stageCleared = Object.keys(foundBy).length >= newStage.spots.length;
  const statTally = tallyAdd(state.statTally, seat, "spotsFound");

  if (!stageCleared) {
    return { ...state, stages, activeHint, statTally };
  }
  const nextIndex = state.currentStageIndex + 1;
  if (nextIndex >= stages.length) {
    // Every stage's every spot found — immediate win per the rulebook's "스피드전" rule.
    return { ...state, stages, phase: "gameOver", activeHint: null, statTally };
  }
  return { ...state, stages, currentStageIndex: nextIndex, activeHint: null, statTally };
}

function applyHint(state: SpotDifferenceState, team: TeamId, atMs: number): SpotDifferenceState {
  void atMs; // no wall-clock effect, kept for symmetry with `click` and future cooldown rules
  if (state.phase !== "playing") return state;
  if ((state.hints[team] ?? 0) <= 0) return state;
  const stage = state.stages[state.currentStageIndex];
  if (!stage || stageKind(stage) === "same") return state; // a hint there would just name the answer
  const undiscovered = stage.spots.find((s) => !stage.foundBy[s.id]);
  if (!undiscovered) return state;
  return { ...state, hints: { ...state.hints, [team]: state.hints[team] - 1 }, activeHint: { team, spotId: undiscovered.id } };
}

function timeUp(state: SpotDifferenceState): SpotDifferenceState {
  if (state.phase !== "playing") return state;
  return { ...state, timeUp: true, phase: "gameOver" };
}

/** Single entry point applying any `EngineAction` to a state — the whole engine as one reducer. */
export function applyAction(state: SpotDifferenceState, action: EngineAction): SpotDifferenceState {
  switch (action.type) {
    case "click":
      return click(state, action.seat, action.xPct, action.yPct, action.atMs);
    case "pick":
      return pick(state, action.seat, action.index, action.atMs);
    case "useHint":
      return applyHint(state, action.team, action.atMs);
    case "timeUp":
      return timeUp(state);
    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export function computeTeamScores(state: SpotDifferenceState): Record<TeamId, number> {
  const scores: Record<TeamId, number> = { A: 0, B: 0 };
  for (const stage of state.stages) {
    for (const team of Object.values(stage.foundBy)) scores[team] += stage.points ?? 1;
  }
  return scores;
}

export function totalSpotCount(state: SpotDifferenceState): number {
  return state.stages.reduce((sum, s) => sum + s.spots.length, 0);
}

export function foundSpotCount(state: SpotDifferenceState): number {
  return state.stages.reduce((sum, s) => sum + Object.keys(s.foundBy).length, 0);
}

export interface RankedTeam {
  team: TeamId;
  rank: number;
  score: number;
}

/** Higher team total wins; equal totals are a genuine co-win (both rank 1) — same convention as No Thanks's `computeRankings`. */
export function computeTeamRankings(state: SpotDifferenceState): RankedTeam[] {
  const scores = computeTeamScores(state);
  const entries = (["A", "B"] as TeamId[]).map((team) => ({ team, score: scores[team] }));
  return entries
    .map((entry) => ({ ...entry, rank: 1 + entries.filter((o) => o.score > entry.score).length }))
    .sort((a, b) => a.rank - b.rank);
}

/** Per-seat ranking, for feeding `GameCompletionResult` — every seat inherits its team's rank. */
export function computeRankings(state: SpotDifferenceState): { seat: SeatIndex; rank: number }[] {
  // Solo has no rival to out-score: a full clear is the "win", running out of time is not.
  if (isSoloMatch(state)) return [{ seat: 0, rank: foundSpotCount(state) >= totalSpotCount(state) ? 1 : 2 }];
  const rankOf: Record<TeamId, number> = { A: 0, B: 0 };
  for (const t of computeTeamRankings(state)) rankOf[t.team] = t.rank;
  return Object.entries(state.teamOf).map(([seat, team]) => ({ seat: Number(seat), rank: rankOf[team] }));
}

// ---------------------------------------------------------------------------
// AI bot support (ARCHITECTURE.md §7) — getValidMoves / scoreMove /
// chooseBotAction(state, seat, level, rng?). Information fairness: every
// spot's real coordinates are already public in `state` for every seat (the
// rulebook's whole premise is a shared visible board), so unlike every other
// game here there's no hidden information to accidentally leak.
//
// Genre exception (documented in HANDOFF.md/ARCHITECTURE.md §7.5): this is
// a real-time free-for-all, not a turn-based game — every connected seat
// may click at any moment, there is no single "active seat". `getValidMoves`
// therefore needs a wall-clock `atMs` to evaluate the same penalty-lock
// guard `click` itself uses (module doc: `atMs` travels inside actions, not
// read internally, to keep `applyAction` pure) — this is the one engine
// query function in the project that isn't itself wall-clock-free, mirroring
// the exception this game's own `EngineAction`s already carry. Because there
// is no discrete "whose turn is it", `<Game>Game.tsx` cannot use the shared
// `useBotAutoplay` hook (built around exactly one pending decision at a
// time) — it runs its own repeating per-bot-seat timer instead (see
// SpotDifferenceGame.tsx).
// ---------------------------------------------------------------------------

/** A synthetic off-target click, safely outside every possible spot's radius (spots only ever live in the 12–88% band with a single-digit rPct, see `generatePhotoDiffSpots`/`themeScenes.ts`, whose test keeps every candidate clear of the edges) — lets novice-tier bots occasionally whiff a real wrong click, same as a distracted human. */
const MISS_XPCT = 2;
const MISS_YPCT = 2;

export function getValidMoves(state: SpotDifferenceState, seat: SeatIndex, atMs: number): EngineAction[] {
  if (state.phase !== "playing") return [];
  const team = state.teamOf[seat];
  if (!team) return [];
  if (isLocked(state, seat, atMs)) return [];
  const stage = state.stages[state.currentStageIndex];
  if (!stage) return [];
  if (stageKind(stage) === "same") {
    if (Object.keys(stage.foundBy).length > 0) return [];
    return (stage.candidates ?? [])
      .map((_, index) => index)
      .filter((index) => stage.wrongPicks?.[index] === undefined)
      .map((index): EngineAction => ({ type: "pick", seat, index, atMs }));
  }
  const undiscovered = stage.spots.filter((s) => !stage.foundBy[s.id]);
  if (undiscovered.length === 0) return [];
  const moves: EngineAction[] = undiscovered.map((s) => ({ type: "click", seat, xPct: s.xPct, yPct: s.yPct, atMs }));
  moves.push({ type: "click", seat, xPct: MISS_XPCT, yPct: MISS_YPCT, atMs });
  return moves;
}

/**
 * Higher = more desirable for the bot. Tiers per ARCHITECTURE.md §7.5:
 * novice scores every real spot only barely above the miss candidate, so
 * `pickByLevel`'s own high mistake rate at low levels does most of the
 * "occasionally whiffs" work. core/expert never deliberately whiff; expert
 * (Lv.8-10, per the task brief) additionally prioritizes whichever spot its
 * own team currently has an active hint on (a "sure thing" already
 * highlighted for teammates) over an unhinted one.
 */
export function scoreMove(state: SpotDifferenceState, seat: SeatIndex, move: EngineAction, tier: BotTier): number {
  const stage = state.stages[state.currentStageIndex];
  if (move.type === "pick") {
    const right = stage ? move.index === sameAnswerIndex(stage) : false;
    if (tier === "novice") return right ? 1 : 0;
    return right ? 10 : -1000;
  }
  if (move.type !== "click") return 0;
  const hit = stage?.spots.find((s) => Math.hypot(s.xPct - move.xPct, s.yPct - move.yPct) <= s.rPct);

  if (tier === "novice") return hit ? 1 : 0;
  if (!hit) return -1000; // core/expert never deliberately whiff

  if (tier === "core") return 10;
  const team = state.teamOf[seat];
  const hinted = state.activeHint !== null && state.activeHint.team === team && state.activeHint.spotId === hit.id;
  return 10 + (hinted ? 50 : 0);
}

/**
 * `atMs` defaults to the real wall clock — bot judgment is local UX only,
 * outside the engine's determinism contract (§1), same exemption
 * `pass`/`revealInfluence`'s seeded mid-cascade draws use in coup.
 */
export function chooseBotAction(
  state: SpotDifferenceState,
  seat: SeatIndex,
  level: BotLevel,
  rng: () => number = Math.random,
  atMs: number = Date.now(),
): EngineAction | null {
  const moves = getValidMoves(state, seat, atMs);
  if (moves.length === 0) return null;
  const tier = botTier(level);
  const candidates: ScoredCandidate<EngineAction>[] = moves.map((move) => ({ move, score: scoreMove(state, seat, move, tier) }));
  return pickByLevel(candidates, level, rng);
}

// ---------------------------------------------------------------------------
// Humanized scanning pace (2026-09-29). The old per-seat timer clicked every
// 0.7–1.8s straight onto a spot's exact center, so a bot "found" the first
// difference before a human had even taken in the picture. Instead each bot
// now waits a human scan time before each find (longer for the first find of
// a stage), sometimes clicks near-but-off a real spot (a genuine wrong click
// that takes the engine's own WRONG_CLICK_PENALTY_MS lock), then "stares" for
// a stun pause. The Lv.1–10 picker maps onto four pacing tiers.
// ---------------------------------------------------------------------------

export type BotPaceTier = "easy" | "normal" | "hard" | "master";

export interface BotPacing {
  firstFindMs: [number, number];
  nextFindMs: [number, number];
  missClickChance: number;
  stunMs: number;
}

export const BOT_PACING: Record<BotPaceTier, BotPacing> = {
  easy: { firstFindMs: [9000, 15000], nextFindMs: [7000, 12000], missClickChance: 0.35, stunMs: 3000 },
  normal: { firstFindMs: [5500, 9000], nextFindMs: [4000, 7000], missClickChance: 0.18, stunMs: 2000 },
  hard: { firstFindMs: [3500, 5500], nextFindMs: [2500, 4000], missClickChance: 0.07, stunMs: 1000 },
  master: { firstFindMs: [2000, 3500], nextFindMs: [1500, 2500], missClickChance: 0.02, stunMs: 500 },
};

export function botPaceTier(level: BotLevel): BotPaceTier {
  const l = clampBotLevel(level);
  if (l <= 3) return "easy";
  if (l <= 6) return "normal";
  if (l <= 8) return "hard";
  return "master";
}

/** Human-like "scan the picture" delay before the bot's next attempt. Roughly bell-shaped (mean of two uniforms) inside the tier's range. */
export function botScanDelayMs(level: BotLevel, firstOfStage: boolean, rng: () => number = Math.random): number {
  const cfg = BOT_PACING[botPaceTier(level)];
  const [min, max] = firstOfStage ? cfg.firstFindMs : cfg.nextFindMs;
  return Math.floor(min + ((rng() + rng()) / 2) * (max - min));
}

/**
 * Extra wait before a bot's first attempt on a bonus stage: a memory round
 * hides the changed picture during its preview, and comparing four
 * thumbnails against a reference takes longer than one side-by-side pair.
 */
export function botBonusFirstDelayMs(kind: StageKind): number {
  if (kind === "memory") return MEMORY_PREVIEW_MS;
  if (kind === "same") return 3000;
  return 0;
}

export type HumanizedBotDecision =
  | { kind: "find"; action: EngineAction }
  | { kind: "miss"; action: EngineAction; stunMs: number };

/**
 * One humanized bot attempt: either a near-miss wrong click beside a real
 * undiscovered spot (never inside any spot's radius) or a find with a small
 * touch jitter that stays inside the target's radius. Expert-level bots still
 * prefer their own team's hinted spot, same as `scoreMove`. Returns null when
 * the seat can't act (locked, not playing, nothing left).
 */
export function chooseHumanizedBotAction(
  state: SpotDifferenceState,
  seat: SeatIndex,
  level: BotLevel,
  rng: () => number = Math.random,
  atMs: number = Date.now(),
): HumanizedBotDecision | null {
  if (state.phase !== "playing") return null;
  const team = state.teamOf[seat];
  if (!team || isLocked(state, seat, atMs)) return null;
  const stage = state.stages[state.currentStageIndex];
  if (!stage) return null;
  const cfg = BOT_PACING[botPaceTier(level)];
  if (stageKind(stage) === "same") {
    if (Object.keys(stage.foundBy).length > 0) return null;
    const answer = sameAnswerIndex(stage);
    const wrong = (stage.candidates ?? []).map((_, i) => i).filter((i) => i !== answer && stage.wrongPicks?.[i] === undefined);
    // Comparing four thumbnails is harder than spotting one change — bots guess wrong more often here.
    if (wrong.length > 0 && rng() < Math.min(0.85, cfg.missClickChance * 2 + 0.1)) {
      const index = wrong[Math.floor(rng() * wrong.length)];
      return { kind: "miss", action: { type: "pick", seat, index, atMs }, stunMs: cfg.stunMs };
    }
    return { kind: "find", action: { type: "pick", seat, index: answer, atMs } };
  }
  const remaining = stage.spots.filter((s) => !stage.foundBy[s.id]);
  if (remaining.length === 0) return null;

  if (rng() < cfg.missClickChance) {
    const near = remaining[Math.floor(rng() * remaining.length)];
    for (let attempt = 0; attempt < 12; attempt++) {
      const xPct = Math.min(95, Math.max(5, near.xPct + (rng() - 0.5) * 18));
      const yPct = Math.min(95, Math.max(5, near.yPct + (rng() - 0.5) * 18));
      if (!stage.spots.some((s) => Math.hypot(s.xPct - xPct, s.yPct - yPct) <= s.rPct)) {
        return { kind: "miss", action: { type: "click", seat, xPct, yPct, atMs }, stunMs: cfg.stunMs };
      }
    }
    return { kind: "miss", action: { type: "click", seat, xPct: MISS_XPCT, yPct: MISS_YPCT, atMs }, stunMs: cfg.stunMs };
  }

  const hinted =
    botTier(level) === "expert" && state.activeHint?.team === team
      ? remaining.find((s) => s.id === state.activeHint?.spotId)
      : undefined;
  const target = hinted ?? remaining[Math.floor(rng() * remaining.length)];
  const jitter = Math.min(2, target.rPct * 0.4);
  const xPct = target.xPct + (rng() - 0.5) * 2 * jitter;
  const yPct = target.yPct + (rng() - 0.5) * 2 * jitter;
  return { kind: "find", action: { type: "click", seat, xPct, yPct, atMs } };
}
