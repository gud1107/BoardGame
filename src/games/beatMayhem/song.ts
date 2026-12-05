import { LANES, STYLE_IDS, type Difficulty, type StyleChoice, type StyleId } from "./data";
import { TUNES, chordOf, parseBar, type Kit, type TuneId } from "./tunes";

/**
 * 곡과 채보 만들기 (룰북 §3). 씨앗·라운드·스타일·난이도만으로 정해지므로 방장·손님이 같은 곡을
 * 각자 만든다 — 네트워크로 채보를 보내지 않는다.
 *
 * 곡 = 카운트인 1마디 + 인트로 2 + A 8 + B 8 + 브리지 4 + A′ 4 + B′ 8 = 35마디.
 * 멜로디를 먼저 만들고(마디마다 리듬 틀 + 음계 위 걸음), 그 음이 곧 노트가 된다 — 치는 박자가
 * 들리는 선율과 맞는다. 쉬움은 멜로디 일부만(8분음표 격자), 어려움은 더 빽빽한 리듬 + 동시치기.
 */

export interface StyleSpec {
  id: StyleId;
  name: string;
  emoji: string;
  bpm: number;
  /** 으뜸음 (MIDI) */
  root: number;
  scale: number[];
  /** 4마디 화음 진행들 (음계 도수) */
  progs: number[][];
  bass: string;
  chord: string;
  lead: string;
  desc: string;
  /** 명곡이면 멜로디 (그때 root·scale·progs는 안 쓴다) */
  tune?: TuneId;
  /** 명곡 원곡 정보 (룰북·설명) */
  credit?: string;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

export const STYLES: Record<StyleId, StyleSpec> = {
  polka: { id: "polka", name: "깡충 폴카", emoji: "🎪", bpm: 126, root: 62, scale: MAJOR, progs: [[0, 3, 4, 0], [0, 5, 3, 4]], bass: "upright", chord: "pizz", lead: "marimba", desc: "밝고 통통 튀는 126 BPM — 처음 하기 좋아요" },
  city: { id: "city", name: "밤의 도시", emoji: "🌃", bpm: 108, root: 57, scale: MINOR, progs: [[0, 5, 2, 6], [0, 3, 5, 4]], bass: "synthBass", chord: "epiano", lead: "lead", desc: "느긋한 108 BPM 신스 — 엇박이 많아요" },
  rush: { id: "rush", name: "드럼 러시", emoji: "🔥", bpm: 148, root: 52, scale: MINOR, progs: [[0, 0, 5, 6], [0, 2, 5, 4]], bass: "chipBass", chord: "stab", lead: "chip", desc: "148 BPM 질주 — 손이 바빠요" },
  mountain: { id: "mountain", name: "산왕의 궁전 록", emoji: "👹", bpm: 150, root: 57, scale: MINOR, progs: [], bass: "synthBass", chord: "guitar", lead: "lead", tune: "mountain", credit: "그리그 「산왕의 궁전에서」", desc: "그리그 명곡을 150 BPM 록으로 — 살금살금 올라가다 폭주해요" },
  joy: { id: "joy", name: "환희의 송가 록", emoji: "🎆", bpm: 144, root: 60, scale: MAJOR, progs: [], bass: "bass", chord: "guitar", lead: "brass", tune: "joy", credit: "베토벤 교향곡 9번 「환희의 송가」", desc: "다들 아는 그 멜로디를 144 BPM 스타디움 록으로" },
  jingle: { id: "jingle", name: "징글벨 EDM", emoji: "🔔", bpm: 150, root: 60, scale: MAJOR, progs: [], bass: "synthBass", chord: "stab", lead: "lead", tune: "jingle", credit: "「징글벨」 (피어폰트)", desc: "150 BPM 쿵쿵 EDM 징글벨 — 같은 음 연타가 많아요" },
  cancan: { id: "cancan", name: "캉캉 질주", emoji: "💃", bpm: 156, root: 60, scale: MAJOR, progs: [], bass: "upright", chord: "brass", lead: "piano", tune: "cancan", credit: "오펜바흐 「천국과 지옥」 캉캉", desc: "156 BPM 운동회 그 곡 — 숨 돌릴 틈이 없어요" },
  fate: { id: "fate", name: "운명 메탈", emoji: "⚡", bpm: 138, root: 60, scale: MINOR, progs: [], bass: "synthBass", chord: "guitar", lead: "strings", tune: "fate", credit: "베토벤 교향곡 5번 「운명」", desc: "빠바바밤! 138 BPM 메탈 — 쉼표 뒤 엇박이 함정" },
  turkish: { id: "turkish", name: "터키 행진곡 비트", emoji: "🥁", bpm: 116, root: 57, scale: MINOR, progs: [], bass: "synthBass", chord: "stab", lead: "harpsichord", tune: "turkish", credit: "모차르트 「터키 행진곡」", desc: "116 BPM 댄스 비트 — 빠른 16분음표 꾸밈음" },
};

/** 명곡 반주 패턴 (한 마디 16칸) */
const KITS: Record<Kit, { kick: number[]; snare: number[]; hat: number[]; hatInst: string; bass: number[]; bassOct: number[]; chord: number[]; chordLen: number }> = {
  rock: { kick: [0, 6, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], hatInst: "hat", bass: [0, 2, 4, 6, 8, 10, 12, 14], bassOct: [0, 0, 0, 0, 0, 0, 0, 0], chord: [0, 6, 8, 14], chordLen: 2 },
  dance: { kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], hatInst: "openHat", bass: [2, 6, 10, 14], bassOct: [0, 12, 0, 12], chord: [2, 6, 10, 14], chordLen: 1 },
  galop: { kick: [0, 8], snare: [4, 12], hat: [2, 6, 10, 14], hatInst: "hat", bass: [0, 8], bassOct: [0, 7], chord: [4, 12], chordLen: 2 },
  metal: { kick: [0, 1, 2, 3, 4, 6, 8, 9, 10, 11, 12, 14], snare: [4, 12], hat: [0, 4, 8, 12], hatInst: "ride", bass: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], bassOct: [0], chord: [0, 8], chordLen: 6 },
};

/** 명곡 구성: 8마디씩 [이름, 밀도 1~3] — 멜로디를 처음부터 이어 붙인다 */
const TUNE_FORM: [string, number][] = [
  ["1절", 1],
  ["2절", 2],
  ["후렴", 2],
  ["피날레", 3],
];

export interface SongNote {
  /** 곡 시각 (ms) */
  t: number;
  lane: number;
  /** 박자 번호 (소수) — 장난 구간 판단용 */
  beat: number;
}

export interface AudioEvent {
  t: number;
  inst: string;
  freq: number;
  /** 초 */
  dur: number;
  gain: number;
}

export interface Song {
  style: StyleId;
  bpm: number;
  beatMs: number;
  barMs: number;
  bars: number;
  lengthMs: number;
  totalBeats: number;
  notes: SongNote[];
  audio: AudioEvent[];
  /** 마디별 구간 이름 (HUD) */
  sections: { bar: number; name: string }[];
}

function mulberry(seed: number) {
  let a = seed | 0;
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const freqOf = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** 마디 구성: [이름, 길이(마디), 밀도 0~3] */
const FORM: [string, number, number][] = [
  ["인트로", 2, 0],
  ["A", 8, 1],
  ["B", 8, 2],
  ["브리지", 4, 1],
  ["A′", 4, 2],
  ["B′", 8, 3],
];

/** 밀도별 리듬 틀 (한 마디 16칸 중 음이 나오는 칸) */
const RHYTHMS: number[][][] = [
  [[0, 8], [0, 4, 8, 12], [0, 8, 12]],
  [[0, 4, 8, 12], [0, 4, 6, 8, 12], [0, 4, 8, 10, 12], [0, 6, 8, 12], [0, 4, 8, 12, 14]],
  [[0, 2, 4, 8, 10, 12], [0, 4, 6, 8, 12, 14], [0, 2, 4, 6, 8, 12], [0, 3, 6, 8, 12, 14], [0, 2, 4, 8, 12, 14]],
  [[0, 2, 4, 6, 8, 10, 12, 14], [0, 2, 3, 4, 8, 10, 11, 12], [0, 2, 4, 6, 8, 9, 10, 12, 14], [0, 1, 2, 4, 6, 8, 10, 12, 13, 14], [0, 2, 4, 6, 7, 8, 10, 12, 14]],
];

export function resolveStyle(choice: StyleChoice, seed: number, round: number): StyleId {
  if (choice !== "random") return choice;
  // 라운드마다 다른 스타일이 나오게 씨앗에서 시작점만 정하고 차례로 돈다
  const start = Math.abs(seed | 0) % STYLE_IDS.length;
  return STYLE_IDS[(start + round - 1) % STYLE_IDS.length];
}

const cache = new Map<string, Song>();

export function buildSong(seed: number, round: number, choice: StyleChoice, difficulty: Difficulty): Song {
  const style = resolveStyle(choice, seed, round);
  const key = `${seed}:${round}:${style}:${difficulty}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const spec = STYLES[style];
  if (spec.tune) {
    const song = buildTuneSong(spec, seed, round, difficulty);
    if (cache.size > 16) cache.clear();
    cache.set(key, song);
    return song;
  }
  const rnd = mulberry((seed ^ (round * 0x9e3779b9)) + 17);
  const ri = (n: number) => Math.floor(rnd() * n);
  const beatMs = 60000 / spec.bpm;
  const stepMs = beatMs / 4;
  const barMs = beatMs * 4;
  const bars = 1 + FORM.reduce((a, f) => a + f[1], 0);
  const audio: AudioEvent[] = [];
  const notes: SongNote[] = [];
  const sections: Song["sections"] = [];
  const stepS = stepMs / 1000;
  // 드럼은 음높이 배수(1 = 원래 소리)를, 나머지는 MIDI 번호를 넘긴다
  const add = (bar: number, step: number, inst: string, midiOrFreq: number, steps: number, gain: number, isFreq = false) => audio.push({ t: bar * barMs + step * stepMs, inst, freq: isFreq ? midiOrFreq : freqOf(midiOrFreq), dur: steps * stepS, gain });
  const degMidi = (deg: number) => spec.root + spec.scale[((deg % 7) + 7) % 7] + 12 * Math.floor(deg / 7);

  // 카운트인: 네 번 똑딱
  for (let b = 0; b < 4; b++) add(0, b * 4, "woodblock", b === 3 ? 1.35 : 1, 1, 0.9, true);

  const prog = spec.progs[ri(spec.progs.length)];
  const progB = spec.progs[(spec.progs.indexOf(prog) + 1) % spec.progs.length];
  let bar = 1;
  let deg = 4; // 멜로디 위치 (음계 도수, 0 = 으뜸음)
  let lane = 1 + ri(2);
  let sameRun = 0;
  for (const [name, len, density] of FORM) {
    sections.push({ bar, name });
    const useProg = name.startsWith("B") ? progB : prog;
    // 구간마다 리듬 틀 두 개를 골라 번갈아 쓴다 (듣기에 반복이 느껴지게)
    const mel = Math.min(3, density + (difficulty === "hard" ? 1 : 0));
    const ra = RHYTHMS[mel][ri(RHYTHMS[mel].length)];
    const rb = RHYTHMS[mel][ri(RHYTHMS[mel].length)];
    for (let k = 0; k < len; k++, bar++) {
      const chordDeg = useProg[k % 4];
      const rootMidi = degMidi(chordDeg);
      const last = k === len - 1;
      /* 드럼 */
      const kick = density >= 2 ? [0, 6, 8, 14] : density === 1 ? [0, 8, 10] : [0, 8];
      for (const st of style === "rush" && density >= 2 ? [0, 4, 8, 12] : kick) add(bar, st, style === "polka" ? "softKick" : "kick", 1, 2, 0.8, true);
      if (density >= 1) for (const st of [4, 12]) add(bar, st, style === "polka" ? "rim" : "snare", 1, 2, style === "polka" ? 0.5 : 0.55, true);
      if (density >= 3) for (const st of [4, 12]) add(bar, st, "clap", 1, 2, 0.4, true);
      const hatStep = density >= 3 || style === "rush" ? 1 : 2;
      for (let st = density === 0 ? 2 : 0; st < 16; st += hatStep) add(bar, st, style === "polka" ? "shaker" : "hat", 1, 1, st % 4 === 2 ? 0.3 : 0.18, true);
      if (last && density >= 1) for (const st of [12, 13, 14, 15]) add(bar, st, "tom", 1 - (st - 12) * 0.1, 1, 0.45, true);
      /* 베이스 */
      const bassSteps = style === "rush" ? [0, 2, 4, 6, 8, 10, 12, 14] : style === "city" ? [0, 6, 8, 11, 14] : [0, 8];
      for (const st of bassSteps) add(bar, st, spec.bass, rootMidi - 24 + (style === "polka" && st === 8 ? 7 : 0), 2, 0.75);
      /* 화음 */
      const triad = [chordDeg, chordDeg + 2, chordDeg + 4].map(degMidi);
      const chordSteps = style === "polka" ? [4, 12] : style === "city" ? [0, 6] : [0, 3, 6, 10];
      if (density >= 1 || style !== "rush") for (const st of chordSteps) for (const m of triad) add(bar, st, spec.chord, m - (style === "polka" ? 0 : 12), style === "city" ? 5 : 2, 0.22);
      /* 멜로디 → 노트 */
      const rhythm = k % 2 === 0 ? ra : rb;
      for (let i = 0; i < rhythm.length; i++) {
        const st = rhythm[i];
        const prevDeg = deg;
        if (st === 0) {
          // 마디 첫 음은 화음 구성음으로
          const tones = [chordDeg, chordDeg + 2, chordDeg + 4, chordDeg + 7];
          let best = tones[0];
          for (const tn of tones) if (Math.abs(tn - deg) < Math.abs(best - deg)) best = tn;
          deg = best;
        } else deg += [-2, -1, -1, 1, 1, 2, 0][ri(7)];
        if (deg < 0) deg += 3;
        if (deg > 11) deg -= 3;
        const next = rhythm[i + 1] ?? 16;
        add(bar, st, spec.lead, degMidi(deg) + 12, Math.min(3, next - st), 0.5);
        // 쉬움: 8분음표 격자의 음만, 그리고 밀도 높은 구간은 한 칸 걸러
        if (difficulty === "easy" && (st % 2 === 1 || (mel >= 2 && st % 4 === 2 && rnd() < 0.6))) continue;
        const move = Math.sign(deg - prevDeg);
        let nl = lane + move;
        if (move === 0) nl = sameRun >= 1 ? lane + (rnd() < 0.5 ? 1 : -1) : lane;
        if (nl < 0) nl = 1;
        if (nl >= LANES) nl = LANES - 2;
        sameRun = nl === lane ? sameRun + 1 : 0;
        lane = nl;
        const t = bar * barMs + st * stepMs;
        notes.push({ t, lane, beat: t / beatMs });
        // 어려움: 마지막 구간들의 큰 박에 동시치기
        if (difficulty === "hard" && density >= 2 && (st === 0 || st === 8)) notes.push({ t, lane: (lane + 2) % LANES, beat: t / beatMs });
      }
    }
  }
  // 끝음
  add(bar - 1, 16, spec.lead, degMidi(0) + 12, 6, 0.6);
  for (const m of [0, 2, 4].map(degMidi)) add(bar - 1, 16, spec.chord, m, 8, 0.3);
  add(bar - 1, 16, style === "polka" ? "softKick" : "kick", 1, 2, 0.9, true);
  notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
  audio.sort((a, b) => a.t - b.t);
  const song: Song = { style, bpm: spec.bpm, beatMs, barMs, bars, lengthMs: bars * barMs + beatMs * 2, totalBeats: bars * 4, notes, audio, sections };
  if (cache.size > 16) cache.clear();
  cache.set(key, song);
  return song;
}

/**
 * 명곡 곡 만들기: 카운트인 1 + 인트로 2 + 8마디 구간 4개 (멜로디를 이어 붙여 돈다).
 * 노트 = 멜로디 음. 쉬움은 8분음표 격자에서 4분음표 이상 간격만, 보통은 16분음표를 밀도 2 이상 구간에서만,
 * 어려움은 전부 + 큰 박 동시치기. 줄은 음이 올라가면 오른쪽, 내려가면 왼쪽으로 (같은 음 연타는 옆 줄과 번갈아).
 * 씨앗은 첫 줄 위치와 같은 음 연타 방향만 바꾼다.
 */
function buildTuneSong(spec: StyleSpec, seed: number, round: number, difficulty: Difficulty): Song {
  const tune = TUNES[spec.tune!];
  const kit = KITS[tune.kit];
  const parsed = tune.bars.map(parseBar);
  const rnd = mulberry((seed ^ (round * 0x9e3779b9)) + 29);
  const beatMs = 60000 / spec.bpm;
  const stepMs = beatMs / 4;
  const barMs = beatMs * 4;
  const stepS = stepMs / 1000;
  const audio: AudioEvent[] = [];
  const notes: SongNote[] = [];
  const sections: Song["sections"] = [];
  const add = (bar: number, step: number, inst: string, freq: number, steps: number, gain: number) => audio.push({ t: bar * barMs + step * stepMs, inst, freq, dur: steps * stepS, gain });
  const drum = (bar: number, step: number, inst: string, gain: number, pitch = 1) => add(bar, step, inst, pitch, 1, gain);
  const chordsAt = (tb: number) => tune.chords[tb % tune.chords.length].split(".").map(chordOf);
  const metal = tune.kit === "metal";

  for (let b = 0; b < 4; b++) drum(0, b * 4, "woodblock", 0.9, b === 3 ? 1.35 : 1);

  // 인트로 2마디: 첫 화음 위에 드럼이 쌓인다
  sections.push({ bar: 1, name: "인트로" });
  for (let k = 0; k < 2; k++) {
    const bar = 1 + k;
    const c = chordsAt(k === 0 ? 0 : tune.bars.length - 1)[0];
    for (const st of k === 0 ? [0, 8] : kit.kick) drum(bar, st, "kick", 0.8);
    if (k === 1) for (const st of kit.snare) drum(bar, st, "snare", 0.5);
    for (const st of [0, 4, 8, 12]) add(bar, st, spec.bass, freqOf(c.root - 12), 3, 0.7);
    if (k === 1) for (const st of [12, 13, 14, 15]) drum(bar, st, "tom", 0.45, 1 - (st - 12) * 0.1);
  }

  let bar = 3;
  let tb = 0; // 멜로디 마디 번호
  let lane = pick(rnd, 2) + 1;
  let prevMidi: number | null = null;
  let sameDir = rnd() < 0.5 ? 1 : -1;
  let lastKept = -1e9; // 쉬움: 마지막으로 남긴 노트의 절대 칸
  for (const [name, density] of TUNE_FORM) {
    sections.push({ bar, name });
    for (let k = 0; k < 8; k++, bar++, tb++) {
      const mel = parsed[tb % parsed.length];
      const chords = chordsAt(tb);
      const last = k === 7;
      /* 드럼 */
      for (const st of density >= 3 && !metal ? [0, 4, 8, 12] : kit.kick) drum(bar, st, "kick", metal ? 0.6 : 0.8);
      for (const st of kit.snare) drum(bar, st, "snare", 0.55);
      if (density >= 3) for (const st of kit.snare) drum(bar, st, "clap", 0.4);
      for (const st of density >= 2 && tune.kit !== "dance" ? [0, 2, 4, 6, 8, 10, 12, 14] : kit.hat) drum(bar, st, density >= 2 && tune.kit !== "dance" ? "hat" : kit.hatInst, st % 4 === 2 ? 0.3 : 0.2);
      if (density >= 2 && tune.kit === "dance") for (const st of [0, 4, 8, 12]) drum(bar, st, "hat", 0.15);
      if (last) for (const st of [12, 13, 14, 15]) drum(bar, st, "tom", 0.45, 1 - (st - 12) * 0.1);
      /* 베이스·화음 (반 마디 화음이면 뒤 절반에서 바뀐다) */
      kit.bass.forEach((st, i) => {
        const c = chords[st >= 8 && chords.length > 1 ? 1 : 0];
        add(bar, st, spec.bass, freqOf(c.root - 12 + kit.bassOct[i % kit.bassOct.length]), metal ? 1 : 2, metal ? 0.55 : 0.75);
      });
      for (const st of kit.chord) {
        const c = chords[st >= 8 && chords.length > 1 ? 1 : 0];
        // 메탈·록 기타는 파워코드(근음+5도+옥타브), 나머지는 3화음
        const tones = spec.chord === "guitar" ? [0, 7, 12] : [0, c.minor ? 3 : 4, 7];
        for (const iv of tones) add(bar, st, spec.chord, freqOf(c.root + 12 + iv), kit.chordLen, 0.2);
      }
      /* 멜로디 → 노트 */
      for (const n of mel) {
        if (n.midi === null) continue;
        add(bar, n.step, spec.lead, freqOf(n.midi), Math.min(6, n.len), 0.5);
        const abs = bar * 16 + n.step;
        if (difficulty === "easy" && (n.step % 2 === 1 || abs - lastKept < 4)) {
          prevMidi = n.midi;
          continue;
        }
        if (difficulty === "normal" && n.step % 2 === 1 && density < 2) {
          prevMidi = n.midi;
          continue;
        }
        lastKept = abs;
        const move = prevMidi === null ? 0 : Math.sign(n.midi - prevMidi);
        let nl = lane + move;
        if (move === 0 && prevMidi !== null) {
          // 같은 음 연타: 옆 줄과 번갈아 (한 줄 연타만 계속되지 않게)
          nl = lane + sameDir;
          sameDir = -sameDir;
        }
        if (nl < 0) nl = 1;
        if (nl >= LANES) nl = LANES - 2;
        lane = nl;
        prevMidi = n.midi;
        const t = bar * barMs + n.step * stepMs;
        notes.push({ t, lane, beat: t / beatMs });
        if (difficulty === "hard" && density >= 2 && (n.step === 0 || n.step === 8)) notes.push({ t, lane: (lane + 2) % LANES, beat: t / beatMs });
      }
    }
  }
  // 끝: 으뜸화음 한 방
  const endC = chordOf(tune.chords[tune.chords.length - 1].split(".").pop()!);
  drum(bar, 0, "kick", 0.9);
  drum(bar, 0, "clap", 0.6);
  add(bar, 0, spec.bass, freqOf(endC.root - 12), 8, 0.7);
  for (const iv of [0, endC.minor ? 3 : 4, 7, 12]) add(bar, 0, spec.chord, freqOf(endC.root + 12 + iv), 8, 0.25);
  notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
  audio.sort((a, b) => a.t - b.t);
  const bars = bar;
  return { style: spec.id, bpm: spec.bpm, beatMs, barMs, bars, lengthMs: bars * barMs + beatMs * 2, totalBeats: bars * 4, notes, audio, sections };
}

const pick = (rnd: () => number, n: number) => Math.floor(rnd() * n);

export function sectionAt(song: Song, t: number): string {
  const bar = Math.floor(t / song.barMs);
  let name = "카운트인";
  for (const s of song.sections) if (bar >= s.bar) name = s.name;
  return name;
}
