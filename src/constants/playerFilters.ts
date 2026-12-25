import { sweetSpotHits } from "./gameSweetSpot";

/**
 * Player-count filter chips ("전체"/"2인"/"3~4인"/"5~7인"/"8인") shared between
 * the mobile/tablet catalog (`src/app/page.tsx`) and the xl+ desktop
 * dashboard (`src/components/lobby/DesktopDashboard.tsx`) — extracted
 * 2026-09-12 so both surfaces filter identically instead of drifting. The
 * desktop dashboard briefly lost this filter entirely when it was rebuilt
 * into a single full-width grid (its header only kept a text search input);
 * this file exists so restoring it there doesn't mean duplicating the
 * label/test-fn list by hand.
 */
export const PLAYER_FILTERS: { label: string; test: (min: number, max: number) => boolean; range?: [number, number] }[] = [
  { label: "전체", test: () => true },
  { label: "2인", test: (min: number, max: number) => min <= 2 && max >= 2, range: [2, 2] },
  { label: "3~4인", test: (min: number, max: number) => min <= 4 && max >= 3, range: [3, 4] },
  { label: "5~7인", test: (min: number, max: number) => min <= 7 && max >= 5, range: [5, 7] },
  { label: "8인", test: (min: number, max: number) => min <= 8 && max >= 8, range: [8, 8] },
];

/**
 * How well a game fits a chosen group size, for 🎲 랜덤 (2026-12-25): a game
 * built for exactly that size ("2인 전용") weighs 5; one known to play best at
 * that size (`GAME_SWEET_SPOT`, e.g. 스플렌더 at 2인) weighs 4; otherwise
 * 1 + 3 × the share of its player range the group covers — 1~4인 at 2인 is
 * 1.75, 2~10인 is 1.33. Every listed game can still come up.
 */
export function groupFitWeight(game: { id?: string; players: { min: number; max: number } }, range: [number, number] | undefined): number {
  if (!range) return 1;
  const { players } = game;
  const [lo, hi] = range;
  if (players.min >= lo && players.max <= hi) return 5;
  if (game.id && sweetSpotHits(game.id, range)) return 4;
  const overlap = Math.min(hi, players.max) - Math.max(lo, players.min) + 1;
  if (overlap <= 0) return 0;
  return 1 + (3 * overlap) / (players.max - players.min + 1);
}
