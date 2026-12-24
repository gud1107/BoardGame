"use client";

import { useState } from "react";
import { ROLES, teamOf, type RoleId } from "./roles";
import { bluffPool, impaired, MAX_EXTEND_MS, pendingSeats, playerSeats, type EngineAction, type GameState, type Seat } from "./engine";
import { VERDICT_LABEL, nightLabel, roleLabel, seatNo, stmtText } from "./text";
import { SEAT_COLORS } from "./VillageCircle";

/**
 * 방장 진행자 화면: 그리모어(모든 역할·중독·주인·밤 선택), 밤 정보 결정(중독·몽유병자에게
 * 줄 거짓 정보, 떠돌이·여우 감지 착오), 첫 밤 악의 거짓 역할 3개, 진행 제어(다음 단계·+30초·공지).
 */
export default function StorytellerPanel({ v, me, names, onAction }: { v: GameState; me: Seat; names: Record<Seat, string>; onAction: (a: EngineAction) => void }) {
  const [say, setSay] = useState("");
  const [bluffs, setBluffs] = useState<RoleId[] | null>(null);
  const seats = playerSeats(v);
  const pending = new Set(pendingSeats(v));
  const pool = bluffPool(v);
  const shownBluffs = bluffs ?? v.bluffs;
  const timed = v.phase !== "ended" && v.phase !== "night" && v.phase !== "stNight";

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-amber-300/40 bg-[#20170c]/95 p-3 text-amber-50 shadow-xl" data-testid="storyteller-panel">
      <div className="flex items-center justify-between">
        <b className="text-sm">📜 진행자 그리모어</b>
        <span className="text-[10px] text-amber-200/70">나만 보는 화면 — 플레이어에게 말로 알려 주지 마세요</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-left text-[11px]">
          <thead className="text-amber-200/60">
            <tr>
              <th className="py-1">자리</th>
              <th>역할</th>
              <th>상태</th>
              <th>오늘 밤 선택</th>
            </tr>
          </thead>
          <tbody>
            {seats.map((seat) => {
              const p = v.players[seat];
              const r = p.role;
              const evil = r ? teamOf(r) === "evil" : false;
              return (
                <tr key={seat} className={`border-t border-white/10 ${p.alive ? "" : "opacity-50"}`}>
                  <td className="py-1">
                    <b className="mr-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] text-slate-900" style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }}>
                      {seat + 1}
                    </b>
                    {names[seat]}
                  </td>
                  <td className={evil ? "text-rose-300" : ""}>
                    {roleLabel(r)}
                    {p.believed && p.believed !== r && <span className="text-amber-200/70"> (믿음: {roleLabel(p.believed)})</span>}
                  </td>
                  <td>
                    {p.alive ? "생존" : p.ghost ? "👻 유령표" : "💀"}
                    {v.poisoned === seat && " · 🧪중독"}
                    {r === "servant" && p.master >= 0 && ` · 주인 ${seatNo(p.master)}`}
                    {v.succession?.seat === seat && " · 🦊→악령"}
                  </td>
                  <td>
                    {v.phase === "night" && v.needs[seat] > 0 ? (v.choices[seat] ? v.choices[seat]!.map(seatNo).join("·") : pending.has(seat) ? "고르는 중…" : "-") : v.choices[seat]?.map(seatNo).join("·") ?? "-"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-amber-200/70">
        악의 거짓 역할 후보: {v.bluffs.map(roleLabel).join(" · ") || "-"} {v.killCount > 0 && v.phase === "night" && `· 오늘 밤 악령 처치 ${v.killCount}명`}
      </p>

      {v.phase === "stNight" && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-300/30 p-2">
          <b className="text-xs">🌙 {nightLabel(v.night)} 정리 — 각자에게 줄 정보를 고르세요</b>
          {v.pendingDeaths.length > 0 ? (
            <p className="text-[11px]">💀 아침에 발표될 사망: {v.pendingDeaths.map((s) => `${seatNo(s)} ${names[s] ?? ""}`).join(", ")}</p>
          ) : (
            <p className="text-[11px]">아침에 발표될 사망: 없음</p>
          )}
          {v.drafts.length === 0 && <p className="text-[11px] text-amber-200/60">오늘 밤 정보를 받을 사람이 없어요.</p>}
          {v.drafts.map((d, di) => (
            <div key={di} className="rounded-lg bg-black/20 p-1.5">
              <p className="mb-1 text-[11px]">
                <b>
                  {seatNo(d.seat)} {names[d.seat]}
                </b>{" "}
                · {roleLabel(d.src)} {impaired(v, d.seat) && <span className="text-rose-300">(중독/몽유 — 거짓을 줘도 됨)</span>}
              </p>
              <div className="flex flex-wrap gap-1">
                {d.options.map((o, oi) => (
                  <button
                    key={oi}
                    type="button"
                    onClick={() => onAction({ type: "ST_PICK", seat: me, step: v.step, draft: di, pick: oi })}
                    className={`rounded-lg border px-1.5 py-1 text-left text-[11px] ${d.pick === oi ? "border-amber-300 bg-amber-400/25" : "border-white/15 hover:border-white/35"}`}
                    aria-pressed={d.pick === oi}
                  >
                    {stmtText(o.stmt)} <span className="opacity-70">{VERDICT_LABEL[o.verdict]}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {v.night === 1 && (
            <div className="rounded-lg bg-black/20 p-1.5">
              <p className="mb-1 text-[11px]">
                <b>악에게 알려 줄 거짓 역할 3개</b> (이번 판에 없는 선한 역할)
              </p>
              <div className="flex flex-wrap gap-1">
                {pool.map((r) => {
                  const on = shownBluffs.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        const next = on ? shownBluffs.filter((x) => x !== r) : [...shownBluffs, r].slice(-3);
                        setBluffs(next);
                        if (next.length === 3) onAction({ type: "ST_BLUFFS", seat: me, step: v.step, roles: next });
                      }}
                      className={`rounded-lg border px-1.5 py-0.5 text-[11px] ${on ? "border-rose-300 bg-rose-400/20" : "border-white/15"}`}
                    >
                      {ROLES[r].emoji} {ROLES[r].name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <button type="button" onClick={() => onAction({ type: "ST_CONFIRM", seat: me, step: v.step })} className="rounded-xl bg-amber-400 py-2 text-sm font-bold text-slate-900 hover:bg-amber-300">
            🌅 새벽 열기
          </button>
        </div>
      )}

      {timed && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => onAction({ type: "ST_NEXT", seat: me, step: v.step })} className="rounded-lg border border-amber-300/50 px-2.5 py-1 text-xs font-semibold hover:bg-amber-400/15">
            ⏭ 다음 단계로
          </button>
          <button
            type="button"
            disabled={v.extendMs >= MAX_EXTEND_MS}
            onClick={() => onAction({ type: "ST_EXTEND", seat: me, step: v.step })}
            className="rounded-lg border border-amber-300/50 px-2.5 py-1 text-xs font-semibold hover:bg-amber-400/15 disabled:opacity-40"
          >
            ⏳ +30초
          </button>
        </div>
      )}
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          const t = say.trim();
          if (!t) return;
          onAction({ type: "ST_SAY", seat: me, text: t.slice(0, 160) });
          setSay("");
        }}
      >
        <input
          value={say}
          onChange={(e) => setSay(e.target.value)}
          maxLength={160}
          placeholder="📜 진행자 공지 (모두에게)"
          className="min-w-0 flex-1 rounded-lg border border-amber-300/30 bg-black/30 px-2 py-1.5 text-xs text-amber-50 placeholder:text-amber-100/40"
        />
        <button type="submit" className="rounded-lg bg-amber-500 px-3 text-xs font-bold text-slate-900">
          공지
        </button>
      </form>
    </div>
  );
}
