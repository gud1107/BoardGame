import type * as THREE from "three";

/**
 * Shadow maps redrawn only when something that casts a shadow changed (2026-12-20 "렉" pass).
 *
 * three redraws every shadow map on every frame by default. The shared table's lamp is a
 * point light, so that is six extra renders of every caster (table, cards, chips) per frame —
 * ~120 draw calls, more than the visible scene itself — while on a turn-based table those
 * casters sit still almost all the time (the VRM players don't cast; a blob shadow grounds
 * them). Now each frame records what the shadow maps depend on (caster transforms, geometry,
 * material, visibility; shadow-light transforms and shadow cameras) and the maps are redrawn
 * only on the frame after it changed, plus a refresh every {@link REFRESH_MS} as a safety net.
 *
 * Anything this can't track — skinned or morphing casters, custom depth materials (vertex
 * displacement) — makes the scene "always dirty", i.e. exactly the old behaviour. A game that
 * drives `shadowMap.autoUpdate` itself (Snowball Fort) is left alone.
 */

const REFRESH_MS = 2000;

type Shadowy = THREE.Object3D & {
  isLight?: boolean;
  isMesh?: boolean;
  isLine?: boolean;
  isPoints?: boolean;
  isSkinnedMesh?: boolean;
  isBatchedMesh?: boolean;
  isInstancedMesh?: boolean;
  count?: number;
  instanceMatrix?: { version: number };
  morphTargetInfluences?: number[];
  customDepthMaterial?: unknown;
  customDistanceMaterial?: unknown;
  geometry?: THREE.BufferGeometry;
  material?: THREE.Material | THREE.Material[];
  target?: THREE.Object3D;
  shadow?: {
    mapSize: { x: number; y: number };
    camera: THREE.Camera & Partial<Record<"left" | "right" | "top" | "bottom" | "near" | "far" | "fov", number>>;
  };
};

function pushMatrix(out: number[], m: THREE.Matrix4) {
  const e = m.elements;
  for (let i = 0; i < 16; i++) out.push(e[i]);
}

/** A number per material instance (its `id` isn't in three's typings), so a swap shows up. */
const materialKeys = new WeakMap<THREE.Material, number>();
let nextMaterialKey = 1;
function pushMaterial(out: number[], m: THREE.Material) {
  let key = materialKeys.get(m);
  if (key === undefined) materialKeys.set(m, (key = nextMaterialKey++));
  out.push(key, m.visible ? 1 : 0, m.side, m.alphaTest);
}

/**
 * Writes everything the shadow maps depend on into `out` (cleared first). Returns false when
 * the scene holds something whose shadow can change without any of that changing — the caller
 * must then redraw every frame. Invisible subtrees are skipped, as three's shadow pass does.
 */
export function collectShadowState(root: THREE.Object3D, out: number[]): boolean {
  out.length = 0;
  let trackable = true;
  const visit = (node: THREE.Object3D) => {
    if (!trackable || !node.visible) return;
    const o = node as Shadowy;
    if (o.isLight) {
      if (o.castShadow && o.shadow) {
        out.push(-1, o.id);
        pushMatrix(out, o.matrixWorld);
        if (o.target) pushMatrix(out, o.target.matrixWorld);
        const c = o.shadow.camera;
        out.push(o.shadow.mapSize.x, o.shadow.mapSize.y, c.left ?? 0, c.right ?? 0, c.top ?? 0, c.bottom ?? 0, c.near ?? 0, c.far ?? 0, c.fov ?? 0);
      }
    } else if (o.castShadow && (o.isMesh || o.isLine || o.isPoints)) {
      if (o.isSkinnedMesh || o.isBatchedMesh || o.morphTargetInfluences?.length || o.customDepthMaterial || o.customDistanceMaterial) {
        trackable = false;
        return;
      }
      out.push(o.id, o.layers.mask);
      pushMatrix(out, o.matrixWorld);
      const g = o.geometry;
      if (g) {
        const pos = g.attributes.position as { version?: number; data?: { version: number } } | undefined;
        out.push(g.id, pos?.version ?? pos?.data?.version ?? 0, g.drawRange.start, g.drawRange.count);
      }
      const mat = o.material;
      if (Array.isArray(mat)) for (const m of mat) pushMaterial(out, m);
      else if (mat) pushMaterial(out, mat);
      if (o.isInstancedMesh) out.push(o.count ?? 0, o.instanceMatrix?.version ?? 0);
    }
    const kids = node.children;
    for (let i = 0; i < kids.length; i++) visit(kids[i]);
  };
  visit(root);
  return trackable;
}

function same(a: number[], b: number[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

interface SceneShadowState {
  prev: number[];
  cur: number[];
  dirty: boolean;
  drawnAt: number;
}

const patched = new WeakSet<THREE.WebGLRenderer>();

/**
 * Wraps `gl.render` so shadow maps are only redrawn when needed (see the file comment).
 * Idempotent; called from {@link fastShaders} so every `<Canvas>` gets it.
 */
export function shadowsOnChange(gl: THREE.WebGLRenderer) {
  if (patched.has(gl) || typeof gl.render !== "function" || !gl.shadowMap) return;
  patched.add(gl);
  const sm = gl.shadowMap;
  const render = gl.render.bind(gl);
  const states = new WeakMap<THREE.Object3D, SceneShadowState>();
  gl.render = (scene: THREE.Object3D, camera: THREE.Camera) => {
    // shadows off, or the game schedules its own redraws: nothing to decide
    if (!sm.enabled || !sm.autoUpdate) return render(scene, camera);
    let st = states.get(scene);
    if (!st) states.set(scene, (st = { prev: [], cur: [], dirty: true, drawnAt: 0 }));
    const now = performance.now();
    const redraw = st.dirty || now - st.drawnAt > REFRESH_MS;
    if (redraw) st.drawnAt = now;
    sm.autoUpdate = false;
    sm.needsUpdate = redraw;
    try {
      render(scene, camera);
    } finally {
      sm.autoUpdate = true;
      sm.needsUpdate = false;
    }
    // render() has just brought every matrixWorld up to date: compare with the last frame's
    // and redraw on the next frame if anything moved (one frame of shadow lag while moving)
    const trackable = collectShadowState(scene, st.cur);
    st.dirty = !trackable || !same(st.cur, st.prev);
    const t = st.prev;
    st.prev = st.cur;
    st.cur = t;
  };
}
