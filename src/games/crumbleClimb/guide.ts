import { BODY_R, FALL_MAX, FOOT_MARGIN, GRAVITY, JUMP_V, PILLAR_R } from "./data";
import { onPlatform, type Tower } from "./tower";
import type { MatchState } from "./sim";

/**
 * 착지 안내 (룰북 §9 "어디로 떨어지나") — 3D에서 "밟으려는 발판이 어느 쪽인지" 헷갈리지 않게
 * ① 지금 몸 바로 아래 발판(낙하 그림자) ② 지금 뛰면/지금 날아가는 대로면 어디에 내려앉나(착지 예측)를
 * 시뮬과 같은 착지 판정(`onPlatform` + FOOT_MARGIN, 윗면을 위→아래로 지날 때)으로 계산한다.
 * 화면 표시 전용이라 시뮬 상태는 바꾸지 않는다. 공중 조작(AIR_K)은 무시하고 지금 속도 그대로 날아간다고 본다.
 */

function solidAt(s: MatchState, i: number): boolean {
  return s.gone[i] === 0 && s.broke[i] === 0;
}

/** (x,z)에서 높이 y 이하로 가장 먼저 만나는 단단한 발판 (-1 = 없음 → 떨어짐) */
export function groundBelow(s: MatchState, tower: Tower, x: number, z: number, y: number, t: number): number {
  let best = -1;
  let top = -Infinity;
  for (const pl of tower.platforms) {
    if (pl.y > y + 0.05 || pl.y <= top) continue;
    if (!solidAt(s, pl.i)) continue;
    if (pl.y < s.collapseY) continue;
    if (!onPlatform(pl, x, z, t, FOOT_MARGIN)) continue;
    best = pl.i;
    top = pl.y;
  }
  return best;
}

export interface Landing {
  /** 내려앉을 발판 (-1 = 아무 데도 못 내림) */
  plat: number;
  x: number;
  y: number;
  z: number;
  /** 날아가는 길 (화면 점선용, 몇 프레임마다 한 점) */
  pts: { x: number; y: number; z: number }[];
}

const DT = 1 / 60;

/**
 * 지금 위치·속도로 날아가면 어디에 내리나. `jumpNow`면 땅에서 지금 점프한다고 보고 vy = JUMP_V.
 * maxMs 안에 못 내리거나 붕괴선 아래로 빠지면 plat = -1.
 */
export function predictLanding(
  s: MatchState,
  tower: Tower,
  start: { x: number; y: number; z: number; vx: number; vy: number; vz: number },
  t0: number,
  jumpNow: boolean,
  maxMs = 1800,
): Landing {
  const { vx, vz } = start;
  let { x, y, z } = start;
  let vy = jumpNow ? JUMP_V : start.vy;
  const pts: Landing["pts"] = [{ x, y, z }];
  const minD = PILLAR_R + BODY_R;
  const steps = Math.round(maxMs / 1000 / DT);
  for (let k = 1; k <= steps; k++) {
    const prevY = y;
    x += vx * DT;
    z += vz * DT;
    const d = Math.hypot(x, z);
    if (d < minD && d > 1e-6) {
      x = (x / d) * minD;
      z = (z / d) * minD;
    }
    vy = Math.max(-FALL_MAX, vy - GRAVITY * DT);
    y += vy * DT;
    if (k % 3 === 0) pts.push({ x, y, z });
    if (vy <= 0) {
      const t = t0 + k * DT * 1000;
      let land = -1;
      let top = -Infinity;
      for (const pl of tower.platforms) {
        if (prevY < pl.y - 0.02 || y > pl.y || pl.y <= top) continue;
        if (!solidAt(s, pl.i) || pl.y < s.collapseY) continue;
        if (!onPlatform(pl, x, z, t, FOOT_MARGIN)) continue;
        land = pl.i;
        top = pl.y;
      }
      if (land >= 0) {
        const py = tower.platforms[land].y;
        pts.push({ x, y: py, z });
        return { plat: land, x, y: py, z, pts };
      }
    }
    if (y < s.collapseY - 1) break;
  }
  return { plat: -1, x, y, z, pts };
}
