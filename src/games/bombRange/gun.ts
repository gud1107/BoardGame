import { MAG, RELOAD_MS } from "./data";

/** 이 기기의 총 (룰북 §4): 탄창·재장전은 각자 기기가 센다. 시각은 performance.now() 기준. */
export interface LocalGun {
  ammo: number;
  /** 재장전 끝나는 시각 (0 = 재장전 아님) */
  reloadUntil: number;
  lastShot: number;
  /** 발사 번호 (방장이 같은 발을 두 번 세지 않게) */
  n: number;
}

export const newGun = (): LocalGun => ({ ammo: MAG, reloadUntil: 0, lastShot: 0, n: 0 });

/** 재장전 시작 (이미 하는 중이거나 탄창이 가득이면 false) */
export function startReload(gun: LocalGun, now: number): boolean {
  if (gun.reloadUntil > now || gun.ammo >= MAG) return false;
  gun.reloadUntil = now + RELOAD_MS;
  return true;
}

/** 재장전이 끝났으면 탄창을 채운다 */
export function settleGun(gun: LocalGun, now: number) {
  if (gun.reloadUntil && gun.reloadUntil <= now) {
    gun.reloadUntil = 0;
    gun.ammo = MAG;
  }
}
