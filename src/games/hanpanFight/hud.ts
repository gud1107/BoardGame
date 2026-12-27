/**
 * 한판 붙자! 시합 화면의 숫자들 (룰북 §8): 체력 · 기력 · 시간 · 이어 치기 · 알림.
 *
 * 1초에 60번 바뀌는 값이라 React를 거치지 않고 화면 조각(`data-h`)을 직접 고친다. 바뀐 것만 쓴다.
 * 색으로만 알리는 신호는 없다: 위기는 ❗, 기력은 글자로도 알려 준다.
 */

import { BURST_COST, FPS, GAUGE_MAX } from "./data";
import { PH, maxHp, type Rules, type Sim } from "./sim";

export type Tone = "hit" | "good" | "warn" | "info";
const TONE: Record<Tone, string> = { hit: "#fca5a5", good: "#6ee7b7", warn: "#fde047", info: "#bfdbfe" };

export type BannerTone = "round" | "go" | "ko" | "win" | "warn";
const BANNER: Record<BannerTone, [color: string, glow: string]> = {
  round: ["#f8fafc", "rgba(59,130,246,0.75)"],
  go: ["#fde047", "rgba(234,88,12,0.85)"],
  ko: ["#fecaca", "rgba(220,38,38,0.95)"],
  win: ["#fde68a", "rgba(217,119,6,0.85)"],
  warn: ["#fdba74", "rgba(190,18,60,0.8)"],
};

/** 맞은 만큼 남아 있던 붉은 막대가 줄어드는 빠르기 (초당) · 기다리는 시간 */
const LAG_RATE = 0.75;
const LAG_WAIT = 380;

export class Hud {
  private el = new Map<string, HTMLElement>();
  private was = new Map<string, string>();
  private lag: [number, number] = [1, 1];
  private wait: [number, number] = [0, 0];
  private combo: [{ n: number; left: number }, { n: number; left: number }] = [{ n: 0, left: 0 }, { n: 0, left: 0 }];
  private run = new Map<string, Animation>();

  /** 화면 조각을 모은다. 이름표가 바뀔 때마다 다시 부른다 */
  attach(root: HTMLElement | null) {
    this.el.clear();
    this.was.clear();
    root?.querySelectorAll<HTMLElement>("[data-h]").forEach((n) => this.el.set(n.dataset.h!, n));
  }

  /** 새 시합 */
  reset() {
    this.lag = [1, 1];
    this.wait = [0, 0];
    for (const c of this.combo) {
      c.n = 0;
      c.left = 0;
    }
    for (const a of this.run.values()) a.cancel();
    this.run.clear();
    this.was.clear();
  }

  private css(key: string, prop: "transform" | "opacity", v: string) {
    const id = `${key}.${prop}`;
    if (this.was.get(id) === v) return;
    this.was.set(id, v);
    const n = this.el.get(key);
    if (n) n.style[prop] = v;
  }

  private data(key: string, name: string, v: string) {
    const id = `${key}#${name}`;
    if (this.was.get(id) === v) return;
    this.was.set(id, v);
    this.el.get(key)?.setAttribute(`data-${name}`, v);
  }

  private text(key: string, v: string) {
    const id = `${key}=`;
    if (this.was.get(id) === v) return;
    this.was.set(id, v);
    const n = this.el.get(key);
    if (n) n.textContent = v;
  }

  private play(key: string, frames: Keyframe[], ms: number, easing = "ease-out") {
    const n = this.el.get(key);
    if (!n || typeof n.animate !== "function") return;
    this.run.get(key)?.cancel();
    this.run.set(key, n.animate(frames, { duration: ms, easing, fill: "both" }));
  }

  paint(s: Sim, r: Rules, ms: number) {
    // 라운드가 갈린 뒤에는 이어 치기와 기력 알림을 치운다
    const on = s.phase <= PH.ko;
    for (const k of [0, 1] as const) {
      const b = s.f[k], o = s.f[1 - k];
      const hp = Math.max(0, b.hp) / maxHp(r, k);
      if (hp > this.lag[k]) this.lag[k] = hp;
      else if (hp < this.lag[k]) {
        // 이어 맞는 동안은 기다렸다가 한꺼번에 줄인다
        this.wait[k] = b.combo > 0 && b.hp > 0 ? LAG_WAIT : this.wait[k] - ms;
        if (this.wait[k] <= 0) this.lag[k] = Math.max(hp, this.lag[k] - (LAG_RATE * ms) / 1000);
      }
      this.css(`hp${k}`, "transform", `scaleX(${hp.toFixed(3)})`);
      this.css(`lag${k}`, "transform", `scaleX(${this.lag[k].toFixed(3)})`);
      this.data(`bar${k}`, "low", hp > 0 && hp < 0.3 ? "1" : "");
      const g = b.gauge >= GAUGE_MAX ? "full" : b.gauge >= BURST_COST ? "half" : "";
      this.css(`g${k}`, "transform", `scaleX(${(b.gauge / GAUGE_MAX).toFixed(3)})`);
      this.data(`gbar${k}`, "g", g);
      this.text(`gtext${k}`, !on ? "" : g === "full" ? "초필살 준비!" : g === "half" ? "탈출 가능" : "");
      const w = k ? s.w1 : s.w0;
      for (let i = 0; i < 3; i++) this.data(`pip${k}${i}`, "on", i < w ? "1" : "");

      // 이어 치기: 때리는 쪽에 보여 준다
      const c = this.combo[k];
      if (o.combo >= 2 && on) {
        if (o.combo !== c.n) {
          this.text(`cn${k}`, String(o.combo));
          this.text(`cd${k}`, String(o.cdmg));
          this.play(`cn${k}`, [{ transform: "scale(1.7)" }, { transform: "scale(1)" }], 170);
          this.css(`combo${k}`, "opacity", "1");
        }
        c.n = o.combo;
        c.left = 1100;
      } else if (c.n) {
        c.left -= ms;
        if (c.left <= 0) {
          c.n = 0;
          this.css(`combo${k}`, "opacity", "0");
        }
      }
    }
    const sec = Math.ceil(s.clock / FPS);
    this.text("clock", r.train ? "∞" : String(sec));
    this.data("clock", "hot", !r.train && sec <= 10 ? "1" : "");
  }

  /** 옆에 뜨는 짧은 알림 */
  call(side: 0 | 1, text: string, tone: Tone) {
    const key = `call${side}`;
    const n = this.el.get(key);
    if (!n) return;
    n.textContent = text;
    n.style.color = TONE[tone];
    this.play(
      key,
      [
        { opacity: 0, transform: `translateX(${side ? 26 : -26}px) scale(0.8)` },
        { opacity: 1, transform: "translateX(0) scale(1.08)", offset: 0.14 },
        { opacity: 1, transform: "translateX(0) scale(1)", offset: 0.75 },
        { opacity: 0, transform: "translateX(0) scale(1)" },
      ],
      1050,
    );
  }

  /** 가운데 큰 글자 */
  banner(text: string, sub: string, tone: BannerTone, ms = 1300) {
    const t = this.el.get("btext"), u = this.el.get("bsub");
    if (!t || !u) return;
    t.textContent = text;
    t.style.color = BANNER[tone][0];
    t.style.textShadow = `0 0 26px ${BANNER[tone][1]}, 0 4px 0 rgba(0,0,0,0.55)`;
    u.textContent = sub;
    u.style.display = sub ? "" : "none";
    const slam = tone === "ko" || tone === "go";
    this.play(
      "banner",
      [
        { opacity: 0, transform: `scale(${slam ? 2.4 : 1.35})` },
        { opacity: 1, transform: "scale(0.96)", offset: Math.min(0.4, 130 / ms) },
        { opacity: 1, transform: "scale(1)", offset: Math.min(0.5, 220 / ms) },
        { opacity: 1, transform: "scale(1.02)", offset: 0.82 },
        { opacity: 0, transform: "scale(1.06)" },
      ],
      ms,
    );
  }

  /** 초필살: 그림이 스치고 기술 이름이 뜬다 */
  cut(side: 0 | 1, name: string) {
    this.text("cutname", name);
    for (const k of [0, 1] as const) this.css(`cut${k}`, "opacity", k === side ? "1" : "0");
    const d = side ? 1 : -1;
    this.play("cut", [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], 860, "linear");
    this.play(`cut${side}`, [{ transform: `translateX(${d * 60}%)` }, { transform: "translateX(0)", offset: 0.22 }, { transform: `translateX(${-d * 5}%)` }], 860);
    this.play("cutname", [{ transform: `translateX(${-d * 50}%)`, opacity: 0 }, { transform: "translateX(0)", opacity: 1, offset: 0.25 }, { transform: `translateX(${d * 3}%)`, opacity: 1 }], 860);
  }

  /** 터치 단추의 모양: 초필살을 쓸 수 있나, 지금 맞는 중이라 탈출할 수 있나 */
  pad(s: Sim, me: 0 | 1) {
    const b = s.f[me];
    const hurt = b.combo > 0;
    const on = hurt ? b.gauge >= BURST_COST : b.gauge >= GAUGE_MAX;
    this.data("sup", "on", on ? "1" : "");
    this.text("suptext", hurt && on ? "탈출" : "초필살");
  }
}
