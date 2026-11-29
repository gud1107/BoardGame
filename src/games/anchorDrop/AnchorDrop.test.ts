import { describe, expect, it } from "vitest";
import { QUESTIONS } from "./data";
import {
  ANCHOR_TIERS,
  CLOSEST_PTS,
  GUESS_PTS,
  WIDTHS,
  allowedMissions,
  anchorPts,
  anchorSeatAt,
  anchorView,
  applyAction,
  clampValue,
  computeRankings,
  estimatorsOf,
  isHit,
  pendingSeats,
  pullOf,
  pushedSide,
  questionAt,
  startGame,
  titles,
  type EngineAction,
  type GameState,
  type Mission,
} from "./engine";
import { anchorSecure } from "./secure";
import { chooseBotAction, missionPosterior } from "./bot";
import { playOut } from "./selfPlay";
import { anchorStats } from "./stats";

const T = (s: GameState): EngineAction => ({ type: "TIMEOUT", stage: s.stage });

/** Skip the opening 🎡 round: spin → estimate (all time out) → reveal → next. */
function toFirstAnchorRound(s: GameState): GameState {
  while (s.phase !== "ended" && (s.kinds[s.round] === "roulette" || s.phase !== "anchor")) s = applyAction(s, T(s));
  return s;
}

function withMission(s: GameState, m: Mission): GameState {
  return { ...s, missions: s.missions.map((x, i) => (i === s.round ? m : x)) };
}

describe("setup", () => {
  it.each([3, 5, 8])("%ip, 2 laps: roulette first in each lap, everyone anchors twice, last round doubled", (n) => {
    const s = startGame(n, 42, { laps: 2 });
    expect(s.kinds.length).toBe(2 * (n + 1));
    expect(s.kinds[0]).toBe("roulette");
    expect(s.kinds[n + 1]).toBe("roulette");
    expect(s.kinds[s.kinds.length - 1]).toBe("double");
    for (let seat = 0; seat < n; seat++) expect(s.anchors.filter((a) => a === seat).length).toBe(2);
    expect(s.anchors.filter((a) => a === null).length).toBe(2);
    // never the same anchor twice in a row
    const seq = s.anchors.filter((a) => a !== null);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
    // no repeated question, no category twice in a row
    expect(new Set(s.questions).size).toBe(s.questions.length);
    for (let i = 1; i < s.questions.length; i++) expect(QUESTIONS[s.questions[i]].cat).not.toBe(QUESTIONS[s.questions[i - 1]].cat);
    expect(s.phase).toBe("spin");
  });

  it.each([5, 6, 8])("1 lap, %ip: one ⏱️ and one 🐑, never adjacent", (n) => {
    for (let seed = 0; seed < 30; seed++) {
      const s = startGame(n, seed, { laps: 1 });
      expect(s.kinds.filter((k) => k === "flash").length).toBe(1);
      expect(s.kinds.filter((k) => k === "herd").length).toBe(1);
      const f = s.kinds.indexOf("flash");
      const h = s.kinds.indexOf("herd");
      expect(Math.abs(f - h)).toBeGreaterThan(1);
      expect(s.kinds[1]).toBe("normal");
    }
  });

  it("roulette numbers are random but never inside the 📐 band of the truth", () => {
    for (let seed = 0; seed < 60; seed++) {
      const s = startGame(4, seed);
      s.kinds.forEach((k, r) => {
        if (k !== "roulette") return;
        const q = QUESTIONS[s.questions[r]];
        expect(isHit(q, s.roulette[r]!, q.answer, 1)).toBe(false);
      });
    }
  });
});

describe("data", () => {
  it("every question is well formed and leaves room for every mission", () => {
    const texts = new Set<string>();
    for (const q of QUESTIONS) {
      expect(texts.has(q.text), q.text).toBe(false);
      texts.add(q.text);
      expect(q.min).toBeLessThan(q.answer);
      expect(q.answer).toBeLessThan(q.max);
      expect(clampValue(q, q.answer)).toBe(q.answer);
      expect(allowedMissions(q), q.text).toEqual(["honest", "up", "down"]);
      if (q.scale === "lin") expect(q.tol).toBeGreaterThan(0);
      if (q.scale === "log") expect(q.min, q.text).toBeGreaterThanOrEqual(10 ** -q.dec - 1e-12);
      expect(q.sd).toBeGreaterThan(0);
    }
    expect(QUESTIONS.length).toBe(104);
    // every tier is well represented
    for (const t of ["easy", "normal", "hard"] as const) expect(QUESTIONS.filter((q) => q.tier === t).length).toBeGreaterThan(20);
  });

  it("the slider range does not give the answer away (answer not at the range's middle)", () => {
    let centred = 0;
    for (const q of QUESTIONS) {
      if (q.scale !== "log") continue;
      const mid = (Math.log(q.min) + Math.log(q.max)) / 2;
      if (Math.abs(Math.log(q.answer) - mid) < Math.log(2)) centred++;
    }
    expect(centred).toBe(0);
  });
});

describe("scoring", () => {
  it("bands scale with the tier: 🟢 ×0.6 / 🟡 ×1 / 🔴 ×1.4 (relative and years)", () => {
    const find = (p: string) => QUESTIONS.find((q) => q.text.startsWith(p))!;
    const ev = find("에베레스트"); // 🟢
    expect(ev.tier).toBe("easy");
    expect(isHit(ev, 8849 * 1.05, 8849, 0)).toBe(true);
    expect(isHit(ev, 8849 * 1.07, 8849, 0)).toBe(false);
    expect(isHit(ev, 8849 * 1.29, 8849, 2)).toBe(true);
    expect(pushedSide(ev, 8849 * 1.07, 8849, "up")).toBe(true);
    const han = find("한강의 길이"); // 🟡
    expect(han.tier).toBe("normal");
    expect(isHit(han, 494 * 1.09, 494, 0)).toBe(true);
    expect(isHit(han, 494 * 1.11, 494, 0)).toBe(false);
    expect(isHit(han, 494 * 0.76, 494, 1)).toBe(true);
    expect(pushedSide(han, 494 * 1.09, 494, "up")).toBe(false);
    expect(pushedSide(han, 494 * 0.8, 494, "down")).toBe(true);
    const wall = find("만리장성"); // 🔴
    expect(wall.tier).toBe("hard");
    expect(isHit(wall, 21196 * 1.13, 21196, 0)).toBe(true);
    expect(isHit(wall, 21196 * 1.15, 21196, 0)).toBe(false);
    expect(isHit(wall, 21196 * 0.31, 21196, 2)).toBe(true);
    const iphone = find("첫 아이폰"); // 🟢 years: ±6
    expect(iphone.tier).toBe("easy");
    expect(isHit(iphone, 2013, 2007, 0)).toBe(true);
    expect(isHit(iphone, 2014, 2007, 0)).toBe(false);
    const goryeo = find("고려가"); // 🟡 years: ±10
    expect(goryeo.tier).toBe("normal");
    expect(isHit(goryeo, 928, 918, 0)).toBe(true);
    expect(isHit(goryeo, 929, 918, 0)).toBe(false);
    const jikji = find("현존 가장 오래된"); // 🔴 years: ±14
    expect(jikji.tier).toBe("hard");
    expect(isHit(jikji, 1391, 1377, 0)).toBe(true);
    expect(isHit(jikji, 1392, 1377, 0)).toBe(false);
  });

  it("answers people know exactly or can calculate are not in the bank", () => {
    for (const p of ["훈민정음이 반포된", "하루는 모두 몇 초", "1년(365일)은", "마라톤 풀코스", "어른의 치아는", "바둑판의 교차점"]) expect(QUESTIONS.some((q) => q.text.startsWith(p)), p).toBe(false);
  });

  it("anchor tiers", () => {
    expect(anchorPts(1)).toBe(ANCHOR_TIERS[0].pts);
    expect(anchorPts(0.75)).toBe(ANCHOR_TIERS[1].pts);
    expect(anchorPts(2 / 3)).toBe(ANCHOR_TIERS[2].pts);
    expect(anchorPts(1 / 3)).toBe(ANCHOR_TIERS[3].pts);
    expect(anchorPts(1 / 7)).toBe(ANCHOR_TIERS[4].pts);
    expect(anchorPts(0)).toBe(0);
  });

  it("a full ⚓ round: hits, closest, mission guess and the anchor's share", () => {
    let s = toFirstAnchorRound(startGame(4, 7, { laps: 1 }));
    s = withMission(s, "up");
    const anchor = anchorSeatAt(s)!;
    const q = questionAt(s)!;
    const t = q.answer;
    expect(pendingSeats(s)).toEqual([anchor]);
    const kind = s.kinds[s.round];
    s = applyAction(s, { type: "ANCHOR", seat: anchor, stage: s.stage, move: { value: clampValue(q, q.scale === "log" ? t * 1.5 : t + 50)!, phrase: 3 } });
    expect(s.phase).toBe("estimate");
    const [a, b, c] = estimatorsOf(s);
    const up = q.scale === "log" ? t * 1.3 : t + 30;
    s = applyAction(s, { type: "ESTIMATE", seat: a, stage: s.stage, est: { value: t, width: 0, guess: "up" } });
    s = applyAction(s, { type: "ESTIMATE", seat: b, stage: s.stage, est: { value: clampValue(q, up)!, width: 2, guess: "honest" } });
    // an illegal estimate (no mission guess) is ignored
    expect(applyAction(s, { type: "ESTIMATE", seat: c, stage: s.stage, est: { value: t, width: 1, guess: null } })).toBe(s);
    s = applyAction(s, { type: "ESTIMATE", seat: c, stage: s.stage, est: { value: clampValue(q, up)!, width: 1, guess: "down" } });
    if (kind === "herd") s = applyAction(applyAction(applyAction(s, { type: "KEEP", seat: a, stage: s.stage }), { type: "KEEP", seat: b, stage: s.stage + 0 }), { type: "KEEP", seat: c, stage: s.stage });
    expect(s.phase).toBe("reveal");
    const r = s.history[s.history.length - 1];
    const mult = kind === "double" ? 2 : 1;
    expect(r.rows[a].hit).toBe(true);
    expect(r.rows[a].closest).toBe(true);
    expect(r.rows[a].delta).toBe((WIDTHS[0].pts + CLOSEST_PTS + GUESS_PTS) * mult);
    expect(r.rows[b].success && r.rows[c].success).toBe(true);
    expect(r.successes).toBe(2);
    expect(r.anchorDelta).toBe(anchorPts(2 / 3) * mult);
    expect(s.scores[anchor]).toBe(r.anchorDelta);
  });

  it("timeouts: the anchor gets an auto anchor and an idle mark; silent estimators score 0", () => {
    let s = toFirstAnchorRound(startGame(3, 3));
    s = withMission(s, "honest");
    const anchor = anchorSeatAt(s)!;
    const idleBefore = s.idleStreak[anchor];
    s = applyAction(s, T(s));
    expect(s.autoAnchor).toBe(true);
    expect(s.anchor!.value).toBe(questionAt(s)!.answer);
    expect(s.idleStreak[anchor]).toBe(idleBefore + 1);
    s = applyAction(s, T(s));
    if (s.phase === "herd") s = applyAction(s, T(s));
    expect(s.phase).toBe("reveal");
    expect(s.history[s.history.length - 1].answered).toBe(0);
    expect(s.history[s.history.length - 1].anchorDelta).toBe(0);
  });

  it("🐑 herd: the median of first estimates is public and a revision replaces the estimate", () => {
    let s = startGame(5, 11, { laps: 1 });
    expect(s.kinds).toContain("herd");
    while (s.phase !== "ended" && (s.kinds[s.round] !== "herd" || s.phase !== "anchor")) s = applyAction(s, T(s));
    const anchor = anchorSeatAt(s)!;
    const q = questionAt(s)!;
    s = applyAction(s, { type: "ANCHOR", seat: anchor, stage: s.stage, move: { value: q.answer, phrase: -1 } });
    const est = estimatorsOf(s);
    const vals = [0.5, 0.8, 1, 2].map((f) => clampValue(q, q.scale === "log" ? q.answer * f : q.answer + (f - 1) * 40)!);
    est.forEach((seat, i) => (s = applyAction(s, { type: "ESTIMATE", seat, stage: s.stage, est: { value: vals[i], width: 1, guess: "honest" } })));
    expect(s.phase).toBe("herd");
    expect(s.herdMedian).not.toBeNull();
    // others can't see my first estimate in their view
    expect(anchorView(s, est[1]).first[est[0]]).toBeNull();
    s = applyAction(s, { type: "ESTIMATE", seat: est[0], stage: s.stage, est: { value: q.answer, width: 0, guess: "honest" } });
    for (const seat of est.slice(1)) s = applyAction(s, { type: "KEEP", seat, stage: s.stage });
    expect(s.phase).toBe("reveal");
    const r = s.history[s.history.length - 1];
    expect(r.rows[est[0]].first).toBe(vals[0]);
    expect(r.rows[est[0]].est).toBe(q.answer);
    expect(r.rows[est[0]].hit).toBe(true);
  });

  it("pull: 0 at the truth, 1 on the anchor, null when the anchor is (nearly) honest", () => {
    const ev = QUESTIONS.find((q) => q.text.startsWith("에베레스트"))!;
    expect(pullOf(ev, 8849, 8849, 8849 * 2)).toBeCloseTo(0);
    expect(pullOf(ev, 8849 * 2, 8849, 8849 * 2)).toBeCloseTo(1);
    expect(pullOf(ev, 8849 * 1.05, 8849, 8849 * 1.1)).toBeNull();
  });
});

describe("hidden information", () => {
  it("non-anchors see no mission, no question before the anchor drops, nobody else's estimate", () => {
    let s = toFirstAnchorRound(startGame(4, 5));
    const anchor = anchorSeatAt(s)!;
    const other = estimatorsOf(s)[0];
    const vo = anchorView(s, other);
    expect(vo.seed).toBe(0);
    expect(vo.missions.slice(s.round).every((m) => m === null)).toBe(true);
    expect(vo.questions[s.round]).toBe(-1);
    expect(vo.questions.slice(s.round + 1).every((q) => q === -1)).toBe(true);
    const va = anchorView(s, anchor);
    expect(va.missions[s.round]).toBe(s.missions[s.round]);
    expect(va.questions[s.round]).toBe(s.questions[s.round]);
    expect(va.missions.slice(s.round + 1).every((m) => m === null)).toBe(true);

    const q = questionAt(s)!;
    s = applyAction(s, { type: "ANCHOR", seat: anchor, stage: s.stage, move: { value: q.answer, phrase: 0 } });
    s = applyAction(s, { type: "ESTIMATE", seat: other, stage: s.stage, est: { value: q.answer, width: 1, guess: "honest" } });
    const third = estimatorsOf(s)[1];
    expect(anchorView(s, third).estimates[other]).toBeNull();
    expect(anchorView(s, other).estimates[other]).not.toBeNull();
    expect(anchorView(s, third).questions[s.round]).toBe(s.questions[s.round]);
  });

  it("bots decide from their own view only (same move whether given the full state or the view)", () => {
    let s = toFirstAnchorRound(startGame(4, 9));
    const q = questionAt(s)!;
    s = applyAction(s, { type: "ANCHOR", seat: anchorSeatAt(s)!, stage: s.stage, move: { value: q.answer * (q.scale === "log" ? 2 : 1), phrase: 2 } });
    const seat = estimatorsOf(s)[0];
    const seqA = [0.3, 0.6, 0.1, 0.9, 0.5];
    const seqB = [...seqA];
    const rA = () => seqA.push(seqA.shift()!) && seqA[0];
    const rB = () => seqB.push(seqB.shift()!) && seqB[0];
    expect(chooseBotAction(s, seat, 8, rA)).toEqual(chooseBotAction(anchorView(s, seat), seat, 8, rB));
  });

  it("Bayesian bots believe an anchor that matches their gut and doubt a far one", () => {
    const ev = QUESTIONS.find((q) => q.text.startsWith("에베레스트"))!;
    const p = Math.log(8849);
    const near = missionPosterior(ev, Math.log(8900), p, 0.25, ["honest", "up", "down"]);
    const far = missionPosterior(ev, Math.log(20000), p, 0.25, ["honest", "up", "down"]);
    expect(near.honest).toBeGreaterThan(far.honest);
    expect(far.up).toBeGreaterThan(far.down);
  });
});

describe("secure def", () => {
  it("parses client actions and rejects TIMEOUT / bad shapes", () => {
    const s = startGame(4, 1);
    expect(anchorSecure.clientAction(s, 1, { type: "TIMEOUT", stage: 0 })).toBeNull();
    expect(anchorSecure.clientAction(s, 1, { type: "ESTIMATE", stage: 0, est: { value: "1", width: 0, guess: null } })).toBeNull();
    expect(anchorSecure.clientAction(s, 1, { type: "ESTIMATE", stage: 0, est: { value: 5, width: 3, guess: null } })).toBeNull();
    expect(anchorSecure.clientAction(s, 1, { type: "ESTIMATE", stage: 0, est: { value: 5, width: 1, guess: "sideways" } })).toBeNull();
    expect(anchorSecure.clientAction(s, 1, { type: "ESTIMATE", stage: 0, est: { value: 5, width: 1, guess: "up" } })).toEqual({ type: "ESTIMATE", seat: 1, stage: 0, est: { value: 5, width: 1, guess: "up" } });
    expect(anchorSecure.clientAction(s, 2, { type: "ANCHOR", stage: 3, move: { value: 9, phrase: 1 } })).toEqual({ type: "ANCHOR", seat: 2, stage: 3, move: { value: 9, phrase: 1 } });
    expect(anchorSecure.clientAction(s, 2, { type: "READY", stage: 3, seat: 0 })).toEqual({ type: "READY", seat: 2, stage: 3 });
  });

  it("no string or number in a non-anchor's view reveals the current mission before the reveal", () => {
    const s = toFirstAnchorRound(startGame(5, 21));
    const other = estimatorsOf(s)[0];
    const v = anchorSecure.view(s, other);
    expect(v.missions[s.round]).toBeNull();
    expect(v.seed).toBe(0);
    expect(JSON.stringify(v.missions)).not.toContain(String(s.missions[s.round]));
  });
});

describe("whole games", () => {
  it.each([3, 4, 6, 8])("%ip bots finish, scores add up, rankings and stats are sane", (n) => {
    const { state, steps } = playOut(Array.from({ length: n }, (_, i) => 1 + ((i * 3) % 10)), 300 + n);
    expect(state.phase).toBe("ended");
    expect(steps).toBeLessThan(5000);
    const sum = state.history.reduce((a, h) => a + h.rows.reduce((b, r) => b + r.delta, 0) + h.anchorDelta, 0);
    expect(state.scores.reduce((a, b) => a + b, 0)).toBe(sum);
    const ranks = computeRankings(state);
    expect(ranks[0].rank).toBe(1);
    expect(state.outcome!.winners).toContain(ranks[0].seat);
    const st = anchorStats(state, 0);
    expect(st.maxScore).toBe(state.scores[0]);
    expect(st.anchorTurns).toBe(2);
    titles(state);
  });

  it("ended view is complete (missions public) and has no seed", () => {
    const { state } = playOut([5, 5, 5], 77);
    const v = anchorView(state, 1);
    expect(v.seed).toBe(0);
    expect(v.missions.filter((m) => m !== null).length).toBe(state.kinds.filter((k) => k !== "roulette").length);
  });

  it("READY from everyone skips the reveal timer", () => {
    let s = startGame(3, 2);
    s = applyAction(s, T(s));
    s = applyAction(s, T(s));
    expect(s.phase).toBe("reveal");
    const round = s.round;
    for (let seat = 0; seat < 3; seat++) s = applyAction(s, { type: "READY", seat, stage: s.stage });
    expect(s.round).toBe(round + 1);
  });
});
