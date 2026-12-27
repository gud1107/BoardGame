/**
 * 한판 붙자! 온라인 방의 진행 (룰북 §11). 화면도 Supabase도 모르는 한 기기의 두뇌다.
 *
 * - **진행표(Series)는 방장이**, **시합은 두 선수의 기기가** 계산한다. 손님은 진행표를 받기만 하고, 두 선수는
 *   누른 단추(`in`)를 모두에게 보낸다. 방장이 느려도 두 선수의 시합은 느려지지 않는다.
 * - 시합마다 번호(no)와 판본(gen)이 있다. 누가 끊기거나 계산이 어긋나면 방장이 판본을 올리고 확인된 마지막
 *   상태를 모두에게 나눠 준다(`resync`). 다른 판본의 단추는 버린다.
 * - 선수가 AWAY_MS 동안 조용하면 AI가 대신하고, 돌아오면(`back`) 다시 사람이 조종한다.
 * - 방장이 사라지면 남은 사람이 차례로(hostHeir) 진행표를 이어받는다. 이어받을 때마다 세대(term)가 오르고,
 *   옛 방장은 더 새 진행표를 듣는 순간 손님으로 물러난다.
 *
 * room.sim.test.ts가 지연·끊김이 있는 가짜 통신으로 여러 기기를 돌려 시험한다.
 */

import { hostHeir } from "@/games/shared/room/hostHeir";
import { HOST_GRACE_MS, HOST_SILENT_MS, hostGoneAt, newerHost, type Term } from "@/games/shared/room/hostWatch";
import { Netplay, readPacket, resume, type InputPacket } from "./rollback";
import { FIGHTERS } from "./data";
import * as S from "./series";
import type { Series, SeriesOptions } from "./series";
import { unpackSim, winnerOf, type Sim } from "./sim";

export type RoomEvent = "series" | "pick" | "cheer" | "loaded" | "in" | "need" | "state" | "resync" | "back" | "done";
export const ROOM_EVENTS: readonly RoomEvent[] = ["series", "pick", "cheer", "loaded", "in", "need", "state", "resync", "back", "done"];

/** 선수가 이만큼 조용하면 AI가 대신한다. 그동안 상대도 멈춰 있어서 다른 게임(10초)보다 짧다 */
export const AWAY_MS = 7000;
/** 방장의 진행표 되풀이 (손님은 이걸로 방장이 살아 있는지 안다) */
export const BEAT_MS = 2000;
/** 방장이 끝을 못 봤을 때 선수의 보고를 믿기까지 */
const TRUST_MS = 3500;
/** 상태를 가진 사람이 없을 때 시합을 처음부터 다시 열기까지 */
const LOST_MS = 7000;
const ASK_MS = 1000;
/** 판본을 다시 올리기까지 */
const BUMP_MS = 1500;
/** 방장이 상대 선수이면 이만큼만 조용해도 사라진 것으로 본다 (단추가 1초에 15번은 온다) */
const RIVAL_SILENT_MS = 5000;
const EARLY_MAX = 90;

export interface RoomIO {
  send(event: RoomEvent, payload: Record<string, unknown>): void;
  /** 진행표나 시합이 바뀌었다: 다시 그린다 */
  changed(): void;
  /** 멈추지 않는 시각 (ms) */
  now(): number;
  rnd(): number;
  /** 서버가 나에게 대답하나 — 방장이 명단에 남아 있으면 끊긴 쪽이 나일 수도 있다 */
  probe(): Promise<boolean>;
  /** 내가 방장이 됐다(true) · 물러났다(false) */
  hosting(on: boolean): void;
  cheer(seat: number, side: 0 | 1): void;
}

/** 지금 화면에 알릴 것 */
export type RoomNotice = "none" | "rival" | "host" | "heir" | "state" | "stale";

const isSide = (x: unknown): x is 0 | 1 => x === 0 || x === 1;

export class FightRoom {
  series: Series | null = null;
  runner: Netplay | null = null;
  /** 진행표의 세대. 아직 아무것도 못 들었으면 −1 */
  term: Term = [-1, 0];
  /** 다른 버전의 방이다 (새로고침해야 한다) */
  stale = false;

  /** runner가 계산하는 시합 [번호, 판본] */
  private key: [number, number] = [0, -1];
  private at = 0;
  private updated = 0;
  private sentAt = 0;
  /** 손님: 방장 소식을 들은 시각 · 방장이 명단에서 빠진 시각 */
  private heardAt = 0;
  private goneAt: number | null = null;
  private hostSeat: number | null = null;
  private present = new Set<number>();
  /** 방장: 명단에서 빠진 시각 · 쪽마다 마지막 입력을 받은 시각 */
  private leftAt = new Map<number, number>();
  private inAt: [number, number] = [0, 0];
  private early: { n: number; g: number; s: 0 | 1; p: InputPacket }[] = [];
  private askAt = 0;
  /** 상태가 없는 채로 지낸 시작 시각 */
  private lostAt = 0;
  private backAt = 0;
  private lastMask = -1;
  private lastSend = 0;
  private overAt = 0;
  private frameAt = -Infinity;
  private done: { no: number; w: 0 | 1; st: Sim; at: number } | null = null;
  private told = 0;
  private probing = false;
  private provenAt = -Infinity;
  private bumpAt = -Infinity;
  /** 내 화면에 두 선수가 다 나온 시합 */
  private readyNo = 0;

  constructor(
    private io: RoomIO,
    public seat: number,
    public host: boolean,
  ) {
    const now = io.now();
    this.updated = now;
    this.heardAt = now;
    if (host) {
      this.term = [0, seat];
      this.hostSeat = seat;
    }
  }

  /* ── 읽기 ─────────────────────────────────────────────────────────── */

  /** 이 단계의 남은 ms (fight에서는 지난 ms) */
  left(): number {
    const s = this.series;
    if (!s) return 0;
    const past = this.io.now() - this.at;
    return s.phase === "fight" ? s.left + past : Math.max(0, s.left - past);
  }

  mySide(): 0 | 1 | -1 {
    return this.series ? S.sideOf(this.series, this.seat) : -1;
  }

  /** 지금 이 기기의 시합 계산이 진행표와 맞나 */
  fresh(): boolean {
    const m = this.series?.match;
    return !!this.runner && !!m && this.key[0] === m.no && this.key[1] === m.gen;
  }

  notice(): RoomNotice {
    if (this.stale) return "stale";
    const s = this.series;
    if (!s) return "none";
    if (!this.host) {
      const gone = this.hostGone(this.io.now());
      if (gone !== null) return this.io.now() - gone > HOST_GRACE_MS ? "heir" : "host";
    }
    if (s.phase !== "fight") return "none";
    if (!this.fresh()) return "state";
    return this.runner!.waiting > 30 ? "rival" : "none";
  }

  /* ── 하는 일 ──────────────────────────────────────────────────────── */

  /** 방장: 시작 · 다시 시작 */
  start(seats: { bot: number; ch?: number; away?: boolean }[], opt: SeriesOptions) {
    if (!this.host) return;
    const s = this.series;
    this.commit(S.newSeries(seats, opt, this.io.rnd, s ? (s.match?.no ?? s.from) : 0));
  }

  /** 방장: 방금 들어온 사람에게 지금 진행표를 알려 준다 */
  hello() {
    if (!this.host || !this.series) return;
    this.sentAt = this.io.now();
    this.io.send("series", { s: this.packed(), t: this.term });
  }

  pick(ch: number, ready: boolean) {
    const s = this.series;
    if (!s || !S.canPick(s, this.seat)) return;
    if (this.host) return this.commit(S.pick(s, this.seat, ch, ready));
    this.io.send("pick", { s: this.seat, ch, ready });
    // 답을 기다리지 않고 바로 보여 준다
    this.series = S.pick(s, this.seat, ch, ready);
    this.io.changed();
  }

  cheer(side: 0 | 1) {
    const s = this.series;
    if (!s) return;
    this.io.send("cheer", { s: this.seat, side });
    this.io.cheer(this.seat, side);
    const cur = this.packed();
    const next = S.bet(cur, this.seat, side);
    if (next === cur) return;
    if (this.host) return this.commit(next);
    this.series = next;
    this.at = this.io.now();
    this.io.changed();
  }

  /** 내 화면에 두 선수가 다 나왔다 */
  ready() {
    const s = this.series, side = this.mySide();
    if (!s?.match || side === -1) return;
    this.readyNo = s.match.no;
    if (s.phase !== "load") return;
    if (this.host) return this.commit(S.loaded(s, s.match.no, side));
    this.io.send("loaded", { no: s.match.no, side });
  }

  /* ── 통신 ─────────────────────────────────────────────────────────── */

  on(event: RoomEvent, raw: unknown) {
    const x = (raw ?? {}) as Record<string, unknown>;
    const now = this.io.now();
    const s = this.series;
    switch (event) {
      case "series":
      case "resync":
        return this.hear(x, event === "resync");
      case "in": {
        const n = Number(x.n), g = Number(x.g), p = readPacket(x.p);
        if (!p || !isSide(x.s) || !Number.isInteger(n) || !Number.isInteger(g)) return;
        const m = s?.match;
        if (m && n === m.no) {
          this.inAt[x.s] = now;
          // 방장이 선수라면 단추가 곧 살아 있다는 소식이다
          if (m.seats[x.s] === this.hostSeat) this.heardAt = now;
        }
        if (this.runner && n === this.key[0] && g === this.key[1]) this.runner.receive(x.s, p);
        else if (n > this.key[0] || (n === this.key[0] && g > this.key[1])) {
          this.early.push({ n, g, s: x.s, p });
          if (this.early.length > EARLY_MAX) this.early.shift();
        }
        return;
      }
      case "cheer": {
        const seat = Number(x.s);
        if (!s?.seats[seat] || !isSide(x.side)) return;
        this.io.cheer(seat, x.side);
        if (this.host) this.commit(S.bet(s, seat, x.side));
        return;
      }
      case "need":
        return this.help(x);
      case "state": {
        // 방장인데 상태가 없던 내가 선수에게 물어 받았다
        const m = s?.match;
        if (!this.host || !s || !m || s.phase !== "fight" || this.fresh() || x.no !== m.no) return;
        const r = resume(m.rules, this.mySide(), x.st);
        if (!r) return;
        this.open(r, m.no, m.gen);
        this.sendState();
        this.io.changed();
        return;
      }
    }
    if (!this.host || !s) return;
    const seat = Number(x.s);
    switch (event) {
      case "pick":
        if (Number.isInteger(x.ch) && FIGHTERS[x.ch as number]) this.commit(S.pick(s, seat, x.ch as number, x.ready === true));
        return;
      case "loaded":
        if (isSide(x.side)) this.commit(S.loaded(s, Number(x.no), x.side));
        return;
      case "back":
        this.leftAt.delete(seat);
        this.commit(S.setAway(s, seat, false));
        return;
      case "done": {
        const st = unpackSim(x.st), m = s.match;
        if (st && m && isSide(x.w) && m.no === x.n && winnerOf(st) === x.w) this.done ??= { no: m.no, w: x.w, st, at: now };
        return;
      }
    }
  }

  /** 진행표를 들었다 (`st`가 있으면 시합 상태도 함께) */
  private hear(x: Record<string, unknown>, withState: boolean) {
    const s = x.s, t = x.t as Term;
    if (!S.isSeries(s) || !Array.isArray(t) || t.length !== 2 || !t.every(Number.isInteger)) return;
    if (s.sig !== S.SIGNATURE) {
      if (!this.stale) {
        this.stale = true;
        this.io.changed();
      }
      return;
    }
    const now = this.io.now();
    if (this.host) {
      if (!newerHost(t, this.term)) return;
      this.host = false;
      this.done = null;
      this.io.hosting(false);
    } else if (newerHost(this.term, t)) return;
    if (this.hostSeat !== t[1]) this.goneAt = null;
    this.term = [t[0], t[1]];
    this.hostSeat = t[1];
    this.heardAt = now;
    this.series = s;
    this.at = now;
    this.sync();
    const m = s.match;
    if (withState && m && s.phase === "fight" && !(this.fresh() && !this.runner!.gap && !this.runner!.desync)) {
      const r = resume(m.rules, this.mySide(), x.st);
      if (r) this.open(r, m.no, m.gen);
    }
    this.io.changed();
  }

  /** 누가 시합 상태를 잃었다 */
  private help(x: Record<string, unknown>) {
    const s = this.series, m = s?.match;
    if (!s || !m || s.phase !== "fight" || x.no !== m.no) return;
    const seat = Number(x.s), side = S.sideOf(s, seat);
    if (this.host) {
      if (!this.fresh()) return;
      // 선수가 잃었으면 그 사람의 지난 단추도 사라졌다 → 판본을 올려 모두 같은 데서 다시 잇는다.
      // 구경꾼이거나 AI가 대신 싸우는 자리면 지금 상태만 보내면 된다
      if (side !== -1 && !m.rules.ai[side] && x.g === m.gen) this.bump(s);
      else this.sendState();
      return;
    }
    // 방장이 묻는다: 같은 시합을 계산하던 선수가 답한다
    if (seat === this.hostSeat && this.runner && this.key[0] === m.no && this.runner.me >= 0) this.io.send("state", { no: m.no, st: this.runner.pack() });
  }

  private bump(s: Series) {
    const now = this.io.now();
    if (now - this.bumpAt < BUMP_MS) return;
    this.bumpAt = now;
    this.commit(S.bumpGen(s));
  }

  private sendState() {
    if (!this.series || !this.runner) return;
    this.sentAt = this.io.now();
    this.io.send("resync", { s: this.packed(), t: this.term, st: this.runner.pack() });
  }

  /** 보낼 진행표: 남은 시간을 지금 값으로 */
  private packed(): Series {
    return { ...this.series!, left: this.left() };
  }

  /* ── 진행표가 바뀜 ────────────────────────────────────────────────── */

  /** 방장: 바뀐 진행표를 적용하고 모두에게 알린다 */
  private commit(next: Series) {
    const was = this.series;
    if (next === was) return;
    const now = this.io.now();
    const m = next.match;
    const bumped = next.phase === "fight" && was?.phase === "fight" && was.match?.no === m?.no && was.match?.gen !== m?.gen;
    const st = bumped && this.runner && this.key[0] === m?.no ? this.runner.pack() : null;
    this.series = next;
    this.at = now;
    if (m?.no !== was?.match?.no) this.done = null;
    if (next.phase === "fight" && was?.phase !== "fight") this.inAt = [now, now];
    const r = st && m ? resume(m.rules, this.mySide(), st) : null;
    if (r && m) {
      this.open(r, m.no, m.gen);
      this.sendState();
    } else {
      this.sync();
      this.sentAt = now;
      this.io.send("series", { s: next, t: this.term });
    }
    this.io.changed();
  }

  /** 진행표에 맞는 시합 계산을 준비한다 */
  private sync() {
    const s = this.series, m = s?.match;
    if (!s || !m) {
      this.runner = null;
      this.key = [s?.from ?? 0, 99];
      this.early = this.early.filter((e) => e.n > this.key[0]);
      return;
    }
    if (this.fresh()) return;
    // 아직 아무도 움직이지 않았다: 처음부터 만든다. 이미 싸우는 중이면 상태를 받아야 한다(update가 묻는다)
    if (s.phase === "load") this.open(new Netplay(m.rules, this.mySide()), m.no, m.gen);
    else if (this.key[0] !== m.no) this.runner = null;
  }

  private open(r: Netplay, no: number, gen: number) {
    const now = this.io.now();
    this.runner = r;
    this.key = [no, gen];
    this.inAt = [now, now];
    this.lastMask = -1;
    this.lastSend = 0;
    this.overAt = 0;
    this.lostAt = 0;
    const later: typeof this.early = [];
    for (const e of this.early) {
      if (e.n === no && e.g === gen) r.receive(e.s, e.p);
      else if (e.n > no || (e.n === no && e.g > gen)) later.push(e);
    }
    this.early = later;
  }

  /* ── 시간 ─────────────────────────────────────────────────────────── */

  /** 지금 방에 있는 사람들의 자리와, 그 가운데 방장이라고 적힌 자리들 (옛 방장이 아직 적혀 있을 수 있다) */
  presence(seats: readonly number[], hosts: readonly number[]) {
    const now = this.io.now();
    const next = new Set(seats);
    next.add(this.seat);
    for (const q of this.present) if (!next.has(q)) this.leftAt.set(q, now);
    for (const q of next) this.leftAt.delete(q);
    this.present = next;
    if (this.host) return;
    // 새로고침한 방장은 명단에 있어도 이제 방장이 아니다 (진행표를 잃었다)
    if (this.hostSeat === null ? hosts.length > 0 : hosts.includes(this.hostSeat)) this.goneAt = null;
    else this.goneAt ??= now;
  }

  /** 화면을 한 번 그릴 때마다: 내 단추를 보낸다 */
  frame() {
    const now = this.io.now();
    this.frameAt = now;
    const r = this.runner, s = this.series;
    if (!r || r.me < 0 || !s || s.phase === "load" || s.phase === "pick" || !this.fresh() || this.present.size < 2) return;
    if (winnerOf(r.sim) >= 0) {
      // 끝난 뒤에도 잠깐 더 보낸다: 마지막 단추까지 가야 모두 끝을 본다
      this.overAt ||= now;
      if (now - this.overAt > 2500) return;
    }
    if (now - this.lastSend < (r.mask === this.lastMask ? 66 : 32)) return;
    this.lastSend = now;
    this.lastMask = r.mask;
    this.io.send("in", { n: this.key[0], g: this.key[1], s: r.me, p: r.packet() });
  }

  /** 0.2초마다 */
  update() {
    const now = this.io.now();
    const dt = now - this.updated;
    this.updated = now;
    // 화면을 껐다 켠 직후: 밀린 소식부터 받고 판단한다
    if (dt > 2500) {
      this.heardAt = now;
      this.inAt = [now, now];
      for (const q of this.leftAt.keys()) this.leftAt.set(q, now);
    }
    if (!this.series) return;
    if (this.host) this.lead(now, Math.min(dt, 1000));
    else this.follow(now);
    this.mend(now);
  }

  /** 상태가 없거나 어긋났으면 묻는다 */
  private mend(now: number) {
    const s = this.series, m = s?.match;
    if (!s || !m || s.phase !== "fight") {
      this.lostAt = 0;
      return;
    }
    const r = this.runner;
    if (r && this.fresh() && !r.gap && !r.desync) {
      this.lostAt = 0;
      return;
    }
    if (this.host && r && this.fresh() && (r.desync || r.me >= 0)) return this.bump(s);
    this.lostAt ||= now;
    if (this.host && now - this.lostAt > LOST_MS) {
      // 이어 갈 상태를 가진 사람이 없다
      this.lostAt = 0;
      return this.commit(S.reopen(s));
    }
    if (now - this.askAt < ASK_MS) return;
    this.askAt = now;
    this.io.send("need", { no: m.no, g: m.gen, s: this.seat });
  }

  private lead(now: number, dt: number) {
    let s = this.series!;
    // 시작한 뒤에 온 사람이 봇 자리에 앉았다
    for (const q of this.present) s = S.claim(s, q);
    // 자리를 비운 사람: 나갔거나, 있는데 조용하거나
    for (let q = 0; q < s.seats.length; q++) {
      const rec = s.seats[q];
      if (rec.bot || rec.away || q === this.seat) continue;
      const gone = this.leftAt.get(q);
      const side = S.sideOf(s, q);
      const quiet = s.phase === "fight" && side !== -1 && this.fresh() && winnerOf(this.runner!.sim) < 0 && now - this.inAt[side] > AWAY_MS;
      if ((gone !== undefined && now - gone > AWAY_MS) || quiet) s = S.setAway(s, q, true);
    }
    if (s !== this.series) this.commit(s);
    // 끝났나
    if (s.phase === "fight" && s.match) {
      const end = this.fresh() ? this.runner!.settled() : null;
      const w = end ? winnerOf(end) : -1;
      if (end && isSide(w)) return this.commit(S.finish(s, w, end));
      const d = this.done;
      if (d && d.no === s.match.no && now - d.at > TRUST_MS) return this.commit(S.finish(s, d.w, d.st));
    }
    const next = S.tick(s, dt, this.io.rnd);
    if (next.phase !== s.phase || next.match !== s.match) return this.commit(next);
    // 시간만 흘렀다: 알릴 것이 없다
    this.series = next;
    this.at = now;
    if (now - this.sentAt >= BEAT_MS) {
      this.sentAt = now;
      this.io.send("series", { s: next, t: this.term });
    }
  }

  private follow(now: number) {
    const s = this.series!;
    // 끝까지 계산한 선수는 방장에게 한 번 알린다 (방장의 화면이 꺼져 있었을 수도 있다)
    const r = this.runner, m = s.match;
    if (r && m && r.me >= 0 && s.phase === "fight" && this.fresh() && now - this.told > ASK_MS) {
      const end = r.settled();
      const w = winnerOf(end);
      if (w >= 0) {
        this.told = now;
        this.io.send("done", { n: m.no, w, st: r.pack() });
      }
    }
    // 준비됐다는 소식이 가지 않았다
    const side = this.mySide();
    if (m && side !== -1 && s.phase === "load" && this.readyNo === m.no && !m.loaded[side] && now - this.told > ASK_MS) {
      this.told = now;
      this.io.send("loaded", { no: m.no, side });
    }
    // 자리를 비운 것으로 되어 있는데 나는 여기 있다
    const mine = s.seats[this.seat];
    if (mine?.away && now - this.backAt > ASK_MS && (s.phase !== "fight" || side === -1 || now - this.frameAt < 600)) {
      this.backAt = now;
      this.io.send("back", { s: this.seat });
    }
    this.watch(now);
  }

  private hostGone(now: number): number | null {
    const s = this.series;
    const rival = s?.phase === "fight" && this.hostSeat !== null && this.fresh() && S.sideOf(s, this.hostSeat) !== -1;
    return hostGoneAt(this.goneAt, this.heardAt, now, rival ? RIVAL_SILENT_MS : HOST_SILENT_MS);
  }

  /** 방장이 살아 있나. 아니면 차례대로 이어받는다 */
  private watch(now: number) {
    const s = this.series!;
    const gone = this.hostGone(now);
    if (gone === null) return;
    const over = now - gone - HOST_GRACE_MS;
    if (over < 0) return;
    const heirs = [...this.present].filter((q) => q !== this.hostSeat && s.seats[q] && !s.seats[q].bot);
    // 시합을 계산하고 있는 사람이 먼저
    const fighters = s.phase === "fight" && s.match ? s.match.seats.filter((q) => heirs.includes(q)) : [];
    if (hostHeir(heirs, over, fighters[0]) !== this.seat) return;
    if (this.goneAt === null && now - this.provenAt > 3000) {
      if (this.probing) return;
      this.probing = true;
      void this.io
        .probe()
        .then((ok) => {
          if (ok) this.provenAt = this.io.now();
        })
        .catch(() => {})
        .finally(() => {
          this.probing = false;
        });
      return;
    }
    this.takeOver(now);
  }

  private takeOver(now: number) {
    const old = this.hostSeat;
    this.host = true;
    this.hostSeat = this.seat;
    this.term = [this.term[0] + 1, this.seat];
    this.goneAt = null;
    this.done = null;
    this.inAt = [now, now];
    let s: Series = { ...this.series!, left: this.left() };
    // 방에 없는 사람과 옛 방장은 이미 충분히 기다렸다
    for (let q = 0; q < s.seats.length; q++) if (q !== this.seat && !s.seats[q].bot && (q === old || !this.present.has(q))) s = S.setAway(s, q, true);
    // 내 자리가 비움으로 되어 있었다면 되찾는다
    s = S.setAway(s, this.seat, false);
    this.io.hosting(true);
    this.commit(s);
  }
}
