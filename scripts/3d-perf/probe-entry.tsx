// Detail-probe check for scripts/3d-perf/switch-run.mjs (ENTRY=probe-entry.tsx):
//   ?mode=fresh            no remembered verdict → the table should open low
//   ?mode=high | low       start from a remembered verdict
//   &seats=N               table size (default 8)
// The runner prints the verdict the probe left in localStorage.
import { createRoot } from "react-dom/client";
import AvalonTable3D from "@/games/avalon/three/AvalonTable3D";
import { preferLowDetail } from "@/games/shared/three/viewPref";

const q = new URLSearchParams(location.search);
const mode = q.get("mode") ?? "fresh";
const n = Number(q.get("seats") ?? 8);
localStorage.removeItem("bg.gfx.verdict.v1");
if (mode === "high" || mode === "low") localStorage.setItem("bg.gfx.verdict.v1", JSON.stringify({ tier: mode, at: 0 }));
const seats = Array.from({ length: n }, (_, i) => ({ seat: i, name: i === 0 ? "나" : `봇${i}`, isLeader: i === 1, onTeam: false, selected: false, voted: false, vote: null, questSubmitted: false, onSelect: null }));

// read once, as a board does when it mounts
const low = preferLowDetail();
(window as unknown as { __openedLow: boolean }).__openedLow = low;

function App() {
  return (
    <div style={{ width: "100%", height: 600 }}>
      <AvalonTable3D playerCount={Math.max(5, n)} viewerSeat={0} seats={seats} phase="team-proposal" round={1} teamSizes={[3, 4, 4, 5, 5]} twoFails={[false, false, false, true, false]}
        results={[]} consecutiveRejects={0} questCardsIn={0} lastQuestReveal={null} assassinSeat={null} overview={false} lowDetail={low} names={Object.fromEntries(seats.map((s) => [s.seat, s.name]))} />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
