import * as THREE from "three";

/**
 * Table-view framing that adapts to the canvas (2026-12-05, "캐릭터가 너무 멀리 보여요").
 *
 * The camera rides one sight line toward the middle of the table and stops as
 * soon as every other player (shoulders + head, where Coyote's forehead cards
 * sit) still fits the frame. The seats beside me are what limit how close it can
 * come, so a longer lens standing further back beats a wide lens up close: the
 * neighbours shrink a little, the players across grow a lot, and everyone ends
 * up about the same size. The narrowest lens that keeps the camera inside the
 * room wins. Wide frames (fullscreen, landscape) get much closer than the old
 * fixed rule; narrow phones no longer cut off the side seats.
 *
 * Seats follow tableKit's layout: seat k sits at angle 2πk/n, position
 * (sin·r, ·, cos·r). I am seat 0, at +z, nearest the camera.
 */

export type TableShot = "table" | "overview" | "eyeLevel";

/** Lens range (vertical fov, deg) tried from narrow to wide. */
const FOV_MIN = 40;
const FOV_MAX = 76;
/** How far from the table centre the camera may stand (IndoorRoom's wall is ~9.5 m). */
const MAX_REACH = 7.4;

/**
 * Vertical fov (deg) for first person. The old rule (80° portrait / 68° otherwise)
 * stays for regular frames; a wide frame (fullscreen monitor, landscape phone) is
 * capped near 90° across so the table doesn't shrink into a fisheye strip.
 */
export function fpvFov(aspect: number): number {
  const base = aspect < 1 ? 80 : 68;
  const capped = (2 * Math.atan(1 / Math.max(0.2, aspect)) * 180) / Math.PI;
  return Math.max(56, Math.min(base, capped));
}

const SHOTS: Record<TableShot, { elev: number; targetY: number; targetZ: number; minBack: number }> = {
  // a little above the players' eyes, looking just past the table centre
  table: { elev: 0.27, targetY: 0.42, targetZ: -0.16, minBack: 0.62 },
  // high enough to read the cards laid on the felt
  overview: { elev: 0.6, targetY: 0.1, targetZ: -0.04, minBack: 0.5 },
  eyeLevel: { elev: 0.15, targetY: 0.32, targetZ: -0.15, minBack: 0.55 },
};

const _cam = new THREE.PerspectiveCamera();
const _v = new THREE.Vector3();

function fitPoints(seatR: number, tableY: number, seats: number, shot: TableShot): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const tableR = seatR - 0.72;
  for (let k = 1; k < seats; k++) {
    const a = (k / seats) * Math.PI * 2;
    const sx = Math.sin(a);
    const sz = Math.cos(a);
    // shoulders (sideways from the seat) and the top of the head
    const px = sz * 0.34;
    const pz = -sx * 0.34;
    pts.push(new THREE.Vector3(sx * seatR + px, 1.2, sz * seatR + pz));
    pts.push(new THREE.Vector3(sx * seatR - px, 1.2, sz * seatR - pz));
    pts.push(new THREE.Vector3(sx * seatR, 1.8, sz * seatR));
  }
  // the play area on the felt (piles, boards, cards laid in front of seats — mine too),
  // most of the way out for the reveal overview
  const reach = shot === "overview" ? tableR - 0.4 : tableR * 0.75;
  for (let k = 0; k < Math.max(4, seats); k++) {
    const a = (k / Math.max(4, seats)) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.sin(a) * reach, tableY, Math.cos(a) * reach));
  }
  return pts;
}

function fits(pts: THREE.Vector3[]): boolean {
  for (const p of pts) {
    _v.copy(p).applyMatrix4(_cam.matrixWorldInverse);
    if (_v.z > -0.1) return false; // behind / at the lens
    _v.applyMatrix4(_cam.projectionMatrix);
    if (Math.abs(_v.x) > 0.92 || _v.y > 0.9 || _v.y < -0.94) return false;
  }
  return true;
}

export interface TableCameraShot {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

/**
 * Where the table camera sits and looks, and with what lens, for this frame.
 * Pure (no React), so it can be memoised on size and unit-tested.
 */
export function fitTableCamera(opts: { seatR: number; tableY: number; seats: number; aspect: number; shot: TableShot; elev?: number }): TableCameraShot {
  const { seatR, tableY, seats, shot } = opts;
  const aspect = Math.max(0.3, Math.min(4, opts.aspect || 1));
  const s = SHOTS[shot];
  const target = new THREE.Vector3(0, tableY + s.targetY, s.targetZ * seatR);
  // tall frames are bound by their width, so the spare height goes to looking further
  // down: the felt (and the cards on it) grows while the players keep their size
  const elev = opts.elev ?? (shot === "table" ? (aspect < 1.25 ? 0.5 : aspect < 1.6 ? 0.42 : 0.34) : s.elev);
  const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
  // never inside / in front of my own seat (TableScene seats my body there in table view)
  const dMin = (seatR + s.minBack - target.z) / dir.z;
  const dReach = (MAX_REACH - target.z) / dir.z;
  const pts = fitPoints(seatR, tableY, Math.max(2, seats), shot);
  const place = (d: number) => {
    _cam.position.copy(target).addScaledVector(dir, d);
    _cam.lookAt(target);
    _cam.updateMatrixWorld(true);
  };
  /** Closest distance on this lens that fits everyone (searching up to `hi`), or null. */
  const closest = (fov: number, hi: number): number | null => {
    _cam.fov = fov;
    _cam.aspect = aspect;
    _cam.near = 0.05;
    _cam.far = 200;
    _cam.updateProjectionMatrix();
    place(dMin);
    if (fits(pts)) return dMin;
    place(hi);
    if (!fits(pts)) return null;
    let lo = dMin;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      place(mid);
      if (fits(pts)) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  const shotAt = (fov: number, d: number): TableCameraShot => centred(target.clone().addScaledVector(dir, d), target, fov, pts, labelTops(seatR, seats));
  for (let fov = FOV_MIN; fov <= FOV_MAX; fov += 4) {
    const d = closest(fov, Math.max(dMin, dReach));
    if (d !== null) return shotAt(fov, d);
  }
  // even the widest lens needs to leave the room: stand back past the wall rather than crop players
  return shotAt(FOV_MAX, closest(FOV_MAX, dMin + 20) ?? dMin + 20);
}

/** Where the name tags above the other players' heads reach. */
function labelTops(seatR: number, seats: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let k = 1; k < Math.max(2, seats); k++) {
    const a = (k / Math.max(2, seats)) * Math.PI * 2;
    out.push(new THREE.Vector3(Math.sin(a) * seatR, 2.15, Math.cos(a) * seatR));
  }
  return out;
}

const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Vertical middle (NDC) of what has to be seen, on the camera as placed in _cam. */
function contentMid(pts: THREE.Vector3[], tops: THREE.Vector3[]): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of [...pts, ...tops]) {
    const y = _v.copy(p).project(_cam).y;
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return (lo + hi) / 2;
}

/**
 * Tilt the shot so the players + felt sit in the middle of the frame instead of
 * leaving a band of empty sky (or floor) — keeps everything that fitted in frame.
 */
function centred(position: THREE.Vector3, target: THREE.Vector3, fov: number, pts: THREE.Vector3[], tops: THREE.Vector3[]): TableCameraShot {
  const dist = position.distanceTo(target);
  const aim = (t: THREE.Vector3) => {
    _cam.position.copy(position);
    _cam.lookAt(t);
    _cam.updateMatrixWorld(true);
  };
  aim(target);
  const mid = contentMid(pts, tops);
  if (Math.abs(mid) < 0.03) return { position, target, fov };
  _f.copy(target).sub(position).normalize();
  _r.crossVectors(_f, UP).normalize();
  // content below the middle (mid < 0) → tilt down, i.e. rotate the view about its right axis
  let angle = Math.atan(mid * Math.tan((fov * Math.PI) / 360));
  for (let i = 0; i < 4; i++, angle /= 2) {
    const t = position.clone().addScaledVector(_f.clone().applyAxisAngle(_r, angle), dist);
    aim(t);
    if (fits(pts)) return { position, target: t, fov };
  }
  return { position, target, fov };
}
