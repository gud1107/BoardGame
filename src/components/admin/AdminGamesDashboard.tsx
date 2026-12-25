"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { getDeviceId } from "@/lib/identity/deviceId";
import { getAuthSupabase } from "@/lib/supabase/authClient";
import { PERIODS, sinceFor, type ExcludeMe, type Period } from "./adminApi";
import { Chip, Loading } from "./adminUi";
import GamesTab from "./tabs/GamesTab";
import TrendTab from "./tabs/TrendTab";
import MonthlyTab from "./tabs/MonthlyTab";
import HoursTab from "./tabs/HoursTab";
import DropOffTab from "./tabs/DropOffTab";
import RoomsTab from "./tabs/RoomsTab";
import SourcesTab from "./tabs/SourcesTab";
import ThemeTab from "./tabs/ThemeTab";
import AngelTab from "./tabs/AngelTab";
import BugReportsTab from "./tabs/BugReportsTab";
import NoticeTab from "./tabs/NoticeTab";
import GameVisibilityTab from "./tabs/GameVisibilityTab";
import ChangelogTab from "./tabs/ChangelogTab";
import SetupStatus from "./SetupStatus";
import AdminErrorBoundary from "./AdminErrorBoundary";
import IpLabelsTab from "./tabs/IpLabelsTab";
import { useIpLabels } from "./useIpLabels";
import LabeledActivityPanel from "./LabeledActivityPanel";

type TabKey = "games" | "monthly" | "trend" | "hours" | "dropoff" | "rooms" | "sources" | "theme" | "angel" | "ips" | "bugs" | "notice" | "visibility" | "changelog";

/** `period`: whether the 전체/30일/7일/오늘 filter applies. `stats`: whether "내 기록 제외" applies. */
const TABS: { key: TabKey; label: string; period: boolean; stats: boolean }[] = [
  { key: "games", label: "🎲 게임 통계", period: true, stats: true },
  { key: "monthly", label: "📅 월별", period: false, stats: true },
  { key: "trend", label: "📈 추이", period: false, stats: true },
  { key: "hours", label: "🕒 시간대", period: true, stats: true },
  { key: "dropoff", label: "🪜 이탈 분석", period: true, stats: true },
  { key: "rooms", label: "🚪 방 기록", period: true, stats: true },
  { key: "sources", label: "🧭 유입 경로", period: true, stats: true },
  { key: "theme", label: "🌗 테마", period: true, stats: true },
  { key: "angel", label: "😇 천사", period: true, stats: true },
  { key: "ips", label: "🏷️ IP 관리", period: true, stats: false },
  { key: "bugs", label: "🐛 버그 리포트", period: false, stats: false },
  { key: "notice", label: "📢 공지", period: false, stats: false },
  { key: "visibility", label: "👁 게임 관리", period: false, stats: false },
  { key: "changelog", label: "🗒 변경 기록", period: false, stats: false },
];

const TAB_KEY = "bg_admin_tab";
const EXCLUDE_KEY = "bg_admin_exclude_me";
const EXCLUDE_LABELED_KEY = "bg_admin_exclude_labeled";
/** "all" | "labeled" (only named IPs) | an IP (only that named person). */
const FOCUS_KEY = "bg_admin_focus";
const INCLUDE_CLAUDE_KEY = "bg_admin_include_claude";

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}

const noopSubscribe = () => () => {};

/**
 * Whether the database understands the @only… focus items (admin_ip_filter.sql).
 * An older is_excluded_row treats them as unknown IPs and silently keeps
 * everyone, so ask it directly: a row from 1.1.1.1 must be excluded by
 * "@only:2.2.2.2". null while checking.
 */
function useFocusFilterSupported(): boolean | null {
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    const supabase = getAuthSupabase();
    if (!supabase) return;
    let cancelled = false;
    void supabase
      .rpc("is_excluded_row", {
        r_device: null,
        r_ip: "1.1.1.1",
        r_ip_hash: null,
        p_ex_device: null,
        p_ex_ip: "@only:2.2.2.2",
        p_ex_hash: null,
      })
      .then(({ data, error }) => {
        if (!cancelled) setSupported(error ? null : data === true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return supported;
}

/**
 * The hub restores the last tab and the "내 기록 제외" choice from
 * localStorage, which the server render can't know — so it renders only
 * after hydration instead of mismatching the server HTML.
 */
export default function AdminGamesDashboard() {
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  return hydrated ? <AdminHub /> : <Loading />;
}

/**
 * /admin/games — the site admin hub. Gated by `src/proxy.ts` (login +
 * `is_site_admin()`), and every RPC re-checks `is_site_admin()` in the
 * database (supabase/game_events.sql, supabase/admin_suite.sql).
 */
function AdminHub() {
  const [tab, setTab] = useState<TabKey>(() => {
    const saved = readStored(TAB_KEY);
    return TABS.some((t) => t.key === saved) ? (saved as TabKey) : "games";
  });
  const [period, setPeriod] = useState<Period>("all");
  const [reloadKey, setReloadKey] = useState(0);
  const [myIp, setMyIp] = useState<string | null>(null);
  const [excludeMe, setExcludeMe] = useState(() => readStored(EXCLUDE_KEY) === "1");
  const [excludeLabeled, setExcludeLabeled] = useState(() => readStored(EXCLUDE_LABELED_KEY) === "1");
  const [focus, setFocus] = useState<string>(() => readStored(FOCUS_KEY) || "all");
  // Claude's test runs (recorded as "🤖 클로드") stay out of the stats unless asked for.
  const [includeClaude, setIncludeClaude] = useState(() => readStored(INCLUDE_CLAUDE_KEY) === "1");
  const [myDevice] = useState<string | null>(() => {
    try {
      return getDeviceId();
    } catch {
      return null;
    }
  });

  // The admin's own IP, shown up top, marked in device lists, and used by "내 기록 제외".
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/my-ip", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { ip?: string | null }) => {
        if (!cancelled) setMyIp(d.ip ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const since = useMemo(() => sinceFor(period), [period]);
  const { labels: ipLabels, reload: reloadIpLabels } = useIpLabels();
  // A focused person whose name was since removed falls back to everyone.
  const activeFocus = focus === "all" || focus === "labeled" || ipLabels.has(focus) ? focus : "all";
  const focusSupported = useFocusFilterSupported();
  // `ip` is a comma-separated list for the database's is_excluded_row:
  // plain IPs and @labeled exclude, @only-labeled / @only:<ip> keep only
  // those (supabase/admin_ip_labels_2.sql, admin_ip_filter.sql).
  const exclude: ExcludeMe | null = useMemo(() => {
    const items = [
      excludeMe ? myIp : null,
      excludeLabeled && activeFocus === "all" ? "@labeled" : null,
      activeFocus === "labeled" ? "@only-labeled" : null,
      activeFocus !== "all" && activeFocus !== "labeled" ? `@only:${activeFocus}` : null,
      includeClaude ? null : "@no-claude",
    ].filter(Boolean);
    if (!items.length && !excludeMe) return null;
    return { ip: items.length ? items.join(",") : null, device: excludeMe ? myDevice : null };
  }, [excludeMe, excludeLabeled, activeFocus, includeClaude, myIp, myDevice]);
  const focusLabel =
    activeFocus === "all" ? null : activeFocus === "labeled" ? "이름 붙인 IP만" : `🏷️ ${ipLabels.get(activeFocus)?.label ?? activeFocus}만`;
  const current = TABS.find((t) => t.key === tab)!;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white light:text-slate-900">🛠 관리자</h1>
          <p className="mt-1 text-xs text-white/55 light:text-slate-500">
            운영 사이트 기록 · 클로드 테스트는 「🤖 클로드」로 따로 기록(기본 제외) · 다른 사람 IP는 눌러야 보임
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300">
              👤 내 IP <span className="font-mono font-semibold">{myIp ?? "확인 중…"}</span>
            </span>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 px-2.5 py-1 text-xs text-white/80 light:border-slate-300 light:text-slate-700">
              <input
                type="checkbox"
                checked={excludeMe}
                onChange={(e) => {
                  setExcludeMe(e.target.checked);
                  store(EXCLUDE_KEY, e.target.checked ? "1" : "0");
                }}
                className="accent-amber-500"
              />
              내 기록 제외하고 보기
              <span className="text-white/55" title="이 브라우저의 기기 ID와 지금 IP에서 나온 기록을 통계에서 뺍니다">
                (이 기기·내 IP)
              </span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 px-2.5 py-1 text-xs text-white/80 light:border-slate-300 light:text-slate-700">
              <input
                type="checkbox"
                checked={excludeLabeled && activeFocus === "all"}
                disabled={activeFocus !== "all"}
                onChange={(e) => {
                  setExcludeLabeled(e.target.checked);
                  store(EXCLUDE_LABELED_KEY, e.target.checked ? "1" : "0");
                }}
                className="accent-amber-500"
              />
              이름 붙인 IP 제외
              <span className="text-white/55" title="🏷️ IP 관리에서 이름을 붙인 IP(가족·지인 등)의 기록을 통계에서 뺍니다">
                ({ipLabels.size}개)
              </span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 px-2.5 py-1 text-xs text-white/80 light:border-slate-300 light:text-slate-700">
              <input
                type="checkbox"
                checked={includeClaude}
                onChange={(e) => {
                  setIncludeClaude(e.target.checked);
                  store(INCLUDE_CLAUDE_KEY, e.target.checked ? "1" : "0");
                }}
                className="accent-amber-500"
              />
              🤖 클로드 테스트 포함
            </label>
            <label className="inline-flex items-center gap-2 rounded-full border border-white/15 px-2.5 py-1 text-xs text-white/80 light:border-slate-300 light:text-slate-700">
              보기 대상
              <select
                value={activeFocus}
                onChange={(e) => {
                  setFocus(e.target.value);
                  store(FOCUS_KEY, e.target.value);
                }}
                className="bg-transparent text-xs font-semibold text-amber-200 outline-none light:text-amber-800"
              >
                <option value="all">전체 사용자</option>
                <option value="labeled" disabled={ipLabels.size === 0}>
                  이름 붙인 IP만 ({ipLabels.size}개)
                </option>
                {[...ipLabels.values()].map((l) => (
                  <option key={l.ip} value={l.ip}>
                    🏷️ {l.label}만
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/visitors"
            className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:border-amber-400 light:border-slate-300 light:text-slate-600"
          >
            👥 방문자
          </Link>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/70 hover:border-amber-400 light:border-slate-300 light:text-slate-600"
          >
            ↻ 새로고침
          </button>
        </div>
      </div>

      <AdminErrorBoundary name="DB 설정 확인">
        <SetupStatus />
      </AdminErrorBoundary>
      <AdminErrorBoundary name="🔔 접속 알림">
        <LabeledActivityPanel key={ipLabels.size} reloadKey={reloadKey} labels={ipLabels} />
      </AdminErrorBoundary>

      <nav className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-white/10 px-4 pb-px no-scrollbar sm:mx-0 sm:px-0 light:border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTab(t.key);
              store(TAB_KEY, t.key);
            }}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition ${
              tab === t.key
                ? "border-amber-400 font-semibold text-amber-200 light:text-amber-700"
                : "border-transparent text-white/50 hover:text-white/80 light:text-slate-500"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {(current.period || current.stats) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {current.period &&
            PERIODS.map((p) => (
              <Chip key={p.key} active={period === p.key} onClick={() => setPeriod(p.key)}>
                {p.label}
              </Chip>
            ))}
          {current.stats && focusLabel && <span className="self-center text-xs font-semibold text-sky-300">· {focusLabel} 보는 중</span>}
          {current.stats && includeClaude && <span className="self-center text-xs text-violet-300">· 🤖 클로드 테스트 포함</span>}
          {current.stats && (excludeMe || (excludeLabeled && activeFocus === "all")) && (
            <span className="self-center text-xs text-amber-300/80">
              · {[excludeMe && "내 기록", excludeLabeled && activeFocus === "all" && "이름 붙인 IP"].filter(Boolean).join(" · ")} 제외 중
            </span>
          )}
          {current.stats && focusLabel && focusSupported === false && (
            <span className="self-center text-xs text-rose-300">
              · ⚠️ supabase/admin_ip_filter.sql을 실행해야 이 필터가 적용됩니다 (지금은 전체가 보입니다)
            </span>
          )}
        </div>
      )}

      <AdminErrorBoundary key={tab} name={`${current.label} 탭`}>
        {tab === "games" && <GamesTab since={since} exclude={exclude} myIp={myIp} ipLabels={ipLabels} reloadKey={reloadKey} />}
        {tab === "monthly" && <MonthlyTab exclude={exclude} reloadKey={reloadKey} />}
        {tab === "trend" && <TrendTab exclude={exclude} reloadKey={reloadKey} />}
        {tab === "hours" && <HoursTab since={since} exclude={exclude} reloadKey={reloadKey} />}
        {tab === "dropoff" && <DropOffTab since={since} exclude={exclude} reloadKey={reloadKey} />}
        {tab === "rooms" && <RoomsTab since={since} exclude={exclude} reloadKey={reloadKey} />}
        {tab === "sources" && <SourcesTab since={since} exclude={exclude} reloadKey={reloadKey} />}
        {tab === "theme" && <ThemeTab since={since} exclude={exclude} reloadKey={reloadKey} />}
        {tab === "angel" && <AngelTab since={since} exclude={exclude} reloadKey={reloadKey} />}
        {tab === "ips" && (
          <IpLabelsTab since={since} myIp={myIp} labels={ipLabels} onLabelsChanged={reloadIpLabels} reloadKey={reloadKey} />
        )}
        {tab === "bugs" && <BugReportsTab reloadKey={reloadKey} />}
        {tab === "notice" && <NoticeTab />}
        {tab === "visibility" && <GameVisibilityTab />}
        {tab === "changelog" && <ChangelogTab />}
      </AdminErrorBoundary>
    </div>
  );
}
