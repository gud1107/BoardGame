"use client";

import { useState } from "react";
import { ALL_ROLES, ROLES, TROUBLED, VILLAGERS, type RoleId } from "./roles";
import { aliveNeighbours, playerSeats, teacherHalf, type GameState, type Seat, type Statement } from "./engine";
import { ROLE_TEMPLATES, nightLabel, roleLabel, seatNo, stmtText, type Template } from "./text";
import { SEAT_COLORS } from "./VillageCircle";

/**
 * 증언 작성기: 주장할 역할을 고르고, 그 역할이 알 법한 정보를 문장으로 만든다. 진실이든
 * 거짓이든 같은 틀이라 다른 사람은 구분할 수 없다 — 악은 여기서 거짓 증언을 짓는다.
 */
export default function ClaimBuilder({
  v,
  me,
  presetRole,
  onSubmit,
  onClose,
}: {
  v: GameState;
  me: Seat;
  presetRole: RoleId | null;
  onSubmit: (role: RoleId | null, stmts: Statement[]) => void;
  onClose: () => void;
}) {
  const [role, setRole] = useState<RoleId | null>(presetRole);
  const [stmts, setStmts] = useState<Statement[]>([]);
  const [night, setNight] = useState(Math.max(1, v.night));
  const [seats, setSeats] = useState<Seat[]>([]);
  const [value, setValue] = useState(0);
  const [mortRole, setMortRole] = useState<RoleId>("lamplighter");
  const template: Template | undefined = role ? ROLE_TEMPLATES[role] : undefined;
  const all = playerSeats(v);
  const need = template === "shaman" ? 3 : template === "minion" || template === "face" ? 2 : template === "teacher" ? 0 : 1;
  const seatPool = template === "mortician" ? all.filter((i) => !v.players[i].alive && i !== me) : all;

  function toggle(seat: Seat) {
    setSeats((cur) => (cur.includes(seat) ? cur.filter((x) => x !== seat) : [...cur, seat].slice(-need)));
  }

  function build(): Statement | null {
    if (!template) return null;
    const n = template === "minion" || template === "teacher" ? 1 : night;
    switch (template) {
      case "minion":
        return seats.length === 2 ? { kind: "minion", night: 1, seats, value: 1 } : null;
      case "teacher": {
        const half = teacherHalf(v, me);
        return { kind: "count", night: 1, seats: half, value: Math.min(value, half.length) };
      }
      case "fence": {
        if (seats.length !== 1) return null;
        const nb = aliveNeighbours(v, seats[0]);
        return { kind: "count", night: n, seats: nb, value: Math.min(value, nb.length), about: seats[0] };
      }
      case "shaman":
        return seats.length === 3 ? { kind: "demon", night: n, seats, value: value ? 1 : 0 } : null;
      case "well":
        return seats.length === 1 ? { kind: "good", night: n, seats, value: 1 } : null;
      case "face":
        return seats.length === 2 ? { kind: "same", night: n, seats, value: value ? 1 : 0 } : null;
      case "mortician":
        return seats.length === 1 ? { kind: "role", night: n, seats, value: 1, role: mortRole } : null;
      case "magpie":
        return seats.length === 1 ? { kind: "evil", night: n, seats, value: value ? 1 : 0 } : null;
      case "protect":
        return seats.length === 1 ? { kind: "protect", night: n, seats, value: 1 } : null;
      case "master":
        return seats.length === 1 ? { kind: "master", night: n, seats, value: 1 } : null;
    }
  }
  const draft = build();

  const btn = (on: boolean) =>
    `rounded-lg border px-2 py-1 text-xs font-semibold transition ${on ? "border-amber-300 bg-amber-400/20 text-amber-100" : "border-white/15 text-white/70 hover:border-white/35"}`;

  return (
    <div className="rounded-2xl border border-amber-300/30 bg-[#1b1630]/95 p-3 text-white shadow-xl" data-testid="claim-builder">
      <div className="mb-2 flex items-center justify-between">
        <b className="text-sm">✏️ 증언 작성</b>
        <button type="button" onClick={onClose} className="rounded-full px-2 text-white/60 hover:text-white" aria-label="닫기">
          ✕
        </button>
      </div>
      <p className="mb-1 text-[11px] text-white/55">1. 주장할 역할</p>
      <div className="mb-2 flex flex-wrap gap-1">
        {[...VILLAGERS, ...TROUBLED.filter((r) => r !== "sleepwalker")].map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => {
              setRole(r);
              setSeats([]);
              setValue(0);
            }}
            className={btn(role === r)}
            title={ROLES[r].text}
          >
            {ROLES[r].emoji} {ROLES[r].name}
          </button>
        ))}
        <button type="button" onClick={() => setRole(null)} className={btn(role === null)} title="역할은 밝히지 않고 정보만">
          🤐 역할 비밀
        </button>
      </div>
      {role && <p className="mb-2 text-[11px] text-white/50">{ROLES[role].text}</p>}

      {template && (
        <div className="mb-2 rounded-xl border border-white/10 p-2">
          <p className="mb-1 text-[11px] text-white/55">2. 알게 된 정보 (여러 개 추가 가능)</p>
          {template !== "minion" && template !== "teacher" && (
            <div className="mb-1.5 flex flex-wrap items-center gap-1 text-[11px]">
              언제:
              {Array.from({ length: Math.max(1, v.night) }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" onClick={() => setNight(n)} className={btn(night === n)}>
                  {template === "magpie" ? nightLabel(n, "day") : nightLabel(n)}
                </button>
              ))}
            </div>
          )}
          {need > 0 && (
            <div className="mb-1.5 flex flex-wrap gap-1">
              {seatPool.map((seat) => (
                <button
                  key={seat}
                  type="button"
                  onClick={() => toggle(seat)}
                  className={`flex h-7 min-w-7 items-center justify-center rounded-full border-2 px-1 text-xs font-black text-slate-900 ${seats.includes(seat) ? "border-white ring-2 ring-cyan-300" : "border-transparent opacity-80"}`}
                  style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }}
                  aria-pressed={seats.includes(seat)}
                  aria-label={`${seat + 1}번`}
                >
                  {seat + 1}
                </button>
              ))}
            </div>
          )}
          {(template === "teacher" || template === "fence") && (
            <div className="mb-1.5 flex flex-wrap items-center gap-1 text-[11px]">
              악한 사람 수:
              {[0, 1, 2, 3].slice(0, template === "fence" ? 3 : teacherHalf(v, me).length + 1).map((k) => (
                <button key={k} type="button" onClick={() => setValue(k)} className={btn(value === k)}>
                  {k}명
                </button>
              ))}
            </div>
          )}
          {(template === "shaman" || template === "face" || template === "magpie") && (
            <div className="mb-1.5 flex gap-1 text-[11px]">
              {(template === "shaman" ? ["악령 없음", "악령 있음"] : template === "face" ? ["다른 편", "같은 편"] : ["선한 사람", "악한 자"]).map((label, k) => (
                <button key={label} type="button" onClick={() => setValue(k)} className={btn(value === k)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {template === "mortician" && (
            <select value={mortRole} onChange={(e) => setMortRole(e.target.value as RoleId)} className="mb-1.5 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs">
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[11px] text-cyan-200">{draft ? `미리보기: ${stmtText(draft)}` : "사람을 골라 주세요"}</span>
            <button
              type="button"
              disabled={!draft || stmts.length >= 8}
              onClick={() => {
                if (!draft) return;
                setStmts((s) => [...s, draft]);
                setSeats([]);
              }}
              className="shrink-0 rounded-lg bg-cyan-500 px-2.5 py-1 text-xs font-bold text-slate-900 disabled:opacity-40"
            >
              + 추가
            </button>
          </div>
        </div>
      )}

      {stmts.length > 0 && (
        <ul className="mb-2 space-y-1 text-xs">
          {stmts.map((st, i) => (
            <li key={i} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1">
              <span>
                <b className="text-white/50">{st.kind === "evil" ? nightLabel(st.night, "day") : nightLabel(st.night)}</b> {stmtText(st)}
              </span>
              <button type="button" onClick={() => setStmts((s) => s.filter((_, k) => k !== i))} className="text-white/50 hover:text-rose-300" aria-label="삭제">
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        disabled={role === null && stmts.length === 0}
        onClick={() => onSubmit(role, stmts)}
        className="w-full rounded-xl bg-amber-500 py-2 text-sm font-bold text-slate-900 hover:bg-amber-400 disabled:opacity-40"
      >
        📢 {role ? `${ROLES[role].emoji} ${ROLES[role].name}(으)로 ` : ""}증언 올리기
      </button>
      <p className="mt-1 text-[10px] text-white/40">{seatNo(me)}의 증언으로 모두에게 공개돼요. 사실인지는 아무도 확인해 주지 않아요.</p>
    </div>
  );
}
