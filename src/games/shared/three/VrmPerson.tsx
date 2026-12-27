"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTrackLoad } from "./loadProgress";
import { createPortal, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { DYED_BY_DEFAULT, REALISTIC_MODELS, VRM_WARDROBE, type VrmModel, type WardrobeSlot } from "@/lib/character/avatar";
import { FACES, Hat, holdPose, holdsInMood, STRONG_MOODS, TABLE_POSES, type PersonLook, type PersonMood, type SeatedPersonProps } from "./SeatedPerson";
import { createMotion, HANDS, stepMotion, type MotionState } from "./motion";
import { PERSONA_STYLE, personaGaze } from "./persona";
import { mergeHair } from "./vrmMerge";
import { prewarm } from "./sceneFx";
import { armJointQuat, toVrm0, upperArmQuat } from "./vrmPose";
import { fingerAngles, GRIP_CURL, handRigs, reach, thumbAngles, type Grip } from "./vrmHands";
import { blinkAmount, breath, GazeSpring, mouthShape, saccade } from "./vrmLife";
import { acquirePaintedFace, acquireSeedEyes, faceMorphs, greyIris, holdMorphs, isBrow, isFaceSkin, isIris, liftMorphs, PAINTABLE, releasePaintedFace, shapeFace, type FaceMorph } from "./vrmMakeup";

/**
 * A seated VRM avatar (VRoid style) behind the same props as `SeatedPerson`,
 * so TableScene and the tables that place people themselves can swap rigs
 * without touching any game. Body language comes from the same motion.ts
 * springs (mapped onto the humanoid bones in vrmPose.ts), faces from the same
 * FACES table (mapped onto VRM preset expressions).
 *
 * - While the model downloads (or if it fails) the seat shows an empty chair, cards and name tag only.
 * - Every seat parses its own copy (bones/expressions are per instance), but
 *   textures are shared per model so a full table uploads each image once.
 * - Look → model: the profile's `model`, else a per-gender default cast (DEFAULT_CAST);
 *   classic VRoid models can borrow each other's hair / outfit / shoes (`graft`), and
 *   hair / outfit / skin colours are tinted from the PersonLook.
 * - Make-up (vrmMakeup.ts): painted face, lenses, resting 눈매 morphs, eye size, head width.
 *
 * Models live in public/models/vrm (licences in CREDITS.md).
 * Local frame: +z faces the table, origin = the chair's floor point.
 */

type ModelKey = VrmModel;

/** Per model: meshes to hide (props that don't belong at a card table) and which materials are skin / top. */
type ModelSpec = { hide: string[]; skin: string[]; tops: string[] };
/** The classic VRoid exports name materials like "F00_001_01_Tops_01_CLOTH" / "…_Body_00_SKIN". */
const CLASSIC: ModelSpec = { hide: [], skin: ["_skin"], tops: ["tops", "onepice"] };
/** Photo-real models carry their colours in the textures: no skin / top tint. */
const PHOTOREAL: ModelSpec = { hide: [], skin: [], tops: [] };
const MODELS: Record<ModelKey, ModelSpec> = {
  "pixiv-sample": { hide: [], skin: ["skin"], tops: ["tops"] },
  "three-vrm-girl": { hide: [], skin: ["body", "face"], tops: ["tops"] },
  "seed-san": { hide: ["robo_arm"], skin: ["body_bake"], tops: ["huku_bake"] },
  "vroid-d": CLASSIC,
  "vroid-d-darkness": CLASSIC,
  "vroid-e": CLASSIC,
  "vroid-f": CLASSIC,
  "vroid-g": CLASSIC,
  "vroid-hair-f": CLASSIC,
  "vroid-shino": CLASSIC,
  "vroid-hair-m": CLASSIC,
  "vroid-fumiriya": CLASSIC,
  // VRoid 1.x exports keep the classic material naming ("N00_000_00_Body_00_SKIN", "…_Tops_01_CLOTH")
  "ps-female": CLASSIC,
  "ps-male": CLASSIC,
  "tanis-male": CLASSIC,
  "rb-track": PHOTOREAL,
  "rb-stripe": PHOTOREAL,
  "rb-suit-m": PHOTOREAL,
  "rb-denim": PHOTOREAL,
  "rb-suit-f": PHOTOREAL,
  "rb-leather": PHOTOREAL,
};

/** Seats nobody styled: a varied cast per gender, stable per seat. */
const DEFAULT_CAST: Record<"f" | "m", ModelKey[]> = {
  f: ["pixiv-sample", "vroid-d", "three-vrm-girl", "vroid-g", "vroid-shino", "vroid-hair-f", "vroid-e", "vroid-f", "ps-female"],
  m: ["seed-san", "vroid-hair-m", "vroid-fumiriya", "ps-male", "tanis-male"],
};

export function modelFor(look: PersonLook, seed: number): ModelKey {
  if (look.model) return look.model;
  const cast = DEFAULT_CAST[look.gender];
  // A watcher's seat is -1, so the seed can be negative: JS `%` keeps the sign and
  // cast[-2] is undefined (strange-corridor crashed on "reading 'skin'"). Wrap it.
  const n = cast.length;
  return cast[((Math.floor(seed / 2) % n) + n) % n] ?? cast[0];
}

/** Which wardrobe slot a material belongs to (the classic VRoid naming; three-vrm-girl's plain names match too). */
function slotOf(materialName: string): WardrobeSlot | null {
  const n = materialName.toLowerCase();
  if (n.includes("hair")) return "hair";
  if (n.includes("shoes")) return "shoes";
  if (/tops|bottoms|onepice|accessory/.test(n)) return "outfit";
  return null;
}

/** Seated head height of the cartoon rig — TableScene's gaze and label maths assume about this. */
const HEAD_Y = 1.42;
/** Where name tags sit above a VRM seat (lower than the big-headed cartoon's 2.18). */
export const VRM_NAME_Y = 1.95;

const files: Partial<Record<ModelKey, Promise<ArrayBuffer>>> = {};
const TEXTURE_KEYS = ["map", "normalMap", "emissiveMap", "shadeMultiplyTexture", "shadingShiftTexture", "matcapTexture", "rimMultiplyTexture", "outlineWidthMultiplyTexture", "uvAnimationMaskTexture", "roughnessMap", "metalnessMap", "aoMap"] as const;
/** The first parsed copy's textures per model, in material traversal order. */
const shared: Partial<Record<ModelKey, Record<string, THREE.Texture>[]>> = {};

function materialsOf(root: THREE.Object3D): THREE.Material[] {
  const out: THREE.Material[] = [];
  root.traverse((o) => {
    const mm = (o as THREE.Mesh).material;
    for (const m of Array.isArray(mm) ? mm : mm ? [mm] : []) if (!out.includes(m)) out.push(m);
  });
  return out;
}

/**
 * A hair texture as bright grey with its strand detail kept (luminance rescaled to a
 * fixed mean), so the hair colour tinted on top reads the same on every model —
 * multiplying a colour over the near-black hair of two of the models stays black.
 */
const liftedCache = new WeakMap<THREE.Texture, THREE.Texture>();
function lifted(tex: THREE.Texture): THREE.Texture {
  let t = liftedCache.get(tex);
  if (!t) liftedCache.set(tex, (t = liftToGrey(tex)));
  return t;
}

function liftToGrey(tex: THREE.Texture): THREE.Texture {
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  if (!img?.width) return tex;
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return tex;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 16) continue;
    sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    n++;
  }
  const mean = n ? sum / n : 128;
  // compress the range a little so near-black strands don't vanish, then centre it bright
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = Math.max(0, Math.min(255, 205 + (l - mean) * 0.9));
  }
  ctx.putImageData(data, 0, 0);
  const out = new THREE.CanvasTexture(canvas);
  out.flipY = tex.flipY;
  out.colorSpace = tex.colorSpace;
  out.wrapS = tex.wrapS;
  out.wrapT = tex.wrapT;
  out.magFilter = tex.magFilter;
  out.minFilter = tex.minFilter;
  out.anisotropy = tex.anisotropy;
  out.channel = tex.channel;
  out.offset.copy(tex.offset);
  out.repeat.copy(tex.repeat);
  out.rotation = tex.rotation;
  out.center.copy(tex.center);
  return out;
}

/**
 * Anisotropic filtering for every model texture. The table camera looks down at the seats,
 * so faces, eyes and outfit prints are sampled at a slant — plain trilinear mips smear them
 * into a soft blur there. three clamps this to the GPU's limit at upload.
 */
export const VRM_ANISOTROPY = 8;

function shareTextures(key: ModelKey, vrm: VRM) {
  const mats = materialsOf(vrm.scene) as unknown as Record<string, THREE.Texture | undefined>[];
  const base = shared[key];
  if (!base) {
    for (const m of mats) for (const k of TEXTURE_KEYS) if (m[k]?.isTexture) m[k]!.anisotropy = VRM_ANISOTROPY;
    shared[key] = mats.map((m) => Object.fromEntries(TEXTURE_KEYS.filter((k) => m[k]?.isTexture).map((k) => [k, m[k]!])));
    return;
  }
  mats.forEach((m, i) => {
    for (const k of TEXTURE_KEYS) {
      const mine = m[k];
      const theirs = base[i]?.[k];
      if (!mine?.isTexture || !theirs || mine === theirs) continue;
      m[k] = theirs;
      (mine.image as ImageBitmap | undefined)?.close?.();
      mine.dispose();
    }
  });
}

/**
 * Parsing a VRM blocks the main thread for a while; a full table mounting at once
 * would stack those into one long freeze, so seats parse one at a time with a
 * frame in between.
 */
let parseQueue: Promise<unknown> = Promise.resolve();
function loadVrm(key: ModelKey): Promise<VRM> {
  const job = parseQueue.then(() => parseVrm(key));
  parseQueue = job.catch(() => undefined).then(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));
  return job;
}

/** The model file, downloaded once. A failed download isn't kept, so the next seat tries again. */
function modelFile(key: ModelKey): Promise<ArrayBuffer> {
  return (files[key] ??= fetch(`/models/vrm/${key}.vrm`)
    .then((r) => {
      if (!r.ok) throw new Error(`${key}.vrm: ${r.status}`);
      return r.arrayBuffer();
    })
    .catch((err) => {
      delete files[key];
      throw err;
    }));
}

/** Start downloading a look's files (body + borrowed wardrobe) before any seat needs them, e.g. on a character select screen. Parsing still waits for the scene. */
export function prefetchVrm(look: PersonLook, seed = 0) {
  for (const key of [modelFor(look, seed), look.hairFrom, look.outfitFrom, look.shoesFrom]) if (key) modelFile(key).catch(() => undefined);
}

async function parseVrm(key: ModelKey): Promise<VRM> {
  const buf = await modelFile(key);
  const loader = new GLTFLoader();
  loader.register((p) => new VRMLoaderPlugin(p));
  const gltf = await loader.parseAsync(buf.slice(0), "");
  const vrm = gltf.userData.vrm as VRM;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.traverse((o) => {
    // skinned bounds don't follow the seated pose; no shadow-map pass either (a second
    // skinned render per seat) — TableScene's blob shadow grounds the seat instead
    o.frustumCulled = false;
    if (MODELS[key].hide.includes(o.name)) o.visible = false;
  });
  mergeHair(vrm.scene);
  shareTextures(key, vrm);
  for (const m of materialsOf(vrm.scene)) memoProgramKey(m);
  return vrm;
}

/**
 * Wardrobe donors: a model parsed once (never shown) whose hair / outfit / shoes
 * meshes other seats borrow. Their geometry is shared by every seat wearing them.
 */
const donors = new Map<ModelKey, Promise<VRM>>();
function loadDonor(key: ModelKey): Promise<VRM> {
  let d = donors.get(key);
  if (!d) donors.set(key, (d = loadVrm(key)));
  return d;
}

function firstMaterial(mesh: THREE.Mesh): THREE.Material {
  return Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
}

/**
 * Dress `vrm` in the donor's meshes for `slot`: hide its own, and re-skin the donor's
 * onto this skeleton by bone name (the classic VRoid family shares `J_Bip_*`). Bones
 * only the donor has (its hair joints) are copied in at their rest pose, so borrowed
 * hair doesn't sway.
 */
function graft(vrm: VRM, donor: VRM, slot: WardrobeSlot) {
  const own = new Map<string, THREE.Object3D>();
  vrm.scene.traverse((o) => {
    if ((o as THREE.Bone).isBone && !own.has(o.name)) own.set(o.name, o);
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !mesh.userData.grafted && slotOf(firstMaterial(mesh).name) === slot) mesh.visible = false;
  });
  const mapBone = (b: THREE.Object3D): THREE.Object3D => {
    const hit = own.get(b.name);
    if (hit) return hit;
    const copy = new THREE.Bone();
    copy.name = b.name;
    copy.position.copy(b.position);
    copy.quaternion.copy(b.quaternion);
    copy.scale.copy(b.scale);
    const parent = b.parent && b.parent !== donor.scene ? mapBone(b.parent) : vrm.scene;
    parent.add(copy);
    own.set(b.name, copy);
    return copy;
  };
  const meshes: THREE.SkinnedMesh[] = [];
  donor.scene.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && slotOf(firstMaterial(mesh).name) === slot) meshes.push(mesh);
  });
  for (const src of meshes) {
    const material = Array.isArray(src.material) ? src.material.map((m) => m.clone()) : src.material.clone();
    for (const m of Array.isArray(material) ? material : [material]) memoProgramKey(m);
    const mesh = new THREE.SkinnedMesh(src.geometry, material);
    mesh.name = src.name;
    mesh.userData.grafted = true;
    mesh.frustumCulled = false;
    vrm.scene.add(mesh);
    mesh.bind(new THREE.Skeleton(src.skeleton.bones.map(mapBone) as THREE.Bone[], src.skeleton.boneInverses), src.bindMatrix);
  }
}

/**
 * three.js re-derives every material's program key whenever the light state differs
 * between render passes — each frame here. MToon's key is a serialised define list,
 * so cache it until the material itself changes (`needsUpdate` bumps `version`).
 */
function memoProgramKey(m: THREE.Material) {
  const own = m.customProgramCacheKey;
  if (own === THREE.Material.prototype.customProgramCacheKey) return;
  let version = -1;
  let key = "";
  m.customProgramCacheKey = () => {
    if (m.version !== version) {
      version = m.version;
      key = own.call(m);
    }
    return key;
  };
}

/** Geometry and materials are per seat; textures are shared, so they stay (and borrowed geometry belongs to its donor). */
function release(vrm: VRM) {
  vrm.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.userData.grafted) mesh.geometry.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      releasePaintedFace((m.userData as { paintId?: string }).paintId);
      m.dispose();
    }
  });
}

type Tintable = THREE.Material & { color?: THREE.Color; shadeColorFactor?: THREE.Color };
const GREY = new THREE.Color("#57534e");
const WHITE = new THREE.Color("#ffffff");

/**
 * Hair / top / skin colours from the look (multiplied over the textures); greyed out when
 * eliminated. Dyed hair swaps in a grey-lifted texture so any colour reads (two models'
 * hair is painted near-black); undyed hair and tops keep their painted colours. Brows
 * follow dyed hair, lenses tint a grey copy of the iris, and the face skin gets its make-up.
 */
function tint(vrm: VRM, key: ModelKey, look: PersonLook, out: boolean) {
  const M = MODELS[key];
  const dyeHair = look.hairDye ?? DYED_BY_DEFAULT.has(key);
  const dyeTop = look.outfitDye ?? DYED_BY_DEFAULT.has(key);
  for (const m of materialsOf(vrm.scene) as (Tintable & { map?: THREE.Texture | null; shadeMultiplyTexture?: THREE.Texture | null })[]) {
    if (!m.color) continue;
    const n = m.name.toLowerCase();
    const ud = m.userData as { base?: THREE.Color; shade?: THREE.Color; map?: THREE.Texture | null; shadeTex?: THREE.Texture | null; paintId?: string };
    ud.base ??= m.color.clone();
    if (m.shadeColorFactor) ud.shade ??= m.shadeColorFactor.clone();
    const hair = n.includes("hair");
    const iris = isIris(m.name);
    const seedEyes = key === "seed-san" && n === "eye";
    const face = PAINTABLE(key) && isFaceSkin(m.name);
    // borrowed parts keep their donor's material names, so match both spellings
    const top = M.tops.some((k) => n.includes(k)) || CLASSIC.tops.some((k) => n.includes(k));
    const kit = look.kit;
    const bottoms = !top && n.includes("bottoms");
    const shoes = n.includes("shoes");
    const clothes = top || bottoms || shoes;
    if ((hair || iris || face || seedEyes || (clothes && kit)) && !("map" in ud)) {
      ud.map = m.map ?? null;
      ud.shadeTex = m.shadeMultiplyTexture ?? null;
    }
    const swap = (to: (t: THREE.Texture) => THREE.Texture, on: boolean) => {
      m.map = on && ud.map ? to(ud.map) : (ud.map ?? null);
      // MToon's shade texture is usually the same image as the base map
      if ("shadeMultiplyTexture" in m) m.shadeMultiplyTexture = on && ud.shadeTex ? (ud.shadeTex === ud.map ? m.map : to(ud.shadeTex)) : (ud.shadeTex ?? null);
    };
    if (hair) swap(lifted, dyeHair);
    if (clothes && "map" in ud) swap(lifted, !!kit); // a kit dyes the clothes like hair: over a grey-lifted texture
    if (iris) swap(greyIris, !!look.iris);
    if ((face || seedEyes) && ud.map) {
      const prev = ud.paintId;
      const got = face ? acquirePaintedFace(ud.map, look) : look.iris ? acquireSeedEyes(ud.map, look.iris) : null;
      ud.paintId = got?.id;
      swap(() => got?.tex ?? ud.map!, !!got);
      releasePaintedFace(prev);
    }
    const skin = M.skin.some((k) => (k.length > 4 ? n.includes(k) : n === k)) || CLASSIC.skin.some((k) => n.includes(k));
    const hex =
      hair || isBrow(m.name)
        ? dyeHair
          ? look.hair
          : null
        : iris
          ? (look.iris ?? null)
          : top
            ? dyeTop || kit
              ? look.coat
              : null
            : bottoms && kit
              ? kit.pants
              : shoes && kit
                ? kit.shoes
                : skin
                  ? look.skin
                  : null;
    const c = hex ? new THREE.Color(hex) : ud.base.clone();
    if (skin) c.lerp(WHITE, 0.55);
    if (out) c.lerp(GREY, 0.55);
    m.color.copy(c);
    if (m.shadeColorFactor) m.shadeColorFactor.copy(hex ? new THREE.Color(hex).multiplyScalar(0.7) : ud.shade!).lerp(GREY, out ? 0.55 : 0);
  }
}

const VISEMES = ["aa", "ih", "ou", "ee", "oh"] as const;

/** Per-frame scratch (useFrame runs for every seat, every frame — allocating here means GC hitches). */
const fQ = new THREE.Quaternion();
const fE = new THREE.Euler();
/** Bone names per side, built once (template strings in the frame loop are garbage too). */
const SIDE = {
  l: { upper: "leftUpperArm", lower: "leftLowerArm", hand: "leftHand" },
  r: { upper: "rightUpperArm", lower: "rightLowerArm", hand: "rightHand" },
} as const;
/** Finger/thumb angles per side for a curl, quantised to 1/50 so the frame loop reuses them. */
const handCache = new Map<string, readonly (readonly [VRMHumanBoneName, number, number])[]>();
function handShape(side: "l" | "r", curl: number) {
  const k = Math.round(Math.max(0, Math.min(1, curl)) * 50);
  const id = side + k;
  let v = handCache.get(id);
  if (!v) handCache.set(id, (v = [...fingerAngles(side, k / 50), ...thumbAngles(side, k / 50)]));
  return v;
}
/** Where a held hand of cards sits in the seat frame — close enough to the chest for adult arms to grip. */
const HOLD_AT = [0, 1.0, 0.3] as const;
/** Calm moods whose empty hands rest on the lap (the rest keep their gesture poses). */
const LAP_MOODS = new Set<PersonMood>(["rest", "sad", "slump", "nervous", "smug"]);
const LEGS = [
  ["leftUpperLeg", "leftLowerLeg", -0.06],
  ["rightUpperLeg", "rightLowerLeg", 0.06],
] as const;
const tmpGaze = new THREE.Vector3();
const hash = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/**
 * The cartoon's table-rest pose leans the long VRM arms halfway across the felt;
 * resting shoulders swing in a little less and the elbows bend a little more.
 */
const TUCK = { shoulder: 0.32, elbow: -0.45 };
/**
 * Raised-arm moods splay the cartoon's short arms inward above its big head; on adult
 * proportions they'd cross over the scalp, so those shoulders open outward instead
 * (pose channels 8 = left shoulder z, 12 = right shoulder z).
 */
const VRM_POSES: Record<PersonMood, number[]> = (() => {
  const out = Object.fromEntries(Object.entries(TABLE_POSES).map(([k, v]) => [k, [...v]])) as Record<PersonMood, number[]>;
  out.cheer[8] = 0.3;
  out.cheer[12] = -0.3;
  out.raise[12] = -0.18;
  // hands-to-cheeks: keep the gesture but frame the face instead of covering it
  out.shock[8] = 0.5;
  out.shock[12] = -0.5;
  return out;
})();

/**
 * Self-collision in the model's own (unscaled) units: a head sphere and a torso capsule.
 * Hands and forearms that end up inside them — any mood, gesture or idle drift — are
 * pushed out by turning the upper arm, the way a person moves the whole arm.
 */
const BODY_COLLIDERS = { headR: 0.13, headUp: 0.08, torsoR: 0.125, handR: 0.035 };
const tA = new THREE.Vector3();
const tB = new THREE.Vector3();
const tC = new THREE.Vector3();
const tN = new THREE.Vector3();
const tAxis = new THREE.Vector3();
const tQ = new THREE.Quaternion();
const tParent = new THREE.Quaternion();
const tParentInv = new THREE.Quaternion();
const cHead = new THREE.Vector3();
const cT0 = new THREE.Vector3();
const cT1 = new THREE.Vector3();
const cHand = new THREE.Vector3();
const cFore = new THREE.Vector3();
const cTip = new THREE.Vector3();
const cNormal = new THREE.Vector3();
const cPoints = [cHand, cTip, cFore];

/** Deepest penetration of point `p` (radius `pr`) into the head sphere / torso capsule; writes the outward normal to `n`. */
function penetration(p: THREE.Vector3, pr: number, head: THREE.Vector3, headR: number, t0: THREE.Vector3, t1: THREE.Vector3, torsoR: number, n: THREE.Vector3): number {
  let best = 0;
  const dHead = p.distanceTo(head);
  if (headR + pr - dHead > best) {
    best = headR + pr - dHead;
    n.subVectors(p, head).normalize();
  }
  // closest point on the spine segment
  tC.subVectors(t1, t0);
  const k = Math.max(0, Math.min(1, tC.dot(tB.subVectors(p, t0)) / tC.lengthSq()));
  tC.multiplyScalar(k).add(t0);
  const dTorso = p.distanceTo(tC);
  if (torsoR + pr - dTorso > best) {
    best = torsoR + pr - dTorso;
    n.subVectors(p, tC).normalize();
  }
  return best;
}

type Chains = { torso: THREE.Object3D[]; head: THREE.Object3D; hips: THREE.Object3D; top: THREE.Object3D; arms: { upper: THREE.Object3D; lower: THREE.Object3D; hand: THREE.Object3D; chain: THREE.Object3D[]; tip: number }[] };
const chainCache = new WeakMap<VRM, Chains | null>();

/** The normalized bones the collision pass reads, root-first so a parent is always refreshed before its child. */
function chainsOf(vrm: VRM): Chains | null {
  if (chainCache.has(vrm)) return chainCache.get(vrm)!;
  const node = (b: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(b);
  const torso = (["hips", "spine", "chest", "upperChest", "neck", "head"] as const).map(node).filter((n): n is THREE.Object3D => !!n);
  const head = node("head"), hips = node("hips"), top = node("upperChest") ?? node("chest");
  const flip = vrm.meta.metaVersion === "0" ? -1 : 1;
  const arms = (["left", "right"] as const).flatMap((side) => {
    const upper = node(`${side}UpperArm`), lower = node(`${side}LowerArm`), hand = node(`${side}Hand`);
    if (!upper || !lower || !hand) return [];
    const chain = [node(`${side}Shoulder`), upper, lower, hand].filter((n): n is THREE.Object3D => !!n);
    return [{ upper, lower, hand, chain, tip: (side === "left" ? 1 : -1) * 0.07 * flip }];
  });
  const out = head && hips && top ? { torso, head, hips, top, arms } : null;
  chainCache.set(vrm, out);
  return out;
}

/**
 * Recompute world matrices down a parent→child chain only. (getWorldPosition & co. walk
 * every ancestor up to the scene root on each call — far too slow per seat per frame.)
 * The VRM's own ancestors keep last frame's matrices, which is fine: the seat doesn't move.
 */
function refresh(chain: THREE.Object3D[]) {
  for (const n of chain) {
    n.updateMatrix();
    n.matrixWorld.multiplyMatrices(n.parent!.matrixWorld, n.matrix);
  }
}

const tScale = new THREE.Vector3();

function resolveArmCollisions(vrm: VRM, scale: number) {
  const c = chainsOf(vrm);
  if (!c) return;
  refresh(c.torso);
  const head = cHead.set(0, BODY_COLLIDERS.headUp, 0).applyMatrix4(c.head.matrixWorld);
  const t0 = cT0.setFromMatrixPosition(c.hips.matrixWorld);
  const t1 = cT1.setFromMatrixPosition(c.top.matrixWorld);
  const headR = BODY_COLLIDERS.headR * scale, torsoR = BODY_COLLIDERS.torsoR * scale, pr = BODY_COLLIDERS.handR * scale;
  for (const arm of c.arms) {
    refresh(arm.chain);
    for (let it = 0; it < 4; it++) {
      const shoulder = tA.setFromMatrixPosition(arm.upper.matrixWorld);
      const pHand = cHand.setFromMatrixPosition(arm.hand.matrixWorld);
      cFore.setFromMatrixPosition(arm.lower.matrixWorld).lerp(pHand, 0.5);
      cTip.set(arm.tip, 0, 0).applyMatrix4(arm.hand.matrixWorld);
      let worst = 0;
      let at: THREE.Vector3 | null = null;
      const n = cNormal;
      for (const p of cPoints) {
        const d = penetration(p, pr, head, headR, t0, t1, torsoR, tN);
        if (d > worst) {
          worst = d;
          at = p;
          n.copy(tN);
        }
      }
      if (!at) break;
      const lever = tB.subVectors(at, shoulder);
      const len = lever.length();
      tAxis.crossVectors(lever, n);
      if (tAxis.lengthSq() < 1e-8) tAxis.set(0, 1, 0);
      tAxis.normalize();
      // rotate the upper arm in world space by just enough to clear, then back into its parent's frame
      tQ.setFromAxisAngle(tAxis, (worst + 0.004 * scale) / len);
      arm.upper.parent!.matrixWorld.decompose(tC, tParent, tScale);
      arm.upper.quaternion.premultiply(tParentInv.copy(tParent).invert().multiply(tQ).multiply(tParent));
      refresh(arm.chain);
    }
  }
}

export interface VrmPersonProps extends SeatedPersonProps {
  /** Called once the VRM has replaced the cartoon stand-in (e.g. to take a portrait). */
  onReady?: () => void;
  /**
   * This is me, seen from inside my own head (FirstPersonCamera `fpv`): the head is moved to
   * {@link THIRD_PERSON_LAYER} so only my arms, body and held cards show, and the idle
   * fidgets are off (they'd put my cards down).
   */
  firstPerson?: boolean;
}

/** Layers VRMFirstPerson.setup uses: the head-less copy of my body / the full one (overview shots). */
export const FIRST_PERSON_LAYER = 9;
export const THIRD_PERSON_LAYER = 10;
const HEAD_PART = /face|hair|eye|brow|mouth|teeth|tooth|lash|^head/i;

/** Hide my own head from my eyes: the model's first-person annotations, plus grafted hair / un-annotated head parts. */
function setupFirstPerson(vrm: VRM) {
  // mergeHair() detaches the hair locks it folded into one mesh, but the VRM's first-person
  // annotations still list them; setup() would call `mesh.parent.add` on a detached lock and
  // throw, taking the whole page down the moment first-person view turns on.
  for (const a of vrm.firstPerson?.meshAnnotations ?? []) a.meshes = a.meshes.filter((m) => m.parent);
  vrm.firstPerson?.setup({ firstPersonOnlyLayer: FIRST_PERSON_LAYER, thirdPersonOnlyLayer: THIRD_PERSON_LAYER });
  vrm.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.layers.mask !== 1) return;
    if (HEAD_PART.test(`${mesh.name} ${firstMaterial(mesh)?.name ?? ""}`)) mesh.layers.set(THIRD_PERSON_LAYER);
  });
}

/**
 * Loads the VRM for a look and keeps it dressed: borrowed hair / outfit / shoes, colour
 * tint (greyed when `out`), make-up morphs and the low-spec outline switch. Shared by
 * the seated rig below and standing rigs (play-dead's fighters) so a player's character
 * looks the same everywhere. `morphs` feeds {@link tickVrm}.
 */
export function useVrmAvatar(look: PersonLook, seed: number, opts: { out?: boolean; lowDetail?: boolean } = {}) {
  const key = modelFor(look, seed);
  const [vrm, setVrm] = useState<VRM | null>(null);
  const [failedKey, setFailedKey] = useState<ModelKey | null>(null);
  // counts toward the table's opening steps ("플레이어 입장 3/4") until it's in, or failed
  useTrackLoad(!vrm && failedKey !== key);
  const getThree = useThree((s) => s.get);
  // the load below dresses the model before revealing it (so its dyed / painted textures are
  // compiled and uploaded up front too) with whatever look is current by then
  const latest = useRef({ look, out: !!opts.out });
  useEffect(() => {
    latest.current = { look, out: !!opts.out };
  });
  const { hairFrom, outfitFrom, shoesFrom } = look;
  useEffect(() => {
    let alive = true;
    let got: VRM | null = null;
    const borrow = (
      [
        ["hair", hairFrom],
        ["outfit", outfitFrom],
        ["shoes", shoesFrom],
      ] as const
    ).filter((e): e is readonly [WardrobeSlot, ModelKey] => !!e[1] && e[1] !== key && !!VRM_WARDROBE[key] && !!VRM_WARDROBE[e[1]]);
    loadVrm(key)
      .then(async (v) => {
        for (const [slot, from] of borrow) graft(v, await loadDonor(from), slot);
        if (alive) {
          tint(v, key, latest.current.look, latest.current.out);
          // compiled and uploaded before it joins the scene — left to its first draw, each
          // model's ~10 MToon programs (+ outlines) and textures froze the page 1–3 s per seat
          await prewarm(v.scene, getThree());
        }
        return v;
      })
      .then(
      (v) => {
        got = v;
        if (alive) setVrm(v);
        else release(v);
      },
      (err) => {
        console.warn("VRM load failed — leaving the seat empty", err);
        if (alive) setFailedKey(key);
      },
    );
    return () => {
      alive = false;
      setVrm(null);
      if (got) release(got);
    };
  }, [key, hairFrom, outfitFrom, shoesFrom, getThree]);
  const out = !!opts.out;
  useEffect(() => {
    if (vrm) tint(vrm, key, look, out);
  }, [vrm, key, look, out]);
  const morphs = useRef<FaceMorph[]>([]);
  const { eyes, face } = look;
  useEffect(() => {
    if (!vrm || REALISTIC_MODELS.has(key)) return;
    liftMorphs(morphs.current);
    morphs.current = faceMorphs(vrm, key, { eyes });
    shapeFace(vrm, { eyes, face });
  }, [vrm, key, eyes, face]);
  // low-spec devices skip MToon's outline pass (it draws every mesh a second time)
  const lowDetail = !!opts.lowDetail;
  useEffect(() => {
    if (!vrm) return;
    for (const m of materialsOf(vrm.scene)) if ((m as { isOutline?: boolean }).isOutline) m.visible = !lowDetail;
  }, [vrm, lowDetail]);
  return { vrm, key, morphs };
}

/**
 * VRM.update, unrolled so the hair/cloth springs can run at 30 Hz (off on low-spec
 * devices) — they cost more than the rest of the rig, and the eye can't tell. Call
 * after posing the normalized bones and setting expressions.
 */
export function tickVrm(vrm: VRM, dt: number, morphs: FaceMorph[], springAcc: { current: number }, lowDetail: boolean, life?: VrmLife) {
  if (life) lifeEyes(vrm, life);
  vrm.humanoid.update();
  vrm.lookAt?.update(dt);
  liftMorphs(morphs);
  vrm.expressionManager?.update();
  const em = vrm.expressionManager;
  if (em) holdMorphs(morphs, Math.max(em.getValue("blink") ?? 0, em.getValue("happy") ?? 0, em.getValue("surprised") ?? 0, em.getValue("sad") ?? 0, em.getValue("angry") ?? 0));
  vrm.nodeConstraintManager?.update();
  if (!lowDetail) {
    springAcc.current += dt;
    if (springAcc.current >= 1 / 30) {
      vrm.springBoneManager?.update(springAcc.current);
      springAcc.current = 0;
    }
  }
  vrm.materials?.forEach((m) => (m as { update?: (d: number) => void }).update?.(dt));
}

/**
 * The eyes' share of looking somewhere: they jump ahead of the head (`lead`, radians the
 * head hasn't turned yet) and hop between nearby fixation points ({@link saccade}).
 * Standing rigs pass `{ t, seed }` to {@link tickVrm} for the fixation hops alone.
 */
export type VrmLife = { t: number; seed: number; lead?: [number, number]; spread?: number };
function lifeEyes(vrm: VRM, life: VrmLife) {
  const la = vrm.lookAt;
  if (!la) return;
  const [sy, sp] = saccade(life.t, life.seed, life.spread ?? 1);
  const lead = life.lead ?? [0, 0];
  const deg = 180 / Math.PI;
  // VRM look-at maps: about ±25° of yaw, a little less of pitch, before the eyes run out of white
  la.yaw = Math.max(-24, Math.min(24, lead[0] * deg + sy));
  la.pitch = Math.max(-14, Math.min(14, -lead[1] * deg + sp));
}

export default function VrmPerson(props: VrmPersonProps) {
  const { look, position, facing, seed } = props;
  const { vrm, morphs } = useVrmAvatar(look, seed, { out: props.out, lowDetail: props.lowDetail });
  const firstPerson = !!props.firstPerson;
  useEffect(() => {
    if (vrm && firstPerson) setupFirstPerson(vrm);
  }, [vrm, firstPerson]);
  const { onReady } = props;
  useEffect(() => {
    if (vrm) onReady?.();
  }, [vrm, onReady]);

  // fit: thighs level on the seat, head at the cartoon rig's height
  const fit = useMemo(() => {
    if (!vrm) return null;
    const y = (b: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(b)!.getWorldPosition(new THREE.Vector3()).y;
    const hips = y("hips"), knee = y("leftLowerLeg"), head = y("head");
    const scale = HEAD_Y / (knee + head - hips);
    return { scale, lift: (knee - hips) * scale, seatY: knee * scale };
  }, [vrm]);

  const heldRef = useRef<THREE.Group>(null);
  const seatRef = useRef<THREE.Group>(null);
  /** IK blend per arm (0 = gesture channels, 1 = grip). */
  const ikW = useRef<[number, number]>([0, 0]);
  const springDt = useRef(0);
  const cur = useRef<{ m: MotionState; gaze: GazeSpring; target: [number, number]; blinkAt: number } | null>(null);
  useFrame(({ clock }, dt) => {
    if (!vrm || !fit) return;
    const now = clock.elapsedTime;
    cur.current ??= { m: createMotion(TABLE_POSES.rest, HANDS.rest), gaze: new GazeSpring(), target: [0, 0], blinkAt: -9 };
    const c = cur.current;
    const ps = PERSONA_STYLE[props.persona ?? "focused"];
    let mood: PersonMood = props.out ? "slump" : props.mood;
    // same idle fidgets as SeatedPerson (never my own body: they'd put my cards down)
    if (mood === "rest" && !props.firstPerson) {
      const slot = Math.floor((now + seed * 2.3) / 7);
      if ((now + seed * 2.3) % 7 < 2.2) {
        const r = hash(seed, slot);
        if (r < ps.fidget * 0.7) mood = "think";
        else if (r < ps.fidget) mood = props.persona === "shy" ? "nervous" : "shrug";
      }
    }
    const holding = !!props.held;
    const pose = holding ? holdPose(VRM_POSES[mood], mood) : VRM_POSES[mood];
    const p = stepMotion(c.m, mood, pose, now, dt, seed);
    if (heldRef.current) heldRef.current.visible = holdsInMood(mood);

    const vrm0 = vrm.meta.metaVersion === "0";
    const set = (b: VRMHumanBoneName, quat: THREE.Quaternion) => {
      const n = vrm.humanoid.getNormalizedBoneNode(b);
      if (n) n.quaternion.copy(vrm0 ? toVrm0(quat) : quat);
    };
    const eul = (b: VRMHumanBoneName, x: number, y: number, z: number) => set(b, fQ.setFromEuler(fE.set(x, y, z)));

    for (const [upperLeg, lowerLeg, splay] of LEGS) {
      eul(upperLeg, -Math.PI / 2, 0, splay);
      eul(lowerLeg, Math.PI / 2, 0, 0);
    }
    // breathing: the upper chest lifts and the shoulders rise a touch on each inhale
    const excited = mood === "laugh" || mood === "cheer" || mood === "shock" || mood === "nervous" || mood === "slam";
    const br = breath(now, seed, excited);
    eul("chest", p[0] * 0.4 - br * 0.012, p[1] * 0.4, p[2] * 0.4);
    eul("upperChest", -br * 0.018, 0, 0);

    // gaze: the game's cue, or wherever this temperament drifts (as SeatedPerson)
    let yaw = 0;
    let pitch = 0;
    const gaze = props.out ? { kind: "cue" as const } : personaGaze(props.persona ?? "focused", now, seed, STRONG_MOODS.has(mood) || !props.persona);
    let la = props.lookAt ?? null;
    if (gaze.kind === "viewer" && props.viewerAt) la = props.viewerAt;
    else if (gaze.kind === "down") la = tmpGaze.set(position.x + Math.sin(facing) * 0.75, 0.93, position.z + Math.cos(facing) * 0.75);
    else if (gaze.kind === "away") la = null;
    if (la && !props.out) {
      const dx = la.x - position.x;
      const dz = la.z - position.z;
      const lx = dx * Math.cos(facing) - dz * Math.sin(facing);
      const lz = dx * Math.sin(facing) + dz * Math.cos(facing);
      const my = props.maxYaw ?? 1.0;
      yaw = Math.max(-my, Math.min(my, Math.atan2(lx, Math.max(0.05, lz))));
      pitch = Math.max(-0.4, Math.min(0.5, Math.atan2(1.45 - la.y, Math.max(0.3, Math.hypot(dx, dz))) * 0.7));
    }
    if (gaze.kind === "away") {
      yaw = gaze.yaw;
      pitch = gaze.pitch;
    }
    pitch += ps.pitch;
    // a big change of where to look comes with a blink (people blink on large gaze shifts)
    if (Math.abs(yaw - c.target[0]) + Math.abs(pitch - c.target[1]) > 0.45) c.blinkAt = now;
    c.target[0] = yaw;
    c.target[1] = pitch;
    // the head follows on a spring (a small overshoot and settle); the eyes get there first
    const look = c.gaze.step(c.target, dt, ps.turn * 1.5);
    const drift = (la ? 0.35 : 1) * ps.drift;
    const hx = p[3] + look[1], hy = p[4] * drift + look[0], hz = p[5];
    // the torso joins a wide turn a little, so the neck doesn't do it all
    eul("spine", p[0] * 0.6, p[1] * 0.6 + look[0] * 0.12, p[2] * 0.6);
    eul("neck", hx * 0.3, hy * 0.3, hz * 0.3);
    eul("head", hx * 0.7, hy * 0.7, hz * 0.7);
    const eyesOn = !props.out && !props.firstPerson;

    // arms: resting tables tuck the long arms in; gestures and held cards keep the shared angles
    const tuck = !holding && (mood === "rest" || mood === "think" || mood === "write" || mood === "nervous" || mood === "smug" || mood === "sad") ? 1 : 0;
    // calm moods: both hands on the held cards, or on the lap; gestures keep their channel poses
    const grip: Grip | null = holding && holdsInMood(mood) ? "cards" : !holding && LAP_MOODS.has(mood) ? "lap" : null;
    const wk = 1 - Math.exp(-dt * 9);
    const arm = (s: "l" | "r", i: 0 | 1, o: number, elbow: number, wx: number, wz: number, curl: number, yawAdd: number) => {
      const b = SIDE[s];
      set(b.upper, upperArmQuat(s, p[o] + TUCK.shoulder * tuck, p[o + 1] + yawAdd, p[o + 2], fQ));
      set(b.lower, armJointQuat(s, elbow + TUCK.elbow * tuck, 0, fQ));
      set(b.hand, armJointQuat(s, wx, wz, fQ));
      ikW.current[i] += ((grip ? 1 : 0) - ikW.current[i]) * wk;
      const w = ikW.current[i];
      const handCurl = grip ? curl + (GRIP_CURL[grip] - curl) * w : curl;
      for (const [name, y, z] of handShape(s, handCurl)) eul(name, 0, y, z);
    };
    arm("l", 0, 6, p[9], p[14], p[15], p[18], 0);
    arm("r", 1, 10, p[13], p[16], p[17], p[19], mood === "point" ? look[0] * 0.9 : 0);
    // shoulders ride the breath
    eul("leftShoulder", 0, 0, br * 0.012);
    eul("rightShoulder", 0, 0, -br * 0.012);

    const chains = chainsOf(vrm);
    if (chains && seatRef.current && (ikW.current[0] > 0.001 || ikW.current[1] > 0.001)) {
      refresh(chains.torso);
      const pivot = grip === "lap" || (!grip && !holding) ? ([0, fit.seatY, 0] as const) : HOLD_AT;
      for (const rig of handRigs(vrm)) reach(rig, grip ?? (holding ? "cards" : "lap"), ikW.current[rig.side === "l" ? 0 : 1], seatRef.current.matrixWorld, pivot);
    }

    resolveArmCollisions(vrm, fit.scale);

    // face: the FACES table → VRM preset expressions
    const f = FACES[mood];
    const em = vrm.expressionManager;
    if (em) {
      const grin = f.mouth === "grin" ? 1 : f.mouth === "smile" ? 0.55 : 0;
      em.setValue("happy", grin);
      em.setValue("sad", f.mouth === "frown" ? 0.75 : 0);
      em.setValue("surprised", f.eye > 1.3 ? 1 : 0);
      em.setValue("angry", f.brow < -0.5 ? 0.6 : 0);
      // talking: a vowel per syllable with pauses for breath, not one jaw on a sine
      const talk = mood === "talk" ? mouthShape(now, seed) : null;
      const rest = f.mouth === "o" && f.eye <= 1.3 ? 0.35 : 0;
      for (const v of VISEMES) em.setValue(v, talk ? (talk.v === v ? talk.open * 0.75 : 0) : v === "aa" ? rest : 0);
      // a gaze-shift blink on top of the irregular natural ones
      const shiftBlink = now - c.blinkAt < 0.25 ? Math.sin(((now - c.blinkAt) / 0.25) * Math.PI) : 0;
      em.setValue("blink", grin > 0.9 ? 0 : f.eye < 0.3 ? 1 : Math.max(blinkAmount(now, seed), shiftBlink));
      // calm faces aren't blank: a faint, slowly changing softness around the mouth
      if (grin === 0 && f.mouth !== "frown" && (mood === "rest" || mood === "think" || mood === "write")) em.setValue("relaxed", Math.max(0, Math.sin(now * 0.21 + seed * 2.1)) * 0.22);
      else em.setValue("relaxed", 0);
    }
    tickVrm(vrm, dt, morphs.current, springDt, !!props.lowDetail, eyesOn ? { t: now, seed, lead: [c.target[0] - look[0], c.target[1] - look[1]], spread: gaze.kind === "away" || !la ? 1.3 : 0.7 } : undefined);
  });

  // still downloading (or failed): an empty chair with the seat's cards and name tag — never a stand-in body
  if (!vrm || !fit)
    return (
      <group position={position} rotation-y={facing}>
        <Chair kind={props.chair} color={props.chairColor} h={PLACEHOLDER_SEAT_Y} />
        {props.held && (
          <group position={[0, 1.07, 0.46]} rotation-y={Math.PI} scale={0.85}>
            {props.held}
          </group>
        )}
        {props.children}
      </group>
    );
  const head = vrm.humanoid.getNormalizedBoneNode("head");
  return (
    <group ref={seatRef} position={position} rotation-y={facing}>
      <Chair kind={props.chair} color={props.chairColor} h={fit.seatY} />
      <group position={[0, fit.lift, -0.05]} scale={fit.scale}>
        <primitive object={vrm.scene} />
      </group>
      {/* a held hand of cards, gripped in front of the chest (as SeatedPerson's hold point) */}
      {props.held && (
        <group ref={heldRef} position={HOLD_AT as unknown as [number, number, number]} rotation-y={Math.PI} scale={0.85}>
          {props.held}
        </group>
      )}
      {head &&
        !props.firstPerson &&
        createPortal(
          // the head bone sits at the skull base; the cartoon head's centre (hat / headSlot origin) is ~0.1 above
          <group position={[0, 0.1, 0]} rotation-y={vrm.meta.metaVersion === "0" ? Math.PI : 0}>
            <group scale={0.47}>
              <Hat kind={look.hat} color={look.hatColor} seg={props.lowDetail ? 10 : 20} />
            </group>
            {props.headSlot && <group scale={0.55}>{props.headSlot}</group>}
          </group>,
          head,
        )}
      {props.children}
    </group>
  );
}

/** Seat height of a fitted VRoid (knee × scale) — where the empty chair sits before the model arrives. */
const PLACEHOLDER_SEAT_Y = 0.5;

function Chair({ kind, color, h }: { kind?: "wood" | "stool" | "none"; color?: string; h: number }) {
  if (kind === "none") return null;
  const wood = <meshStandardMaterial color={color ?? "#6b4423"} roughness={0.7} />;
  return (
    <group>
      <mesh position={[0, h - 0.03, -0.05]} castShadow receiveShadow>
        <boxGeometry args={[0.5, 0.05, 0.48]} />
        {wood}
      </mesh>
      {kind !== "stool" && (
        <mesh position={[0, h + 0.38, -0.28]} castShadow>
          <boxGeometry args={[0.48, 0.72, 0.05]} />
          {wood}
        </mesh>
      )}
      {[-0.21, 0.21].flatMap((x) =>
        [-0.25, 0.17].map((z) => (
          <mesh key={`${x}${z}`} position={[x, (h - 0.05) / 2, z]}>
            <boxGeometry args={[0.04, h - 0.05, 0.04]} />
            {wood}
          </mesh>
        )),
      )}
    </group>
  );
}
