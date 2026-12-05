/**
 * 박자 난장판 — 누구나 아는 명곡 멜로디 (모두 저작권이 끝난 클래식·민요).
 *
 * 멜로디를 그대로 노트로 쓰고, 반주(드럼·베이스·화음)는 `song.ts`가 장르(록·EDM·갤럽·메탈)에 맞춰 붙인다.
 * 표기: "음이름옥타브/길이" — 길이는 16분음표 칸(4 = 4분음표). "-/n"은 쉼표. 마디는 "|"로 나누고 한 마디는 16칸.
 * 화음: 마디마다 하나("Am"), 반 마디씩이면 "G.C".
 */

export type Kit = "rock" | "dance" | "galop" | "metal";

export interface TuneSpec {
  /** 마디들 (각 16칸) */
  bars: string[];
  /** 마디별 화음 */
  chords: string[];
  kit: Kit;
}

const MOUNTAIN = {
  // 그리그 「산왕의 궁전에서」 (1875)
  bars: [
    "A4/2 B4/2 C5/2 D5/2 E5/2 C5/2 E5/4",
    "D#5/2 B4/2 D#5/4 D5/2 A#4/2 D5/4",
    "A4/2 B4/2 C5/2 D5/2 E5/2 C5/2 E5/2 A5/2",
    "G5/2 E5/2 C5/2 E5/2 G5/8",
    "E5/2 F#5/2 G5/2 A5/2 B5/2 G5/2 B5/4",
    "A#5/2 F#5/2 A#5/4 A5/2 F5/2 A5/4",
    "E5/2 F#5/2 G5/2 A5/2 B5/2 G5/2 B5/2 E6/2",
    "D6/2 B5/2 G5/2 B5/2 D6/8",
    "A4/2 B4/2 C5/2 D5/2 E5/2 C5/2 E5/4",
    "D#5/2 B4/2 D#5/4 D5/2 A#4/2 D5/4",
    "A4/2 B4/2 C5/2 D5/2 E5/2 C5/2 E5/2 A5/2",
    "G5/2 E5/2 C5/2 E5/2 G5/8",
    "A4/2 B4/2 C5/2 D5/2 E5/2 C5/2 E5/4",
    "D#5/2 B4/2 D#5/4 D5/2 A#4/2 D5/4",
    "A4/2 B4/2 C5/2 D5/2 E5/2 C5/2 E5/2 A5/2",
    "E5/2 C5/2 B4/2 G#4/2 A4/8",
  ],
  chords: ["Am", "B", "Am", "C", "Em", "F#", "Em", "G", "Am", "B", "Am", "C", "Am", "B", "Am", "E.Am"],
  kit: "rock",
} satisfies TuneSpec;

const JOY = {
  // 베토벤 교향곡 9번 「환희의 송가」 (1824)
  bars: [
    "E5/4 E5/4 F5/4 G5/4",
    "G5/4 F5/4 E5/4 D5/4",
    "C5/4 C5/4 D5/4 E5/4",
    "E5/6 D5/2 D5/8",
    "E5/4 E5/4 F5/4 G5/4",
    "G5/4 F5/4 E5/4 D5/4",
    "C5/4 C5/4 D5/4 E5/4",
    "D5/6 C5/2 C5/8",
    "D5/4 D5/4 E5/4 C5/4",
    "D5/4 E5/2 F5/2 E5/4 C5/4",
    "D5/4 E5/2 F5/2 E5/4 D5/4",
    "C5/4 D5/4 G4/8",
    "E5/4 E5/4 F5/4 G5/4",
    "G5/4 F5/4 E5/4 D5/4",
    "C5/4 C5/4 D5/4 E5/4",
    "D5/6 C5/2 C5/8",
  ],
  chords: ["C", "G", "C", "G", "C", "G", "C", "G.C", "G", "C.G", "G", "C.G", "C", "G", "C", "G.C"],
  kit: "rock",
} satisfies TuneSpec;

const JINGLE = {
  // 「징글벨」 (피어폰트, 1857) 후렴
  bars: [
    "E5/4 E5/4 E5/8",
    "E5/4 E5/4 E5/8",
    "E5/4 G5/4 C5/6 D5/2",
    "E5/16",
    "F5/4 F5/4 F5/6 F5/2",
    "F5/4 E5/4 E5/4 E5/2 E5/2",
    "E5/4 D5/4 D5/4 E5/4",
    "D5/8 G5/8",
    "E5/4 E5/4 E5/8",
    "E5/4 E5/4 E5/8",
    "E5/4 G5/4 C5/6 D5/2",
    "E5/16",
    "F5/4 F5/4 F5/6 F5/2",
    "F5/4 E5/4 E5/4 E5/2 E5/2",
    "G5/4 G5/4 F5/4 D5/4",
    "C5/16",
  ],
  chords: ["C", "C", "C", "C", "F", "C", "D", "G", "C", "C", "C", "C", "F", "C", "G", "C"],
  kit: "dance",
} satisfies TuneSpec;

const CANCAN = {
  // 오펜바흐 「지옥의 오르페우스」 갤럽 (1858)
  bars: [
    "C5/4 D5/2 F5/2 E5/2 D5/2 G5/4",
    "G5/4 G5/2 A5/2 E5/2 F5/2 D5/4",
    "D5/4 D5/2 F5/2 E5/2 D5/2 C5/2 C6/2",
    "B5/2 A5/2 G5/2 F5/2 E5/2 D5/2 -/4",
    "C5/4 D5/2 F5/2 E5/2 D5/2 G5/4",
    "G5/4 G5/2 A5/2 E5/2 F5/2 D5/4",
    "D5/4 D5/2 F5/2 E5/2 D5/2 C5/2 G5/2",
    "D5/2 E5/2 C5/4 -/8",
  ],
  chords: ["C", "G", "G.C", "G", "C", "G", "G.C", "G.C"],
  kit: "galop",
} satisfies TuneSpec;

const FATE = {
  // 베토벤 교향곡 5번 「운명」 (1808)
  bars: [
    "-/2 G4/2 G4/2 G4/2 D#4/8",
    "-/2 F4/2 F4/2 F4/2 D4/8",
    "-/2 G4/2 G4/2 G4/2 D#4/4 G#4/2 G#4/2",
    "G#4/2 G4/4 D#5/2 D#5/2 D#5/2 C5/4",
    "-/2 G4/2 G4/2 G4/2 D4/4 G#4/2 G#4/2",
    "G#4/2 G4/4 F5/2 F5/2 F5/2 D5/4",
    "G4/2 G#4/2 B4/2 C5/2 D5/2 D#5/2 D5/2 B4/2",
    "C5/16",
  ],
  chords: ["Cm", "G", "Cm", "G#.Cm", "G", "G", "G", "Cm"],
  kit: "metal",
} satisfies TuneSpec;

const TURKISH = {
  // 모차르트 「터키 행진곡」 (1783)
  bars: [
    "B4/1 A4/1 G#4/1 A4/1 C5/4 D5/1 C5/1 B4/1 C5/1 E5/4",
    "F5/1 E5/1 D#5/1 E5/1 B5/1 A5/1 G#5/1 A5/1 B5/1 A5/1 G#5/1 A5/1 C6/4",
    "A5/2 C6/2 B5/2 A5/2 G5/2 A5/2 B5/2 A5/2",
    "G5/2 A5/2 B5/2 A5/2 G5/2 F#5/2 E5/4",
    "B4/1 A4/1 G#4/1 A4/1 C5/4 D5/1 C5/1 B4/1 C5/1 E5/4",
    "F5/1 E5/1 D#5/1 E5/1 B5/1 A5/1 G#5/1 A5/1 B5/1 A5/1 G#5/1 A5/1 C6/4",
    "A5/2 C6/2 B5/2 A5/2 G#5/2 A5/2 B5/2 G#5/2",
    "E5/2 B4/2 C5/2 B4/2 A4/8",
  ],
  chords: ["Am", "Am", "C.G", "G.Em", "Am", "Am", "Am.E", "E.Am"],
  kit: "dance",
} satisfies TuneSpec;

export const TUNES = { mountain: MOUNTAIN, joy: JOY, jingle: JINGLE, cancan: CANCAN, fate: FATE, turkish: TURKISH };
export type TuneId = keyof typeof TUNES;

const NOTE_BASE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C#5" → MIDI 번호 */
export function midiOf(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + NOTE_BASE[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

/** "Am" → { root: 57(A3), minor: true } */
export function chordOf(name: string): { root: number; minor: boolean } {
  const m = /^([A-G][#b]?)(m?)$/.exec(name);
  if (!m) throw new Error(`bad chord ${name}`);
  return { root: midiOf(`${m[1]}3`), minor: m[2] === "m" };
}

export interface TuneNote {
  /** 마디 안 칸 (0~15) */
  step: number;
  /** MIDI, 쉼표면 null */
  midi: number | null;
  /** 칸 수 */
  len: number;
}

/** 한 마디 글자 → 음표들 (16칸이 안 맞으면 오류) */
export function parseBar(bar: string): TuneNote[] {
  const out: TuneNote[] = [];
  let step = 0;
  for (const tok of bar.trim().split(/\s+/)) {
    const [name, l] = tok.split("/");
    const len = Number(l);
    out.push({ step, midi: name === "-" ? null : midiOf(name), len });
    step += len;
  }
  if (step !== 16) throw new Error(`bar is ${step} steps: ${bar}`);
  return out;
}
