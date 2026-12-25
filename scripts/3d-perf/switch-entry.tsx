// Quality-switch experiment for an 8-player Avalon table (see scripts/3d-perf/switch-run.mjs).
//   ?mode=high | low        fixed detail for the whole run
//   ?mode=switch&at=8000     start low, flip lowDetail off after `at` ms
//   ?mode=remount&at=8000    same, but the table remounts (new canvas) at the flip
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { addAfterEffect, addEffect } from "@react-three/fiber";

// per-frame main-thread work (all useFrame callbacks + render), for calibrating the quality probe
const w = window as unknown as { __work: [number, number][] };
w.__work = [];
let frameStart = 0;
addEffect(() => {
  frameStart = performance.now();
});
addAfterEffect(() => {
  w.__work.push([frameStart, performance.now() - frameStart]);
});
import AvalonTable3D from "@/games/avalon/three/AvalonTable3D";

const q = new URLSearchParams(location.search);
const mode = q.get("mode") ?? "low";
const at = Number(q.get("at") ?? 8000);
const seats = Array.from({ length: 8 }, (_, i) => ({ seat: i, name: i === 0 ? "나" : `봇${i}`, isLeader: i === 2, onTeam: false, selected: false, voted: false, vote: null, questSubmitted: false, onSelect: null }));

function App() {
  const [low, setLow] = useState(mode !== "high");
  useEffect(() => {
    if (mode !== "switch" && mode !== "remount") return;
    const id = setTimeout(() => {
      (window as unknown as { __switchAt: number }).__switchAt = performance.now();
      setLow(false);
    }, at);
    return () => clearTimeout(id);
  }, []);
  return (
    <div style={{ width: "100%", height: 600 }}>
      {/* remount: a fresh canvas per detail tier, so the switch runs the opening path (prewarm + cover) */}
      <AvalonTable3D key={mode === "remount" ? String(low) : "one"} playerCount={8} viewerSeat={0} seats={seats} phase="team-proposal" round={1} teamSizes={[3, 4, 4, 5, 5]} twoFails={[false, false, false, true, false]}
        results={[]} consecutiveRejects={0} questCardsIn={0} lastQuestReveal={null} assassinSeat={null} overview={false} lowDetail={low} names={Object.fromEntries(seats.map((s) => [s.seat, s.name]))} />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
