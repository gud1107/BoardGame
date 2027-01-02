/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { compileScore, compileTrack, eventsAt, loopLength, noteToFreq } from "./proceduralScore";
import { INSTRUMENTS, type SfxPart, type SuiteConfig } from "./proceduralSuite";
import { encodeFeedback } from "@/games/piecesOfLanguage/piecesOfLanguageSound";

/**
 * Data checks for every game's procedural sound suite (proceduralSuite.ts):
 * each score compiles (a note typo throws in noteToFreq), every track's
 * voice and every SFX instrument exists, and every SFX recipe builds for the
 * arguments its cue functions pass. Web Audio itself isn't available in this
 * node test environment, so playback is checked separately in a browser.
 */

const modules = import.meta.glob<Record<string, unknown>>("/src/games/**/*{Sound,Bgm}.ts", { eager: true });

function isSuite(v: unknown): v is SuiteConfig {
  return !!v && typeof v === "object" && "bpm" in v && "tracks" in v && "sfx" in v;
}

const suites: [string, SuiteConfig][] = Object.entries(modules).flatMap(([path, mod]) =>
  Object.entries(mod)
    .filter(([, v]) => isSuite(v))
    .map(([name, v]) => [`${path.replace("/src/games/", "")} ${name}`, v as SuiteConfig] as [string, SuiteConfig]),
);

describe("proceduralScore DSL", () => {
  it("maps A4 to 440 Hz and handles accidentals", () => {
    expect(noteToFreq("A4")).toBeCloseTo(440);
    expect(noteToFreq("C#4")).toBeCloseTo(noteToFreq("Db4"));
    expect(noteToFreq("A3")).toBeCloseTo(220);
    expect(() => noteToFreq("H2")).toThrow();
  });

  it("ties lengthen the previous note and rests clear it", () => {
    const t = compileTrack({ voice: "piano", div: 2, pattern: "C4 - - . E4+G4!" });
    expect(t.length).toBe(10);
    expect(t.at[0][0].steps).toBe(6);
    expect(t.at[8]).toHaveLength(2);
    expect(t.at[8][0].accent).toBe(true);
  });

  it("loops tracks independently and gates by intensity", () => {
    const score = compileScore([
      { voice: "kick", div: 4, pattern: "x" },
      { voice: "piano", pattern: "C4 . . . . . . .", level: 1 },
    ]);
    expect(loopLength(score)).toBe(8);
    expect(eventsAt(score, 4, 0).map((e) => e.voice)).toEqual(["kick"]);
    expect(eventsAt(score, 8, 0).map((e) => e.voice)).toEqual(["kick"]);
    expect(eventsAt(score, 8, 1).map((e) => e.voice)).toEqual(["kick", "piano"]);
  });
});

describe("game sound suites", () => {
  it("finds all 40 suites", () => {
    // 27 from the 2026-10-11 sound-suite pass + telepathy's BGM + tavern brawl.
    // + word tower (단어 마천루) + wobble tower (와르르 타워) + alkkagi (알까기 대전)
    // + curling (컬링 파티) + chess (체스) + god-life planner (갓생 플래너) + qplay (큐플레이)
    // + hide-and-seek (한밤의 숨바꼭질) + bowling mayhem (볼링 난장판) + lantern keepers (등불 지기)
    // + time loop heist (시간 루프 도둑단) + mini golf (미니골프 파티) + bumper arena (범퍼 아레나)
    // + cargo stack (화물선 쌓기) + fog manor (안개 저택) + island pioneers (섬 개척자)
    // + thin ice party (살얼음 파티).
    // + hundred tales (백 개의 괴담).
    // + strange corridor (이상한 복도).
    // + hushed ward (숨죽인 병동).
    // + hush night (숨죽인 밤).
    // + rope climbers (한 줄 등반대) + beat mayhem (박자 난장판).
    // + billiards party (당구 파티) + domino chain (도미노 연쇄) + snowball fort (눈싸움 요새전).
    // + cctv alibi (CCTV 알리바이) + tagger among us (술래는 우리 중에).
    // + life skit (인생 상황극).
    // + crown thief (왕관 도둑).
    // + finders keepers (만지면 내 꺼!).
    // + toy room race (장난감 방 레이스).
    // + parcel panic (택배 대란).
    // + pocha panic (포장마차 대소동).
    // + mannequin mall (마네킹 백화점).
    // + crumble climb (무너지는 탑 오르기).
    // + possession night (빙의의 밤).
    // + cloud squadron (구름 편대).
    // + noon draw (정오의 발도).
    // + lightning pair (번개 짝꿍).
    // + magic shop (마법 상점).
    // + everyone choice (모두의 선택).
    // + pet guard (멍냥 방어선).
    // + three-day resolve (작심삼일).
    // + cheat exam (제1교시 부정행위).
    // + color recall (그 색 그대로).
    // + anchor drop (닻 내리기).
    // + trick shot (트릭샷 쇼).
    // + bomb range (시한폭탄 사격장).
    // + diamond duel (야구 수싸움).
    // + one letter off (한끗 차이).
    // + dice city (주사위 도시계획).
    // + camel derby (낙타 경주 도박장).
    // + yut party (윷판 대소동).
    // + santorini (산토리니).
    // + omok (오목).
    // + fruit bell (과일 종 땡!).
    // + split clue escape (방탈출: 나눠진 단서).
    // + tug race (줄다리기 레이스).
    // + lunchbox shop (도시락 가게).
    // + midnight trick (야식 트릭).
    // + alchemy workshop (연금술 공방).
    // + jogakbo workshop (조각보 공방).
    // + dokkaebi cave (도깨비 동굴).
    // + blindfold band (눈 가린 악단).
    // + herbal brew (탕약 달이기).
    // + pyramid stack (피라미드 쌓기).
    // + alley map (골목 지도 그리기).
    // + hanyang walls (한양 성곽 잇기).
    // + cipher words (암호 단어 작전).
    // + peddler road (보부상 장돌림).
    // + pin panic (핀의 반격).
    // + rope untangle (엉킨 줄 풀기).
    // + horror elevator (공포의 엘리베이터).
    // + torch expedition (횃불 원정대).
    // + robo vacuum (로봇청소기 대소동).
    // + lifeboat rush (딱 맞춰 타!).
    // + seal breakers (봉인 해제단).
    // + bullet parcel (탄막 택배).
    // + mind frequency (마음 주파수).
    // + firefly garden (반딧불 정원).
    // + tiger pass (호랑이 고개).
    // + moonless village (그믐 마을).
    // + zodiac clap (짝짝짝 십이지).
    // + dream sketchbook (꿈결 화첩).
    // + one card (원카드).
    // + veil of ignorance (무지의 장막).
    // + windup pretend (태엽 인형인 척).
    // + shadow sculptor (그림자 조각가).
    // + ball storm (공벼락).
    // + floor arcade (바닥 오락실).
    // + ding dong dash (벨튀 대작전).
    // + paint fight (물감 총싸움).
    // + slope sled (비탈길 썰매).
    // + claw catch (인형뽑기 한판).
    // + night fishing (밤낚시 대물 대회).
    // + muk escape (묵사발은 싫어!).
    // + come at me (한판 붙자!).
    expect(suites.length).toBe(133);
  });

  it.each(suites)("%s: score compiles with known voices", (_name, cfg) => {
    const known = { ...INSTRUMENTS, ...cfg.instruments };
    const score = compileScore(cfg.tracks);
    expect(loopLength(score)).toBeGreaterThan(0);
    expect(loopLength(score)).toBeLessThanOrEqual(256);
    for (const t of cfg.tracks) expect(known[t.voice], t.voice).toBeDefined();
    expect(cfg.bpm).toBeGreaterThan(40);
    expect(cfg.bpm).toBeLessThan(200);
  });

  it.each(suites)("%s: every SFX recipe builds with valid instruments and notes", (_name, cfg) => {
    const known = { ...INSTRUMENTS, ...cfg.instruments };
    const args = [0, 1, 3, 5, 2500, encodeFeedback(["green", "yellow", "red"])];
    for (const [sfxName, recipe] of Object.entries(cfg.sfx)) {
      const builds: SfxPart[][] = typeof recipe === "function" ? args.map((a) => recipe(a)) : [recipe];
      for (const parts of builds) {
        expect(parts.length, sfxName).toBeGreaterThan(0);
        for (const p of parts) {
          if ("inst" in p) {
            expect(known[p.inst], `${sfxName}: ${p.inst}`).toBeDefined();
            if (typeof p.note === "string") expect(() => noteToFreq(p.note as string)).not.toThrow();
          } else {
            expect(p.dur, sfxName).toBeGreaterThan(0);
            expect(p.peak, sfxName).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});

describe("encodeFeedback", () => {
  it("round-trips syllable colors through one number", () => {
    const code = encodeFeedback(["red", "green", "yellow", "green"]);
    expect(code.toString(4)).toBe("13121");
  });
});
