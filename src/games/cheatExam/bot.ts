import { pickByLevel, type BotLevel, type ScoredCandidate } from "@/games/shared/bot/botDifficulty";
import { AIDS, CHOICES, COLS, QUESTION_BANK, TUNING, type AidKind } from "./data";
import {
  activeStudents,
  aidAccuracy,
  colOf,
  examView,
  noteTargets,
  pendingSeats,
  proctorOf,
  signalMult,
  subjectOf,
  suspicionOf,
  SUSPICION_PRIOR,
  type EngineAction,
  type GameState,
  type ProctorMove,
  type Quiz,
  type Seat,
  type StudentMove,
  type Watch,
} from "./engine";

/**
 * Bots for both roles. They only ever look at `examView(state, seat)` — the
 * same thing a human on that seat gets — so a bot 감독관 can't peek at real
 * 흔적 and a bot 수험생 can't read the 감독관's pick.
 */

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

/** Chance the bot simply knows the answer to a (hard) quiz; otherwise it guesses 1 in 5. */
export function quizAccuracy(level: BotLevel): number {
  return Math.min(0.9, 0.15 + 0.03 * level);
}

/**
 * The real answer, for the bot's "do I know this?" roll. The answer key isn't in a seat's
 * view, so: the full state when the host/server hands it over, else the public question
 * bank (수학 from a view: unknown → the bot only ever guesses).
 */
function answerKey(full: GameState, v: GameState, seat: Seat): number {
  const fq = full.viewer === -1 ? full.quiz[seat] : null;
  if (fq && fq.answer >= 0) return fq.answer;
  const q: Quiz | null = v.quiz[seat];
  if (!q || q.subject === "math") return -1;
  const item = QUESTION_BANK[q.subject].find((x) => x.q === q.text && x.choices.length === q.choices.length && x.choices.every((c) => q.choices.includes(c)));
  return item ? q.choices.indexOf(item.choices[item.answer]) : -1;
}

type StudentChoice = { aid: AidKind } | StudentMove;

/** Chance a 감독관 spends a 🚨 card on a student with this 의심도. */
function accuseCurve(p: number): number {
  return Math.max(0, Math.min(1, (p - 0.5) / 0.25)) * 0.9;
}

/** Expected points a still-seated student earns per remaining beat (used as "what a catch costs me later"). */
const FUTURE_PER_BEAT = 2;

function studentCandidates(v: GameState, seat: Seat, level: BotLevel, rng: () => number, knows: boolean): ScoredCandidate<StudentChoice>[] {
  const subj = subjectOf(v);
  const cur = v.periodPts[seat];
  const beatsLeft = subj.beats - v.beat; // including this one
  const cards = v.cardsLeft;
  const cap = TUNING.periodCap;
  const active = activeStudents(v);
  const sharp = level >= 6;

  // where will the 감독관 look? a sharp bot expects the hottest 분단; a novice assumes it's random
  const heat = [0, 1, 2].map((c) => active.filter((s) => colOf(v, s) === c).reduce((a, s) => a + suspicionOf(v, s), 0));
  const heatTotal = heat.reduce((a, b) => a + b, 0) || 1;
  const pWatchMe = sharp ? 0.1 + 0.4 * (heat[colOf(v, seat)] / heatTotal) : 0.22;
  // the more 🚻 still unspent per beat left, the likelier the 감독관 waits in the hallway
  const pHall = sharp ? Math.min(0.6, 0.1 + 0.07 * active.filter((s) => !v.toiletUsed[s]).length * (6 / (beatsLeft + 1))) : 0.2;
  // the card already aimed at me this beat (decided from last beat's 부스럭)
  const pAccuseNow = cards > 0 ? (sharp ? accuseCurve(suspicionOf(v, seat)) : 0.12) : 0;
  const exposed = v.lastCheat[seat] >= v.beat - 1;
  const multOut = subj.signalMult * (subj.quietBeats && v.beat < subj.quietBeats ? (subj.quietMult ?? 1) : 1) * 0.8;
  const future = (beatsLeft - 1) * FUTURE_PER_BEAT;

  // a catch confiscates what cheating earned this 교시 (+ penalty); a 🟨 warned student is 🟥
  // expelled the second time and loses the whole 교시 and its future
  const warned = v.caughtTimes[seat] > 0;
  const atRisk = v.cheatPts[seat];
  const value = (g: number, cheat: boolean, sigP: number, witness: number, extraCatch = 0) => {
    const pts = Math.min(cap, cur + g);
    let keep = 1;
    if (cheat) {
      keep *= 1 - pWatchMe * witness; // 🚨 caught on the spot
      keep *= 1 - pAccuseNow;
      if (beatsLeft > 1 && cards > 0) {
        const pRustle = Math.min(0.95, sigP * multOut);
        keep *= 1 - (pRustle * (sharp ? 0.8 : 0.6) + (1 - pRustle) * 0.06); // next beat's 적발 still covers this one
      }
    } else if (exposed) keep *= 1 - pAccuseNow;
    keep *= 1 - extraCatch;
    const pCatch = 1 - keep;
    const lostPts = warned ? pts + future : atRisk + (cheat || extraCatch > 0 ? g : 0);
    return keep * (pts + future) + pCatch * (pts + future - lostPts - TUNING.catchPenalty);
  };

  // personal taste so a table of identical bots doesn't move as one herd
  const taste = level >= 4 ? 1.6 : 0.6;
  const jit = () => (rng() - 0.5) * taste;
  // each bot has a favourite moment for its 🚻 trip, so they don't all queue at the door
  const toiletBeat = (seat * 7 + v.period * 3) % subj.beats;
  const toiletTaste = v.beat === toiletBeat ? 1.2 : v.beat < toiletBeat ? -0.8 : 0.3;
  const pts = subj.solvePts;
  // "do I know this one?" — if so, copying buys nothing
  const own = knows ? 1 : 1 / CHOICES;
  const withAid = (aid: AidKind) => (knows ? 1 : aidAccuracy(v, seat, aid));
  const out: ScoredCandidate<StudentChoice>[] = [];
  out.push({ move: { kind: "solve", answer: -1 }, score: value(pts * own, false, 0, 0) + jit() });
  for (const aid of ["glance", "stretch"] as const) out.push({ move: { aid }, score: value(pts * withAid(aid), true, AIDS[aid].signal, AIDS[aid].witness) + jit() });
  if (!v.eraserUsed[seat]) {
    const searchRisk = v.searchesLeft <= 0 ? 0 : Math.min(0.3, (0.35 / Math.max(1, active.length)) * (0.6 + suspicionOf(v, seat)));
    // a sharp bot saves its one sure-fire memo for a question it can't crack
    const save = sharp && knows ? -2 : 0;
    out.push({ move: { aid: "eraser" }, score: value(pts, true, AIDS.eraser.signal, AIDS.eraser.witness, searchRisk) + save + jit() });
  }
  // 🤧 헛기침 미끼 — a sharp, clean bot sometimes baits a 🚨 card (억울함 보상)
  if (sharp && cards > 0 && !exposed && beatsLeft > 1) out.push({ move: { aid: "cough" }, score: value(pts * own, false, 0, 0) + 0.3 * TUNING.grievance * 0.4 - 1.5 + jit() });
  if (!v.toiletUsed[seat]) {
    // no 흔적 unless the 감독관 is in the hallway (then the phone counts as one)
    out.push({ move: { kind: "toilet" }, score: value(TUNING.toiletPts, false, 0, 0, pHall) + jit() + (level >= 4 ? toiletTaste : 0) });
  }
  // 📝 쪽지 — mostly a framing tool: hand the leader points *and* a fresh 흔적
  const targets = noteTargets(v, seat);
  if (targets.length > 0) {
    const lead = [...targets].sort((a, b) => v.scores[b] - v.scores[a])[0];
    const leaderBonus = v.scores[lead] >= Math.max(...v.scores) && v.scores[lead] > v.scores[seat] + 3 ? 1.2 : -0.8;
    out.push({ move: { kind: "note", target: lead }, score: value(TUNING.noteSenderPts, true, TUNING.signal.noteSend, TUNING.witness) + leaderBonus + jit() });
  }
  return out;
}

function proctorCandidates(v: GameState, seat: Seat, level: BotLevel, rng: () => number): ScoredCandidate<ProctorMove>[] {
  const subj = subjectOf(v);
  const active = activeStudents(v);
  const beatsLeft = subj.beats - v.beat;
  const p = new Map(active.map((s) => [s, suspicionOf(v, s)]));
  const catchV = TUNING.catchPts;

  // 🚨 적발: worth it when P(stick)·catch beats P(miss)·(penalty) — keep a card if it's early
  let accuse: Seat | null = null;
  if (v.cardsLeft > 0 && active.length > 0) {
    const best = [...active].sort((a, b) => p.get(b)! - p.get(a)! || a - b)[0];
    const pb = p.get(best)!;
    const ev = pb * catchV - (1 - pb) * TUNING.falsePenalty;
    const keepValue = v.cardsLeft >= beatsLeft ? 0 : level >= 7 ? 0.9 : 0.5;
    if (ev > keepValue) accuse = best;
    else if (level <= 3 && rng() < 0.1) accuse = active[Math.floor(rng() * active.length)];
  }

  // where to look — every option valued in expected 감독관 points
  const q = SUSPICION_PRIOR;
  const watches: { w: Watch; score: number }[] = [];
  for (let c = 0; c < COLS; c++) {
    const here = active.filter((s) => colOf(v, s) === c && s !== accuse);
    watches.push({ w: { kind: "col", col: c }, score: here.length * q * TUNING.witness * catchV });
  }
  // 교탁: a 부스럭 now sets up a likely 적발 next beat
  if (beatsLeft > 1) {
    watches.push({
      w: { kind: "front" },
      score: active.reduce((a, s) => a + q * Math.min(0.95, 0.32 * signalMult(v, { kind: "front" }, s, v.beat)) * 0.6 * catchV, 0) * (v.cardsLeft > 0 ? 1 : 0.2),
    });
  }
  // 복도: every unused 🚻 gets spent some beat — ~1/beatsLeft that it's this one
  const toiletOpen = active.filter((s) => !v.toiletUsed[s]).length;
  watches.push({ w: { kind: "hallway" }, score: (toiletOpen * 0.7 * catchV) / Math.max(1, beatsLeft) });
  if (v.searchesLeft > 0 && active.length > 0) {
    const t = [...active].sort((a, b) => p.get(b)! - p.get(a)! || a - b)[0];
    watches.push({ w: { kind: "search", target: t }, score: 0.45 * ((v.beat + 1) / subj.beats) * catchV });
  }
  // unpredictability even for experts — a fixed pattern is easy to dodge
  const jitter = level >= 4 ? 1.2 : 0.4;
  return watches.map(({ w, score }) => ({
    move: { watch: w, accuse: accuse !== null && w.kind === "search" && w.target === accuse ? null : accuse },
    score: score + rng() * jitter,
  }));
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel, rng: () => number = Math.random): EngineAction | null {
  const v = state.viewer === seat ? state : examView(state, seat);
  if (!pendingSeats(v).includes(seat)) return null;
  if (v.phase === "bell" || v.phase === "review") return { type: "READY", seat, stage: v.stage };
  if (v.phase !== "beat") return null;
  if (seat === proctorOf(v)) {
    const cands = proctorCandidates(v, seat, level, rng);
    if (cands.length === 0) return { type: "PROCTOR", seat, stage: v.stage, move: { watch: { kind: "front" }, accuse: null } };
    return { type: "PROCTOR", seat, stage: v.stage, move: pickByLevel(cands, level, rng) };
  }
  const key = answerKey(state, v, seat);
  const knows = key >= 0 && rng() < quizAccuracy(level);
  const guess = () => Math.floor(rng() * CHOICES);
  // step 2 of a 커닝: write down what the 도구 showed (unless I actually know it)
  if (v.aid[seat] !== null) {
    const hint = v.hint[seat];
    const answer = knows ? key : hint !== null ? hint : guess();
    return { type: "STUDENT", seat, stage: v.stage, move: { kind: "solve", answer } };
  }
  const pick = pickByLevel(studentCandidates(v, seat, level, rng, knows), level, rng);
  if ("aid" in pick) return { type: "AID", seat, stage: v.stage, aid: pick.aid };
  if (pick.kind === "solve") return { type: "STUDENT", seat, stage: v.stage, move: { kind: "solve", answer: knows ? key : guess() } };
  return { type: "STUDENT", seat, stage: v.stage, move: pick };
}
