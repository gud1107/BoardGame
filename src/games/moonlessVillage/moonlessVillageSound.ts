import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { aliveCount, type GameState } from "./engine";

/**
 * 그믐 마을 "Moonless Night" suite — a slow D-minor pentatonic folk piece at
 * 66 BPM: koto (가야금) patterns over a deep upright drone, a shakuhachi
 * (대금) line, and soft doum/tek (장구) strokes. Intensity 1 (nominations and
 * votes) adds taiko and low strings; intensity 2 (four or fewer alive) adds
 * a choir and a heartbeat timpani.
 *
 * SFX cover every action: nightfall gong, dawn bells, death toll, execution
 * strike, no-execution wind, nomination gavel, defence, vote open / my vote
 * yes·no / block / tie / fail, testimony, chat, whisper, the hunter's arrow
 * (hit / backfire / dud), the drummer's drum (count / silent), magpie call,
 * my night choice, private note at dawn, storyteller announcement, my-turn,
 * last-5-s tick, timeout, good and evil victory.
 */

const SFX = {
  ui: [fx.click(1400, 0.08)],
  select: [fx.click(2000, 0.07), { inst: "koto", note: "A5", dur: 0.25, gain: 0.35 }],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  nightFall: [{ inst: "gong", note: "D2", dur: 3, gain: 0.7 }, fx.whoosh(1800, 200, 1.4, 0.08), { inst: "taiko", note: "D2", at: 0.05, dur: 0.8, gain: 0.7 }, ...fx.chord("pad", ["D3", "A3", "F4"], 2.2, 0.25, 0.2)],
  dawn: [...fx.arp("bell", ["D5", "F5", "A5", "C6", "D6"], 0.12, 1.2, 0.5), ...fx.chord("choir", ["D4", "A4", "D5"], 1.8, 0.25, 0.4), fx.whoosh(300, 2600, 0.9, 0.05)],
  death: [{ inst: "bell", note: "D4", dur: 2, gain: 0.8 }, { inst: "bell", note: "D4", at: 0.9, dur: 2, gain: 0.6 }, fx.thud(70, 0.6, 0.5, 0.05), ...fx.chord("strings", ["D2", "F2", "A2"], 2, 0.3, 0.2)],
  execute: [{ inst: "taiko", note: "C2", dur: 0.9, gain: 1 }, ...fx.crack(0.06, 0.55), fx.thud(50, 0.8, 0.6, 0.06), { inst: "gong", note: "A1", at: 0.12, dur: 2.4, gain: 0.55 }, ...fx.chord("strings", ["D2", "G#2", "D3"], 1.6, 0.35, 0.2)],
  noExecute: [fx.whoosh(500, 1400, 1.2, 0.06), fx.whoosh(1400, 400, 1.2, 0.05, 0.9), { inst: "shakuhachi", note: "A4", at: 0.2, dur: 1.2, gain: 0.35 }],
  nominate: [{ inst: "woodblock", note: "C5", dur: 0.1, gain: 0.9 }, { inst: "woodblock", note: "C5", at: 0.14, dur: 0.1, gain: 0.9 }, { inst: "taiko", note: "F2", at: 0.28, dur: 0.6, gain: 0.75 }, fx.whoosh(900, 2400, 0.3, 0.05, 0.25)],
  defense: [{ inst: "tek", note: "C5", dur: 0.1, gain: 0.7 }, { inst: "koto", note: "D5", at: 0.08, dur: 0.6, gain: 0.4 }],
  voteOpen: [{ inst: "stab", note: "D4", dur: 0.25, gain: 0.5 }, { inst: "stab", note: "A4", at: 0.1, dur: 0.25, gain: 0.45 }, { inst: "taiko", note: "D2", at: 0.05, dur: 0.5, gain: 0.55 }],
  voteYes: [{ inst: "clap", note: "C4", dur: 0.12, gain: 0.8 }, fx.pop(500, 1000, 0.18, 0.02)],
  voteNo: [{ inst: "rim", note: "C4", dur: 0.08, gain: 0.6 }, fx.click(700, 0.1, 0.03)],
  block: [{ inst: "taiko", note: "D2", dur: 0.7, gain: 0.95 }, { inst: "taiko", note: "A1", at: 0.18, dur: 0.8, gain: 0.85 }, ...fx.chord("brass", ["D3", "A3", "D4"], 0.9, 0.35, 0.2), fx.crack(0.2, 0.3)[0]],
  tie: [{ inst: "woodblock", note: "G5", dur: 0.1, gain: 0.7 }, { inst: "woodblock", note: "G5", at: 0.2, dur: 0.1, gain: 0.7 }, { inst: "koto", note: "C5", at: 0.35, dur: 0.6, gain: 0.35 }],
  fail: [fx.buzz(260, 180, 0.35, 0.07), { inst: "koto", note: "A4", at: 0.1, dur: 0.6, gain: 0.3 }],
  claim: [fx.cardSlide(0, 0.12), { inst: "musicbox", note: "D6", at: 0.06, dur: 0.4, gain: 0.35 }, { inst: "musicbox", note: "A5", at: 0.16, dur: 0.4, gain: 0.3 }],
  chat: [fx.pop(700, 1100, 0.08)],
  whisper: [{ wave: "noise", dur: 0.35, peak: 0.05, attack: 0.08, filter: { type: "bandpass", freq: 5200, q: 2 } }, fx.click(2600, 0.05, 0.05)],
  hunt: [fx.whoosh(600, 5200, 0.25, 0.12), { inst: "pluck", note: "E3", dur: 0.25, gain: 0.6 }],
  hunterHit: [fx.whoosh(600, 5200, 0.22, 0.12), ...fx.crack(0.2, 0.6), fx.thud(80, 0.5, 0.55, 0.22), { inst: "taiko", note: "D2", at: 0.24, dur: 0.6, gain: 0.8 }],
  backfire: [fx.whoosh(5200, 600, 0.3, 0.12), ...fx.crack(0.28, 0.45), fx.buzz(220, 80, 0.6, 0.12, 0.3)],
  dud: [fx.whoosh(600, 3200, 0.25, 0.1), { inst: "woodblock", note: "C4", at: 0.3, dur: 0.1, gain: 0.5 }, fx.buzz(200, 160, 0.3, 0.05, 0.4)],
  drum: [
    { inst: "taiko", note: "D2", dur: 0.5, gain: 0.85 },
    { inst: "taiko", note: "D2", at: 0.22, dur: 0.5, gain: 0.85 },
    { inst: "taiko", note: "A2", at: 0.44, dur: 0.6, gain: 0.95 },
    { inst: "bell", note: "D5", at: 0.7, dur: 1.2, gain: 0.5 },
  ],
  drumSilent: [{ inst: "doum", note: "C3", dur: 0.3, gain: 0.5 }, { inst: "doum", note: "C3", at: 0.25, dur: 0.3, gain: 0.35 }, fx.buzz(180, 120, 0.3, 0.04, 0.5)],
  magpie: [{ inst: "whistle", note: "E6", dur: 0.12, gain: 0.5 }, { inst: "whistle", note: "A6", at: 0.13, dur: 0.12, gain: 0.5 }, { inst: "whistle", note: "E6", at: 0.26, dur: 0.18, gain: 0.45 }],
  nightAction: [{ inst: "koto", note: "D5", dur: 0.5, gain: 0.5 }, { inst: "koto", note: "A5", at: 0.08, dur: 0.6, gain: 0.45 }, fx.whoosh(2000, 600, 0.4, 0.04, 0.05)],
  note: fx.arp("musicbox", ["A5", "D6", "F6", "A6"], 0.09, 0.6, 0.45),
  stSay: [{ inst: "bell", note: "A5", dur: 1, gain: 0.45 }, { inst: "bell", note: "D6", at: 0.15, dur: 1, gain: 0.35 }],
  myTurn: fx.arp("koto", ["D5", "F5", "A5", "D6"], 0.07, 0.5, 0.55),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  goodWin: [...fx.arp("koto", ["D5", "F5", "G5", "A5", "C6", "D6"], 0.08, 0.8, 0.7), ...fx.chord("bell", ["D5", "A5", "D6"], 2.4, 0.5, 0.5), ...fx.chord("choir", ["D4", "A4", "D5", "F5"], 2.4, 0.35, 0.5), fx.whoosh(400, 4000, 1.2, 0.06)],
  evilWin: [{ inst: "gong", note: "D2", dur: 4, gain: 0.85 }, ...fx.chord("choir", ["D3", "F3", "G#3"], 3, 0.45, 0.2), ...fx.chord("strings", ["D2", "G#2", "C3"], 3, 0.4, 0.3), { inst: "timpani", note: "D2", at: 0.3, dur: 1.5, gain: 0.8 }, fx.thud(40, 1.2, 0.6, 0.1)],
} satisfies Record<string, SfxRecipe>;

export type VillageCue = keyof typeof SFX;

export const MOONLESS_VILLAGE_SUITE: SuiteConfig = {
  bpm: 66,
  swing: 0.08,
  tracks: [
    { voice: "koto", div: 4, pattern: "D4 . A4 . | C5 . A4 G4 | F4 . D4 . | A3 . C4 D4 | D4 . F4 G4 | A4 . C5 . | D5 . C5 A4 | G4 . F4 .", gain: 0.3 },
    { voice: "shakuhachi", div: 1, pattern: "A4 - - - | G4 - F4 - | D4 - - - | . . . . | C5 - A4 - | G4 - - - | F4 - G4 - | D4 - - -", gain: 0.17 },
    { voice: "upright", div: 2, pattern: "D2 . . . | D2 . A1 . | F2 . . . | C2 . . . | D2 . . . | A1 . . . | G1 . . . | A1 . . .", gain: 0.42 },
    { voice: "doum", div: 4, pattern: "x . . . . . x . | x . . x . . . .", gain: 0.22 },
    { voice: "tek", div: 4, pattern: ". . x . . x . . | . . x . . . x .", gain: 0.12 },
    { voice: "taiko", div: 2, pattern: "D2 . . . D2 . . .", gain: 0.36, level: 1 },
    { voice: "strings", div: 8, pattern: "D3+F3+A3 C3+F3+A3 A2+D3+F3 A2+C3+E3", gain: 0.18, level: 1 },
    { voice: "choir", div: 8, pattern: "D4+A4 C4+G4 F3+C4 A3+E4", gain: 0.16, level: 2 },
    { voice: "timpani", div: 4, pattern: "D2 . D2 . . . . .", gain: 0.3, level: 2 },
  ],
  sfx: SFX,
};

export const getMoonlessVillageSound = defineSuite(MOONLESS_VILLAGE_SUITE);

/** 1 during nominations/votes, 2 once four or fewer are alive (on top of 1). */
export function villageIntensity(s: GameState): number {
  if (s.phase === "ended" || s.phase === "night" || s.phase === "stNight") return aliveCount(s) <= 4 ? 2 : 0;
  if (aliveCount(s) <= 4) return 2;
  return s.phase === "nominate" || s.phase === "defense" || s.phase === "vote" || s.phase === "execution" ? 1 : 0;
}

/** Sounds for one view diff (each device hears the public events plus its own notes). */
export function villageSoundCues(prev: GameState, next: GameState): VillageCue[] {
  if (prev === next || prev.rev === next.rev) return [];
  const cues: VillageCue[] = [];
  if (prev.phase !== next.phase) {
    if (next.phase === "night" && prev.phase !== "stNight") cues.push("nightFall");
    if (next.phase === "dawn" || (next.phase === "day" && prev.phase !== "dawn" && prev.phase !== "day")) cues.push("dawn");
    if (next.phase === "vote") cues.push("voteOpen");
    if (next.phase === "defense") cues.push("nominate");
    if (next.phase === "execution" && !next.lastExecution) cues.push("noExecute");
  }
  const newDeaths = next.deaths.slice(prev.deaths.length);
  for (const d of newDeaths) {
    if (d.cause === "execute") cues.push("execute");
    else if (d.cause === "night") cues.push("death");
  }
  const newNoms = next.nominations.slice(prev.nominations.length);
  for (const n of newNoms) cues.push(n.result === "block" ? "block" : n.result === "tie" ? "tie" : "fail");
  for (const ab of next.abilities.slice(prev.abilities.length)) {
    if (ab.kind === "hunt") cues.push(ab.outcome === "kill" ? "hunterHit" : ab.outcome === "backfire" ? "backfire" : "dud");
    else cues.push(ab.outcome === "count" ? "drum" : "drumSilent");
  }
  const newFeed = next.feed.filter((f) => f.id > (prev.feed[prev.feed.length - 1]?.id ?? 0));
  let chatted = false;
  for (const f of newFeed) {
    if (f.kind === "claim") cues.push("claim");
    else if (f.kind === "whisper") cues.push("whisper");
    else if (f.kind === "st") cues.push("stSay");
    else if (f.kind === "defense") cues.push("defense");
    else if (f.kind === "chat" && !chatted) {
      chatted = true;
      cues.push("chat");
    }
  }
  const myNotes = next.notes.length - prev.notes.length;
  if (myNotes > 0 && next.viewer >= 0) cues.push(next.notes[next.notes.length - 1]?.src === "magpie" ? "magpie" : "note");
  if (prev.phase !== "ended" && next.phase === "ended") cues.push(next.winner === "good" ? "goodWin" : "evilWin");
  return cues;
}
