#!/usr/bin/env node
/**
 * Bakes the real motion-capture moves of 한판 붙자! (src/games/hanpanFight) →
 * public/models/motion/fight.json.
 *
 * Source: CMU Graphics Lab Motion Capture Database, MotionBuilder-friendly BVH release
 * (cgspeed, mirrored at github.com/una-dinosauria/cmu-mocap). "Free for use in research
 * and commercial projects worldwide" — see CREDITS.md. Frame 0 of every take is a T-pose,
 * the rest pose of VRM's normalized humanoid bones, so per bone we store
 *
 *   D_t(bone) = R_y(−yaw) · W_t(bone) · W_0(bone)⁻¹
 *
 * (world rotation relative to the T-pose, with the opponent along +z). The runtime
 * (src/games/hanpanFight/motion.ts) turns those into local rotations for whichever bones a
 * model has. Everything is baked in an orthodox stance (left foot forward); southpaw takes
 * are mirrored here, and the runtime mirrors again for the fighter on the right.
 *
 * Per clip: hips path in leg lengths — z/x from the start frame (`strip` removes the travel
 * when the simulation moves the body), y relative to the standing T-pose (`air` flattens it:
 * the simulation owns the height), plus the lowest ankle so feet stay on the floor on models
 * with other proportions.
 *
 *   node scripts/mocap/bake-fight.mjs          (downloads the BVHs into scripts/mocap/.cache)
 *   REPORT=1 node scripts/mocap/bake-fight.mjs (also prints reach / height at the hit frame)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { BVHLoader } from "three/examples/jsm/loaders/BVHLoader.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const cache = path.join(here, ".cache");
const OUT = path.join(root, "public/models/motion/fight.json");

/**
 * name → take, frames a..b at 120 fps, `hit` = the frame that lands. `aim` = the limb and
 * frame whose direction from the hips is "toward the opponent" ("face" = the shoulders' front).
 * step = source frames per stored sample (2 = 60 Hz). ground = plant the lower foot (the actor was lifted).
 */
const RH = "rightHand", LH = "leftHand", RF = "rightFoot", LF = "leftFoot";
const CLIPS = {
  // ── stances (loops) ──
  idleBox: { t: "13_17", a: 3172, b: 3253, aim: [RH, 3368], loop: 1, step: 3 },
  idleTkd: { t: "14_02", a: 4552, b: 4624, aim: [RH, 4694], mirror: 1, loop: 1, step: 3 },
  idleSsi: { t: "77_03", a: 409, b: 577, aim: ["face", 500], loop: 1, step: 6 },
  idleSword: { t: "02_07", a: 2146, b: 2246, aim: ["yaw", 0], loop: 1, step: 5 },
  idleMage: { t: "12_04", a: 6778, b: 6996, aim: [LH, 6126], loop: 2, step: 8 },
  idleMask: { t: "17_10", a: 1333, b: 1405, aim: [RH, 1572], loop: 1, step: 3 },
  back: { t: "17_10", a: 1816, b: 1914, aim: [RH, 1664], loop: 1, step: 3, strip: 1 },
  run: { t: "09_01", a: 7, b: 94, aim: ["path", 0], loop: 1, step: 3, strip: 1 },
  // ── movement ──
  jump: { t: "16_05", a: 96, b: 216, aim: ["path", 0], step: 3, strip: 1, air: [128, 190] },
  hopBack: { t: "135_09", a: 1223, b: 1324, aim: [RH, 762], step: 3, strip: 1 },
  guard: { t: "76_04", a: 196, b: 232, aim: [LH, 228], mirror: 1, loop: 2, step: 4 },
  crouch: { t: "76_04", a: 392, b: 417, aim: [LH, 228], mirror: 1, loop: 2, step: 4 },
  sway: { t: "13_17", a: 4201, b: 4300, aim: [RH, 4473], step: 3, hit: 4234 },
  fold: { t: "13_17", a: 1271, b: 1324, aim: [RH, 1324], step: 3, hit: 1300 },
  // ── falling and getting up ──
  fallBack: { t: "90_18", a: 66, b: 186, aim: ["face", 40], step: 3, strip: 1 },
  slip: { t: "90_17", a: 344, b: 470, aim: ["face", 100], step: 3, strip: 1 },
  flip: { t: "90_16", a: 322, b: 476, aim: ["face", 100], step: 3, strip: 1, air: [340, 446] },
  upBack: { t: "140_08", a: 300, b: 640, aim: ["face", 653], step: 5, strip: 1 },
  upFace: { t: "140_01", a: 160, b: 536, aim: ["face", 604], step: 5, strip: 1 },
  // ── punches ──
  jab: { t: "14_02", a: 693, b: 737, aim: [RH, 715], hit: 715, mirror: 1 },
  cross: { t: "144_20", a: 545, b: 607, aim: [RH, 577], hit: 577 },
  hook: { t: "14_02", a: 5146, b: 5198, aim: [RH, 5176], hit: 5174, mirror: 1 },
  body: { t: "13_17", a: 2060, b: 2130, aim: [RH, 2092], hit: 2092 },
  lunge: { t: "135_09", a: 236, b: 352, aim: [RH, 304], hit: 300 },
  upper: { t: "17_10", a: 2118, b: 2206, aim: [RH, 2161], hit: 2161 },
  upperLead: { t: "14_02", a: 1766, b: 1834, aim: [RH, 1796], hit: 1796, mirror: 1 },
  lowPunch: { t: "144_20", a: 1076, b: 1136, aim: [RH, 1105], hit: 1105 },
  // ── kicks ──
  frontKick: { t: "135_04", a: 326, b: 404, aim: [RF, 373], hit: 373 },
  roundKick: { t: "135_07", a: 72, b: 158, aim: [RF, 116], hit: 116 },
  sideKick: { t: "135_11", a: 304, b: 398, aim: [RF, 343], hit: 343 },
  flyKick: { t: "75_16", a: 214, b: 264, aim: [RF, 242], hit: 242, strip: 1, air: [216, 262] },
  snapKick: { t: "144_05", a: 96, b: 192, aim: [RF, 142], hit: 142 },
  jumpKick: { t: "90_05", a: 250, b: 316, aim: [LF, 290], hit: 290, strip: 1, air: [238, 318] },
  butterfly: { t: "88_06", a: 40, b: 126, aim: [RF, 63], hit: 63, strip: 1, air: [50, 116] },
  spinKick: { t: "87_01", a: 199, b: 306, aim: [RF, 252], hit: 250, strip: 1, air: [228, 292] },
  sweep: { t: "85_08", a: 758, b: 852, aim: [RF, 799], hit: 797, strip: 1 },
  windmill: { t: "85_08", a: 596, b: 706, aim: [LF, 651], hit: 640, strip: 1 },
  // ── grabs and charges ──
  scoop: { t: "13_17", a: 1276, b: 1352, aim: [RH, 1324], hit: 1318 },
  lift: { t: "74_07", a: 128, b: 236, aim: ["face", 200], hit: 200, step: 3, strip: 1, ground: 1 },
  shove: { t: "82_06", a: 820, b: 992, aim: ["face", 850], hit: 850, loop: 2, step: 6, strip: 1 },
  // ── weapon ──
  chop: { t: "79_01", a: 92, b: 168, aim: ["face", 120], hit: 128 },
  slash: { t: "02_08", a: 462, b: 566, aim: ["yaw", 0], hit: 522 },
  rise: { t: "02_08", a: 1090, b: 1196, aim: ["yaw", 0], hit: 1156 },
  thrust: { t: "02_09", a: 214, b: 308, aim: [RH, 262], hit: 260 },
  lowThrust: { t: "02_09", a: 724, b: 840, aim: [RH, 791], hit: 782 },
  // ── casting ──
  cast: { t: "120_03", a: 262, b: 566, aim: ["path", 420], hit: 388, step: 4 },
  toss: { t: "111_33", a: 180, b: 262, aim: [RH, 220], hit: 216 },
  palm: { t: "12_04", a: 7990, b: 8330, aim: [RH, 8300], hit: 8230, step: 6 },
  // ── entrances, wins ──
  bow: { t: "113_02", a: 40, b: 344, aim: ["face", 1], step: 6 },
  raise: { t: "74_07", a: 166, b: 311, aim: ["face", 280], step: 5, strip: 1, ground: 1 },
  flex: { t: "79_94", a: 200, b: 566, aim: ["face", 60], step: 6 },
  chicken: { t: "143_34", a: 394, b: 475, aim: ["face", 400], loop: 1, step: 3 },
  cossack: { t: "90_30", a: 767, b: 902, aim: ["face", 800], loop: 1, step: 3, strip: 1 },
  backflip: { t: "87_03", a: 112, b: 214, aim: ["face", 60], step: 3, strip: 1 },
  cartwheel: { t: "90_02", a: 330, b: 512, aim: ["face", 300], step: 3, strip: 1 },
};

const MAP = [
  ["hips", "Hips"], ["spine", "LowerBack"], ["chest", "Spine"], ["upperChest", "Spine1"], ["neck", "Neck"], ["head", "Head"],
  ["leftShoulder", "LeftShoulder"], ["leftUpperArm", "LeftArm"], ["leftLowerArm", "LeftForeArm"], ["leftHand", "LeftHand"],
  ["rightShoulder", "RightShoulder"], ["rightUpperArm", "RightArm"], ["rightLowerArm", "RightForeArm"], ["rightHand", "RightHand"],
  ["leftUpperLeg", "LeftUpLeg"], ["leftLowerLeg", "LeftLeg"], ["leftFoot", "LeftFoot"],
  ["rightUpperLeg", "RightUpLeg"], ["rightLowerLeg", "RightLeg"], ["rightFoot", "RightFoot"],
];
const BONES = MAP.map(([b]) => b);
const swap = (b) => (b.startsWith("left") ? `right${b.slice(4)}` : b.startsWith("right") ? `left${b.slice(5)}` : b);

async function bvhText(trial) {
  fs.mkdirSync(cache, { recursive: true });
  const file = path.join(cache, `${trial}.bvh`);
  if (!fs.existsSync(file)) {
    const subject = trial.split("_")[0].padStart(3, "0");
    const url = `https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/${subject}/${trial}.bvh`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    fs.writeFileSync(file, await r.text());
  }
  return fs.readFileSync(file, "utf8");
}

const takes = new Map();
/** Every frame of a take: world rotations and joint positions in leg lengths, T-pose toes at y = 0. */
async function take(trial) {
  if (takes.has(trial)) return takes.get(trial);
  const { skeleton, clip } = new BVHLoader().parse(await bvhText(trial));
  const byName = new Map(skeleton.bones.map((b) => [b.name, b]));
  const holder = new THREE.Group();
  holder.add(skeleton.bones[0]);
  const tracks = clip.tracks.map((t) => {
    const [name, prop] = t.name.split(".");
    return { bone: byName.get(name), prop, track: t };
  });
  const n = clip.tracks[0].times.length;
  const frames = [];
  for (let f = 0; f < n; f++) {
    for (const { bone, prop, track } of tracks) {
      const s = track.getValueSize();
      if (prop === "quaternion") bone.quaternion.fromArray(track.values, f * s);
      else if (prop === "position") bone.position.fromArray(track.values, f * s);
    }
    holder.updateMatrixWorld(true);
    const p = {}, q = {};
    for (const [v, c] of MAP) {
      const b = byName.get(c);
      if (!b) throw new Error(`${trial}: missing joint ${c}`);
      p[v] = b.getWorldPosition(new THREE.Vector3());
      q[v] = b.getWorldQuaternion(new THREE.Quaternion());
    }
    frames.push({ p, q });
  }
  const t0 = frames[0];
  const arm = t0.p.leftHand.clone().sub(t0.p.leftUpperArm);
  if (arm.x < 0.8 * arm.length()) throw new Error(`${trial}: frame 0 is not a +z-facing T-pose`);
  const leg = t0.p.hips.y - t0.p.leftFoot.y;
  // some takes stand on a floor that isn't the T-pose's: measure it from the ankles while standing upright
  const low = (f) => Math.min(f.p.leftFoot.y, f.p.rightFoot.y);
  const up = frames.slice(1).filter((f) => f.p.head.y - low(f) > 0.93 * (t0.p.head.y - t0.p.leftFoot.y));
  const ank = (up.length > 20 ? up : frames.slice(1)).map(low).sort((a, b) => a - b);
  const floor = ank[Math.floor(ank.length * (up.length > 20 ? 0.35 : 0.1))] - t0.p.leftFoot.y;
  for (const fr of frames) for (const k in fr.p) fr.p[k].multiplyScalar(1 / leg);
  const inv0 = Object.fromEntries(BONES.map((b) => [b, t0.q[b].clone().invert()]));
  const out = { frames, inv0, hip0: t0.p.hips.y, ank0: t0.p.leftFoot.y, floor: floor / leg };
  takes.set(trial, out);
  return out;
}

const Y = new THREE.Vector3(0, 1, 0);
const yawOf = (v) => Math.atan2(v.x, v.z);
const LIMB_TIP = new Set([RH, LH, RF, LF]);

function facing(tk, c) {
  const [what, at] = c.aim;
  if (what === "yaw") return (at * Math.PI) / 180;
  if (what === "path") {
    const a = tk.frames[c.a].p.hips, b = tk.frames[at || c.b].p.hips;
    return yawOf(b.clone().sub(a));
  }
  const p = tk.frames[at].p;
  if (what === "face") return yawOf(p.leftUpperArm.clone().sub(p.rightUpperArm).setY(0)) - Math.PI / 2;
  return yawOf(p[what].clone().sub(p.hips).setY(0));
}

const smoothPath = (vals, r) =>
  vals.map((_, i) => {
    let s = 0, w = 0;
    for (let k = -3 * r; k <= 3 * r; k++) {
      const j = Math.max(0, Math.min(vals.length - 1, i + k));
      const g = Math.exp((-k * k) / (2 * r * r));
      s += vals[j] * g;
      w += g;
    }
    return s / w;
  });

async function bake(name, c) {
  const tk = await take(c.t);
  const step = c.step ?? 2;
  const yaw = facing(tk, c);
  const R = new THREE.Quaternion().setFromAxisAngle(Y, -yaw);
  const n = Math.floor((c.b - c.a) / step) + 1;
  const rots = [], hx = [], hy = [], hz = [], ank = [], tips = [];
  const start = tk.frames[c.a].p.hips;
  for (let k = 0; k < n; k++) {
    const fr = tk.frames[Math.min(tk.frames.length - 1, c.a + k * step)];
    const row = {};
    for (const b of BONES) {
      const q = R.clone().multiply(fr.q[b]).multiply(tk.inv0[b]);
      if (c.mirror) row[swap(b)] = q.set(q.x, -q.y, -q.z, q.w);
      else row[b] = q;
    }
    rots.push(row);
    const h = fr.p.hips.clone().sub(start).applyQuaternion(R);
    hx.push(c.mirror ? -h.x : h.x);
    hz.push(h.z);
    hy.push(fr.p.hips.y - tk.hip0 - tk.floor);
    ank.push(Math.min(fr.p.leftFoot.y, fr.p.rightFoot.y) - tk.ank0 - tk.floor);
    tips.push(Object.fromEntries([...LIMB_TIP].map((b) => [c.mirror ? swap(b) : b, fr.p[b].clone().sub(fr.p.hips).applyQuaternion(R).setY(fr.p[b].y - tk.floor)])));
  }
  if (c.ground) for (let k = 0; k < n; k++) {
    hy[k] -= ank[k];
    ank[k] = 0;
  }
  const travel = hz[n - 1];
  const travelHit = c.hit ? hz[Math.round((c.hit - c.a) / step)] : 0;
  if (c.loop === 1 || c.strip) {
    // the simulation carries the body: keep only the sway around a smooth (or straight) path
    for (const v of [hx, hz]) {
      const base = c.loop === 1 ? v.map((_, i) => v[0] + ((v[n - 1] - v[0]) * i) / (n - 1)) : smoothPath(v, Math.max(2, Math.round(14 / step)));
      for (let i = 0; i < n; i++) v[i] -= base[i];
    }
  }
  if (c.air) {
    // between take-off and landing the simulation owns the height
    const [u, v] = c.air;
    for (let k = 0; k < n; k++) {
      const f = c.a + k * step;
      const w = Math.max(0, Math.min(1, (f - u + 10) / 10, (v + 10 - f) / 10));
      hy[k] = hy[k] * (1 - w) + Math.min(hy[k], 0) * 0 * w;
      ank[k] = ank[k] * (1 - w) + 9 * (w > 0.5 ? 1 : 0);
    }
  }
  if (c.loop === 1) {
    // spread the seam over the cycle and drop the duplicate last sample
    for (const b of BONES) {
      const err = rots[0][b].clone().multiply(rots[n - 1][b].clone().invert());
      if (err.w < 0) err.set(-err.x, -err.y, -err.z, -err.w);
      for (let k = 0; k < n; k++) rots[k][b].premultiply(new THREE.Quaternion().slerp(err, k / (n - 1)));
    }
    for (const v of [hx, hy, hz]) {
      const d = v[n - 1] - v[0];
      for (let k = 0; k < n; k++) v[k] -= (d * k) / (n - 1);
    }
    rots.pop();
    for (const v of [hx, hy, hz, ank]) v.pop();
  }
  // sway around the middle, not around the first frame
  if (c.loop) for (const v of [hx, hz]) {
    const m = v.reduce((a, x) => a + x, 0) / v.length;
    for (let i = 0; i < v.length; i++) v[i] -= m;
  }
  const N = rots.length;
  const q = new Int16Array(N * BONES.length * 3);
  let o = 0;
  for (const row of rots)
    for (const b of BONES) {
      const r = row[b].normalize();
      const s = r.w < 0 ? -32767 : 32767;
      q[o++] = Math.round(r.x * s);
      q[o++] = Math.round(r.y * s);
      q[o++] = Math.round(r.z * s);
    }
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const h = [];
  for (let k = 0; k < N; k++) h.push(r3(hx[k]), r3(hy[k]), r3(hz[k]), ank[k] > 5 ? 9 : r3(Math.max(0, ank[k])));
  const hit = c.hit ? Math.round((c.hit - c.a) / step) : 0;
  if (process.env.REPORT) {
    const tip = tips[Math.min(hit, tips.length - 1)];
    const far = c.hit ? Object.entries(tip).sort((x, y) => y[1].z - x[1].z)[0] : null;
    console.log(
      `${name.padEnd(10)} ${c.t.padEnd(7)} n${String(N).padStart(3)} hit ${String(hit).padStart(3)} yaw ${((yaw * 180) / Math.PI).toFixed(0).padStart(5)}  travel ${travel.toFixed(2)} (hit ${travelHit.toFixed(2)})` +
        (far ? `  ${far[0]} reach ${far[1].z.toFixed(2)} h ${far[1].y.toFixed(2)} side ${far[1].x.toFixed(2)}` : "") +
        `  hipsY ${Math.min(...hy).toFixed(2)}..${Math.max(...hy).toFixed(2)} floor ${tk.floor.toFixed(2)}`,
    );
  }
  return { from: c.t, n: N, step, hit, loop: c.loop ?? 0, q: Buffer.from(q.buffer).toString("base64"), h };
}

const out = { source: "CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), cgspeed BVH release", bones: BONES, clips: {} };
for (const [name, c] of Object.entries(CLIPS)) out.clips[name] = await bake(name, c);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`wrote ${path.relative(root, OUT)}: ${Object.keys(CLIPS).length} clips, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
