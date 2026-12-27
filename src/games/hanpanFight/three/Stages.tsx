"use client";

import { memo, useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { paintedTexture } from "@/games/shared/three/tableKit";
import type { StageId } from "../data";
import type { FightView } from "../view";

/**
 * 네 무대의 배경 (룰북 §10): 야시장 골목 · 네온 옥상 · 달빛 궁궐 · 눈 내리는 산사.
 * 모양만 다르고 바닥 넓이·규칙은 똑같다. 그림은 모두 캔버스로 그려 만들고, 많이 놓는 것(기둥·등·관중·건물)은
 * 인스턴스로 한 번에 그린다. 선수는 z=0에서 싸우고 배경은 z=−2 뒤에 있다.
 */

type View = MutableRefObject<FightView>;

const m4 = new THREE.Matrix4();
const q4 = new THREE.Quaternion();
const p4 = new THREE.Vector3();
const s4 = new THREE.Vector3();
const e4 = new THREE.Euler();
const c4 = new THREE.Color();

/* ── 공통 부품 ──────────────────────────────────────────────────────── */

const glowTexture = () =>
  paintedTexture("hanpan-glow", 128, 128, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });

/** 빛무리 */
function Glow({ position, color, size, opacity = 0.6 }: { position: [number, number, number]; color: string; size: number; opacity?: number }) {
  return (
    <mesh position={position} scale={size}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={glowTexture()} color={color} transparent opacity={opacity} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} fog={false} />
    </mesh>
  );
}

/** 하늘: 카메라에서 가장 먼 그림 */
function Sky({ name, draw }: { name: string; draw: (c: CanvasRenderingContext2D, w: number, h: number) => void }) {
  const map = useMemo(() => paintedTexture(`hanpan-sky-${name}`, 1024, 512, draw), [name, draw]);
  return (
    <mesh position={[0, 12, -38]}>
      <planeGeometry args={[110, 46]} />
      <meshBasicMaterial map={map} fog={false} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/**
 * 바닥: 뒤 끝(z −16)부터 카메라 발밑까지. 세로 화면은 카메라가 멀리(z 17쯤) 물러나므로 앞으로도 길게 깐다.
 * `repeat`은 뒤쪽 22m에 무늬를 몇 번 깔지이고, 늘어난 앞쪽도 같은 간격으로 이어진다.
 */
function Ground({ name, draw, color = "#ffffff", rough = 0.92, metal = 0, repeat = [6, 3] }: { name: string; draw: (c: CanvasRenderingContext2D, w: number, h: number) => void; color?: string; rough?: number; metal?: number; repeat?: [number, number] }) {
  const [rx, ry] = repeat;
  const map = useMemo(() => {
    const t = paintedTexture(`hanpan-ground-${name}`, 512, 512, draw);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry * 2);
    t.offset.set(0, -ry);
    t.anisotropy = 8;
    return t;
  }, [name, draw, rx, ry]);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0, 6]} receiveShadow>
      <planeGeometry args={[44, 44]} />
      <meshStandardMaterial map={map} color={color} roughness={rough} metalness={metal} />
    </mesh>
  );
}

/** 구경꾼 한 명의 몸 (머리 빼고, 발바닥이 y=0). 옷 색은 인스턴스 색, 바지·신발·손은 꼭짓점 색으로 */
function personGeometry(pose: "cheer" | "clap" | "stand"): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, tint: string, at: [number, number, number], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) => {
    g.applyMatrix4(m4.compose(p4.set(...at), q4.setFromEuler(e4.set(...rot)), s4.set(...scale)));
    const n = g.attributes.position.count;
    const c = c4.set(tint);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(g);
  };
  const cloth = "#ffffff", pants = "#3a3f52", shoe = "#1c1e28", skin = "#e8c3a0";
  // 윗몸: 어깨가 넓고 허리가 좁다
  add(new THREE.CylinderGeometry(0.2, 0.15, 0.5, 10, 1), cloth, [0, 1.12, 0], [0, 0, 0], [1, 1, 0.62]);
  add(new THREE.SphereGeometry(0.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), cloth, [0, 1.36, 0], [0, 0, 0], [1, 0.42, 0.62]);
  add(new THREE.CylinderGeometry(0.15, 0.16, 0.16, 10, 1), pants, [0, 0.8, 0], [0, 0, 0], [1, 1, 0.68]);
  for (const x of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.07, 0.66, 2, 8), pants, [x * 0.085, 0.42, 0]);
    add(new THREE.BoxGeometry(0.11, 0.08, 0.24), shoe, [x * 0.09, 0.04, 0.05]);
    if (pose === "cheer") {
      add(new THREE.CapsuleGeometry(0.052, 0.24, 2, 7), cloth, [x * 0.29, 1.5, 0.02], [0, 0, x * -0.62]);
      add(new THREE.CapsuleGeometry(0.043, 0.22, 2, 7), skin, [x * 0.35, 1.78, 0.04], [0, 0, x * 0.18]);
    } else if (pose === "clap") {
      add(new THREE.CapsuleGeometry(0.052, 0.22, 2, 7), cloth, [x * 0.235, 1.22, 0.06], [0.5, 0, x * 0.18]);
      add(new THREE.CapsuleGeometry(0.043, 0.2, 2, 7), skin, [x * 0.12, 1.17, 0.24], [1.25, 0, x * -0.75]);
    } else {
      add(new THREE.CapsuleGeometry(0.052, 0.24, 2, 7), cloth, [x * 0.24, 1.2, 0], [0, 0, x * 0.12]);
      add(new THREE.CapsuleGeometry(0.043, 0.22, 2, 7), skin, [x * 0.27, 0.93, 0.05], [-0.3, 0, x * 0.03]);
    }
  }
  const out = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  parts.forEach((g) => g.dispose());
  return out;
}

const CROWD_POSES = ["cheer", "clap", "stand"] as const;

/** 구경꾼: 몸(세 자세) · 머리 · 머리카락. 큰 기술이 터지면 뛴다 */
const Crowd = memo(function Crowd({ view, n, rows, z, spread, palette, y = 0, shade = 0.34 }: { view: View; n: number; rows: number; z: number; spread: number; palette: readonly string[]; y?: number; /** 밝기: 뒤의 불빛을 등진 그림자처럼 어둡게 */ shade?: number }) {
  const bodies = useRef<(THREE.InstancedMesh | null)[]>([]);
  const head = useRef<THREE.InstancedMesh>(null);
  const hair = useRef<THREE.InstancedMesh>(null);
  const geos = useMemo(() => CROWD_POSES.map(personGeometry), []);
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);
  const spots = useMemo(() => {
    const used = [0, 0, 0];
    return Array.from({ length: n }, (_, i) => {
      const row = i % rows;
      const per = Math.ceil(n / rows);
      const u = (Math.floor(i / rows) + 0.5 + (row % 2) * 0.5) / per;
      const j = Math.sin(i * 91.7) * 0.5;
      const pose = (i * 5 + row) % 3;
      return { x: (u - 0.5) * spread + j * 0.35, z: z - row * 0.62 + Math.sin(i * 37.1) * 0.12, y: y + row * 0.16, s: 0.98 + Math.sin(i * 53.3) * 0.08, turn: Math.sin(i * 17.3) * 0.35, ph: (i * 2.39) % 6.28, wild: 0.5 + ((i * 7) % 5) / 5, pose, slot: used[pose]++ };
    });
  }, [n, rows, z, spread, y]);
  const counts = useMemo(() => CROWD_POSES.map((_, p) => spots.filter((s) => s.pose === p).length), [spots]);
  useEffect(() => {
    const skins = ["#f1c9a5", "#e0ac84", "#f7d9bd", "#c98d64"];
    const hairs = ["#17110e", "#2a1c14", "#3b2a20", "#0f0f12", "#5b4030"];
    for (let i = 0; i < n; i++) {
      const s = spots[i];
      // 뒷줄일수록 어둡게: 선수가 눈에 먼저 들어온다
      const dim = shade - (i % rows) * 0.07;
      bodies.current[s.pose]?.setColorAt(s.slot, c4.set(palette[i % palette.length]).multiplyScalar(dim + ((i * 13) % 5) * 0.03));
      head.current?.setColorAt(i, c4.set(skins[i % skins.length]).multiplyScalar(dim * 0.8));
      hair.current?.setColorAt(i, c4.set(hairs[(i * 3) % hairs.length]).multiplyScalar(0.7));
    }
    for (const m of [...bodies.current, head.current, hair.current]) if (m?.instanceColor) m.instanceColor.needsUpdate = true;
  }, [n, rows, palette, spots, shade]);
  useFrame(({ clock }) => {
    const [H, R] = [head.current, hair.current];
    if (!H || !R) return;
    const t = clock.elapsedTime;
    const hype = Math.min(1, view.current.shake * 1.4 + view.current.cine * 0.5);
    for (let i = 0; i < n; i++) {
      const s = spots[i];
      const hop = Math.max(0, Math.sin(t * (3 + s.wild) + s.ph)) * hype * 0.3 * s.wild;
      const lean = Math.sin(t * 1.3 + s.ph) * 0.045;
      q4.setFromEuler(e4.set(0, s.turn, lean));
      m4.compose(p4.set(s.x, s.y + hop, s.z), q4, s4.setScalar(s.s));
      bodies.current[s.pose]?.setMatrixAt(s.slot, m4);
      const hx = s.x - Math.sin(lean) * 1.56 * s.s, hy = s.y + 1.56 * s.s + hop;
      m4.compose(p4.set(hx, hy, s.z), q4, s4.setScalar(s.s));
      H.setMatrixAt(i, m4);
      m4.compose(p4.set(hx, hy + 0.03, s.z - 0.022), q4, s4.setScalar(s.s));
      R.setMatrixAt(i, m4);
    }
    for (const m of [...bodies.current, H, R]) if (m) m.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      {CROWD_POSES.map((p, i) => (
        <instancedMesh
          key={p}
          ref={(m) => {
            bodies.current[i] = m;
          }}
          args={[geos[i], undefined, counts[i]]}
          frustumCulled={false}
        >
          <meshStandardMaterial roughness={0.95} vertexColors />
        </instancedMesh>
      ))}
      <instancedMesh ref={head} args={[undefined, undefined, n]} frustumCulled={false}>
        <sphereGeometry args={[0.125, 12, 10]} />
        <meshStandardMaterial roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={hair} args={[undefined, undefined, n]} frustumCulled={false}>
        <sphereGeometry args={[0.138, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
        <meshStandardMaterial roughness={1} />
      </instancedMesh>
    </group>
  );
});

/** 날리는 것 (꽃잎·눈·불티·비): 위치는 셰이더가 시간으로 계산한다 */
const Drift = memo(function Drift({ n, color, size, fall, sway, spin = 0, opacity = 0.9, box = [18, 7, 9], up = false, tex }: { n: number; color: string; size: number; fall: number; sway: number; spin?: number; opacity?: number; box?: [number, number, number]; up?: boolean; tex: "petal" | "snow" | "ember" | "rain" }) {
  const ref = useRef<THREE.Points>(null);
  const [bx, by, bz] = box;
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(n * 3), r = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const h = (k: number) => {
        const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
        return v - Math.floor(v);
      };
      p[i * 3] = (h(1) - 0.5) * bx;
      p[i * 3 + 1] = h(2) * by;
      p[i * 3 + 2] = -h(3) * bz + 2.6;
      r[i] = h(4);
    }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("aR", new THREE.BufferAttribute(r, 1));
    return g;
  }, [n, bx, by, bz]);
  const map = useMemo(
    () =>
      paintedTexture(`hanpan-drift-${tex}`, 64, 64, (c, w, h) => {
        if (tex === "petal") {
          c.fillStyle = "#fff";
          c.beginPath();
          c.moveTo(w / 2, 6);
          c.bezierCurveTo(w - 6, 14, w - 8, h - 18, w / 2, h - 6);
          c.bezierCurveTo(8, h - 18, 6, 14, w / 2, 6);
          c.fill();
          return;
        }
        if (tex === "rain") {
          const g = c.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, "rgba(255,255,255,0)");
          g.addColorStop(1, "rgba(255,255,255,0.9)");
          c.fillStyle = g;
          c.fillRect(w / 2 - 1.5, 0, 3, h);
          return;
        }
        const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        g.addColorStop(0, "rgba(255,255,255,1)");
        g.addColorStop(tex === "snow" ? 0.55 : 0.2, "rgba(255,255,255,0.8)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
      }),
    [tex],
  );
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uT: { value: 0 }, uC: { value: new THREE.Color(color) }, uM: { value: map }, uS: { value: size }, uF: { value: fall }, uW: { value: sway }, uH: { value: by }, uO: { value: opacity }, uR: { value: spin }, uU: { value: up ? 1 : -1 } },
        vertexShader: `attribute float aR; uniform float uT,uS,uF,uW,uH,uU; varying float vA; varying float vR;
          void main(){ vec3 p=position; float y=mod(p.y+uU*uT*uF*(0.7+aR*0.6),uH); p.y=y; p.x+=sin(uT*(0.5+aR)+aR*40.0)*uW; p.z+=cos(uT*(0.4+aR*0.7)+aR*20.0)*uW*0.5;
          vA=smoothstep(0.0,0.5,y)*smoothstep(uH,uH-0.8,y); vR=aR; vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=uS*(0.6+aR*0.8)*(420.0/-mv.z); }`,
        fragmentShader: `uniform vec3 uC; uniform sampler2D uM; uniform float uO,uR,uT; varying float vA; varying float vR;
          void main(){ vec2 u=gl_PointCoord-0.5; float a=uR*(uT*(0.6+vR)+vR*30.0); float c=cos(a),s=sin(a); u=mat2(c,-s,s,c)*u; if(uR>0.0) u.x/=max(0.25,abs(cos(a*0.7+vR*9.0))); if(abs(u.x)>0.5||abs(u.y)>0.5) discard; vec4 t=texture2D(uM,u+0.5); gl_FragColor=vec4(uC,t.a*vA*uO); }`,
      }),
    [color, map, size, fall, sway, by, opacity, spin, up],
  );
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  useFrame(({ clock }) => {
    const m = ref.current?.material as THREE.ShaderMaterial | undefined;
    if (m) m.uniforms.uT.value = clock.elapsedTime;
  });
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} />;
});

/** 간판·현판 (글자를 그린 판) */
function Sign({ text, position, size, bg, fg, glow, vertical = false, rotation }: { text: string; position: [number, number, number]; size: [number, number]; bg: string; fg: string; glow?: string; vertical?: boolean; rotation?: [number, number, number] }) {
  const map = useMemo(
    () =>
      paintedTexture(`hanpan-sign-${text}-${bg}-${fg}`, vertical ? 128 : 512, vertical ? 512 : 160, (c, w, h) => {
        c.fillStyle = bg;
        c.fillRect(0, 0, w, h);
        c.strokeStyle = fg;
        c.lineWidth = 7;
        c.strokeRect(8, 8, w - 16, h - 16);
        c.fillStyle = fg;
        c.textAlign = "center";
        c.textBaseline = "middle";
        if (glow) {
          c.shadowColor = glow;
          c.shadowBlur = 24;
        }
        if (vertical) {
          const step = (h - 40) / text.length;
          c.font = `900 ${Math.min(92, step * 0.86)}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
          [...text].forEach((ch, i) => c.fillText(ch, w / 2, 20 + step * (i + 0.5)));
        } else {
          c.font = `900 ${Math.min(108, (w * 0.92) / text.length)}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
          c.fillText(text, w / 2, h / 2 + 5);
        }
      }),
    [text, bg, fg, glow, vertical],
  );
  return (
    <mesh position={position} rotation={rotation}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={map} toneMapped={false} />
    </mesh>
  );
}

/** 줄에 매단 등 */
const Lanterns = memo(function Lanterns({ lines, color, glow, size = 0.16 }: { lines: { from: [number, number, number]; to: [number, number, number]; sag: number; n: number }[]; color: readonly string[]; glow: string; size?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const halo = useRef<THREE.InstancedMesh>(null);
  const spots = useMemo(
    () =>
      lines.flatMap(({ from, to, sag, n }) =>
        Array.from({ length: n }, (_, i) => {
          const u = (i + 0.5) / n;
          return [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u - Math.sin(u * Math.PI) * sag, from[2] + (to[2] - from[2]) * u] as const;
        }),
      ),
    [lines],
  );
  const wires = useMemo(() => {
    const pts: number[] = [];
    for (const { from, to, sag } of lines)
      for (let i = 0; i < 20; i++)
        for (const k of [i, i + 1]) {
          const u = k / 20;
          pts.push(from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u - Math.sin(u * Math.PI) * sag + 0.14, from[2] + (to[2] - from[2]) * u);
        }
    return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  }, [lines]);
  useEffect(() => () => wires.dispose(), [wires]);
  useEffect(() => {
    spots.forEach((_, i) => ref.current?.setColorAt(i, c4.set(color[i % color.length])));
    if (ref.current?.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [spots, color]);
  useFrame(({ clock }) => {
    const m = ref.current, g = halo.current;
    if (!m || !g) return;
    const t = clock.elapsedTime;
    spots.forEach(([x, y, z], i) => {
      const w = Math.sin(t * 1.1 + i * 1.7) * 0.06;
      m4.compose(p4.set(x + w * 0.4, y, z), q4.setFromEuler(e4.set(0, 0, w)), s4.set(size, size * 1.15, size));
      m.setMatrixAt(i, m4);
      m4.compose(p4.set(x, y, z + 0.05), q4.identity(), s4.setScalar(size * 6 * (1 + Math.sin(t * 5 + i * 3) * 0.04)));
      g.setMatrixAt(i, m4);
    });
    m.instanceMatrix.needsUpdate = true;
    g.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      <lineSegments geometry={wires}>
        <lineBasicMaterial color="#1f2937" />
      </lineSegments>
      <instancedMesh ref={ref} args={[undefined, undefined, spots.length]} frustumCulled={false}>
        <sphereGeometry args={[1, 14, 10]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={halo} args={[undefined, undefined, spots.length]} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={glowTexture()} color={glow} transparent opacity={0.4} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
});

/* ── 한옥 (궁궐·산사) ───────────────────────────────────────────────── */

const tileTexture = (snow: boolean) =>
  paintedTexture(`hanpan-giwa-${snow}`, 256, 128, (c, w, h) => {
    c.fillStyle = snow ? "#dbe5f0" : "#2b3140";
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      const g = c.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, snow ? "rgba(148,170,196,0.55)" : "rgba(8,10,16,0.75)");
      g.addColorStop(0.5, snow ? "rgba(255,255,255,0.95)" : "rgba(98,110,134,0.85)");
      g.addColorStop(1, snow ? "rgba(148,170,196,0.55)" : "rgba(8,10,16,0.75)");
      c.fillStyle = g;
      c.fillRect(x, 0, 16, h);
    }
    c.fillStyle = snow ? "rgba(120,140,170,0.35)" : "rgba(0,0,0,0.35)";
    for (let y = 0; y < h; y += 14) c.fillRect(0, y, w, 2);
  });

/** 처마 끝이 들린 기와지붕 한 장 (앞면) */
function roofGeometry(w: number, topW: number, rise: number, depth: number, lift: number) {
  const g = new THREE.PlaneGeometry(1, 1, 36, 8);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, v = p.getY(i) + 0.5;
    const half = (w / 2) * (1 - v) + (topW / 2) * v;
    const e = Math.pow(Math.abs(u), 3) * lift * (1 - v) * (1 - v);
    // 아래로 갈수록 완만해지는 곡선
    p.setXYZ(i, u * half, rise * Math.pow(v, 1.35) + e, -depth * v);
  }
  g.computeVertexNormals();
  return g;
}

const lattice = () =>
  paintedTexture("hanpan-lattice", 256, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#ffd58a");
    g.addColorStop(1, "#f59e3b");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#5b2a12";
    c.lineWidth = 7;
    for (let i = 0; i <= 8; i++) {
      c.beginPath();
      c.moveTo((i * w) / 8, 0);
      c.lineTo((i * w) / 8, h * 0.72);
      c.moveTo(0, (i * h * 0.72) / 8);
      c.lineTo(w, (i * h * 0.72) / 8);
      c.stroke();
    }
    c.fillStyle = "#6b2d14";
    c.fillRect(0, h * 0.72, w, h * 0.28);
    c.strokeStyle = "#8a4a22";
    c.strokeRect(12, h * 0.77, w - 24, h * 0.18);
    c.lineWidth = 14;
    c.strokeStyle = "#5b2a12";
    c.strokeRect(0, 0, w, h);
  });

/** 단청 띠 */
const dancheong = () =>
  paintedTexture("hanpan-dancheong", 256, 64, (c, w, h) => {
    c.fillStyle = "#1f6b57";
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = "#c2410c";
      c.beginPath();
      c.arc(x + 16, h * 0.62, 11, Math.PI, 0);
      c.fill();
      c.fillStyle = "#facc15";
      c.beginPath();
      c.arc(x + 16, h * 0.62, 5, Math.PI, 0);
      c.fill();
      c.fillStyle = "#1d4ed8";
      c.fillRect(x + 3, 6, 10, 9);
      c.fillStyle = "#e2e8f0";
      c.fillRect(x + 19, 6, 9, 5);
    }
    c.fillStyle = "#7f1d1d";
    c.fillRect(0, h - 14, w, 14);
  });

const Hall = memo(function Hall({ width, z, tiers, snow, base, lit = 1 }: { width: number; z: number; tiers: 1 | 2; snow: boolean; base: number; lit?: number }) {
  const cols = Math.round(width / 1.7) + 1;
  const pillars = useRef<THREE.InstancedMesh>(null);
  const roof = useMemo(() => roofGeometry(width * 1.26, width * (tiers === 2 ? 0.86 : 0.5), tiers === 2 ? 1.15 : 2.1, 2.2, 0.95), [width, tiers]);
  const roof2 = useMemo(() => roofGeometry(width * 1.02, width * 0.44, 1.95, 2.2, 0.85), [width]);
  const tex = tileTexture(snow);
  const h = 2.7;
  useEffect(() => {
    const m = pillars.current;
    if (!m) return;
    for (let i = 0; i < cols; i++) {
      m4.compose(p4.set((i / (cols - 1) - 0.5) * width, base + h / 2, z + 0.1), q4.identity(), s4.set(1, 1, 1));
      m.setMatrixAt(i, m4);
    }
    m.instanceMatrix.needsUpdate = true;
  }, [cols, width, base, z]);
  useEffect(
    () => () => {
      roof.dispose();
      roof2.dispose();
    },
    [roof, roof2],
  );
  const windows = useMemo(() => {
    const t = lattice().clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(cols - 1, 1);
    t.needsUpdate = true;
    return t;
  }, [cols]);
  const band = useMemo(() => {
    const t = dancheong().clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(width / 2, 1);
    t.needsUpdate = true;
    return t;
  }, [width]);
  useEffect(
    () => () => {
      windows.dispose();
      band.dispose();
    },
    [windows, band],
  );
  const tiles = (g: THREE.BufferGeometry, y: number, dz: number) => (
    <group position={[0, y, z + dz]}>
      <mesh geometry={g}>
        <meshStandardMaterial map={tex} roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
  return (
    <group>
      {/* 월대 */}
      <mesh position={[0, base / 2, z - 0.6]} receiveShadow>
        <boxGeometry args={[width * 1.22, base, 4.4]} />
        <meshStandardMaterial color={snow ? "#cfd9e6" : "#8f94a3"} roughness={0.95} />
      </mesh>
      <mesh position={[0, base * 0.35, z + 0.9]} receiveShadow>
        <boxGeometry args={[width * 1.36, base * 0.7, 3]} />
        <meshStandardMaterial color={snow ? "#dfe7f1" : "#7c8190"} roughness={0.95} />
      </mesh>
      <mesh position={[0, base + h / 2, z - 0.15]}>
        <planeGeometry args={[width, h]} />
        <meshBasicMaterial map={windows} color={c4.set("#ffffff").multiplyScalar(lit).getHex()} />
      </mesh>
      <instancedMesh ref={pillars} args={[undefined, undefined, cols]} frustumCulled={false}>
        <cylinderGeometry args={[0.15, 0.17, h, 14]} />
        <meshStandardMaterial color="#8f1d1d" roughness={0.65} />
      </instancedMesh>
      <mesh position={[0, base + h + 0.17, z + 0.28]}>
        <boxGeometry args={[width * 1.05, 0.42, 0.7]} />
        <meshStandardMaterial map={band} roughness={0.7} />
      </mesh>
      {tiles(roof, base + h + 0.28, 1.35)}
      {tiers === 2 && (
        <>
          <mesh position={[0, base + h + 1.72, z - 0.75]}>
            <boxGeometry args={[width * 0.84, 0.75, 0.5]} />
            <meshStandardMaterial map={band} roughness={0.7} />
          </mesh>
          {tiles(roof2, base + h + 1.95, 0.35)}
        </>
      )}
      {/* 용마루 */}
      <mesh position={[0, base + h + (tiers === 2 ? 3.95 : 2.45), z + (tiers === 2 ? -1.85 : -0.85)]}>
        <boxGeometry args={[width * (tiers === 2 ? 0.46 : 0.52), 0.28, 0.3]} />
        <meshStandardMaterial color={snow ? "#eef3f9" : "#d9dde6"} roughness={0.8} />
      </mesh>
    </group>
  );
});

/** 화로: 흔들리는 불 */
function Brazier({ x, z }: { x: number; z: number }) {
  const ref = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 9 + x;
    const k = 1 + Math.sin(t) * 0.12 + Math.sin(t * 2.3) * 0.08;
    ref.current?.scale.set(1 + Math.sin(t * 1.7) * 0.08, k, 1);
    if (light.current) light.current.intensity = 5 * k;
  });
  return (
    <group position={[x, 0, z]}>
      <mesh position-y={0.45}>
        <cylinderGeometry args={[0.1, 0.2, 0.9, 10]} />
        <meshStandardMaterial color="#3f3a36" metalness={0.5} roughness={0.5} />
      </mesh>
      <mesh position-y={0.98}>
        <cylinderGeometry args={[0.36, 0.2, 0.26, 16]} />
        <meshStandardMaterial color="#4b423b" metalness={0.6} roughness={0.4} />
      </mesh>
      <group ref={ref} position-y={1.15}>
        <Glow position={[0, 0.22, 0]} color="#ff7a18" size={1.5} opacity={0.75} />
        <Glow position={[0, 0.16, 0.02]} color="#ffe08a" size={0.7} opacity={0.95} />
      </group>
      <pointLight ref={light} position={[0, 1.5, 0.4]} color="#ff9a3c" intensity={5} distance={7} decay={1.6} />
    </group>
  );
}

/* ── 야시장 골목 ────────────────────────────────────────────────────── */

const skyMarket = (c: CanvasRenderingContext2D, w: number, h: number) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#0b1030");
  g.addColorStop(0.55, "#2a1f55");
  g.addColorStop(0.8, "#7a3b5e");
  g.addColorStop(1, "#d9774a");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.fillStyle = "rgba(255,255,255,0.8)";
  for (let i = 0; i < 90; i++) c.fillRect((i * 197.3) % w, (i * 71.7) % (h * 0.5), 1.4, 1.4);
};
const groundMarket = (c: CanvasRenderingContext2D, w: number, h: number) => {
  c.fillStyle = "#4a4550";
  c.fillRect(0, 0, w, h);
  for (let r = 0; r < 8; r++)
    for (let k = -1; k < 6; k++) {
      const x = k * 100 + (r % 2) * 50, y = r * 64;
      const v = 62 + ((r * 7 + k * 13 + 40) % 9) * 4;
      c.fillStyle = `rgb(${v + 14},${v + 6},${v + 12})`;
      c.fillRect(x + 2, y + 2, 96, 60);
      c.fillStyle = "rgba(255,255,255,0.05)";
      c.fillRect(x + 2, y + 2, 96, 4);
    }
};
const BOOTHS = [
  { text: "떡볶이", a: "#dc2626", b: "#fff7ed", x: -8.4 },
  { text: "호떡", a: "#f59e0b", b: "#fffbeb", x: -5 },
  { text: "어묵", a: "#0ea5e9", b: "#f0f9ff", x: -1.6 },
  { text: "군밤", a: "#16a34a", b: "#f0fdf4", x: 1.8 },
  { text: "식혜", a: "#db2777", b: "#fdf2f8", x: 5.2 },
  { text: "엿", a: "#7c3aed", b: "#f5f3ff", x: 8.4 },
] as const;
const awning = (a: string, b: string) =>
  paintedTexture(`hanpan-awning-${a}`, 256, 64, (c, w, h) => {
    for (let i = 0; i < 8; i++) {
      c.fillStyle = i % 2 ? a : b;
      c.fillRect((i * w) / 8, 0, w / 8 + 1, h);
    }
  });
const windowsTexture = (name: string, wall: string, lights: readonly string[], cols = 8, rows = 14, rate = 0.45) =>
  paintedTexture(`hanpan-windows-${name}`, 256, 512, (c, w, h) => {
    c.fillStyle = wall;
    c.fillRect(0, 0, w, h);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const r = Math.abs(Math.sin(x * 12.9 + y * 78.2 + name.length) * 43758.5) % 1;
        c.fillStyle = r < rate ? lights[Math.floor(r * 100) % lights.length] : "rgba(0,0,0,0.35)";
        c.fillRect((x + 0.22) * (w / cols), (y + 0.25) * (h / rows), (w / cols) * 0.56, (h / rows) * 0.5);
      }
  });

const MARKET_LINES = [
  { from: [-11, 5.1, -4.4], to: [0, 5.3, -3.2], sag: 0.8, n: 9 },
  { from: [0, 5.3, -3.2], to: [11, 5.1, -4.4], sag: 0.8, n: 9 },
  { from: [-10, 4.6, -6], to: [10, 4.6, -6], sag: 0.5, n: 14 },
] as { from: [number, number, number]; to: [number, number, number]; sag: number; n: number }[];
const MARKET_CROWD = ["#7c2d12", "#1e3a8a", "#365314", "#701a75", "#374151", "#9a3412", "#155e75"] as const;

function Market({ view, high }: { view: View; high: boolean }) {
  return (
    <group>
      <Sky name="market" draw={skyMarket} />
      <Ground name="market" draw={groundMarket} />
      {/* 뒤 건물 */}
      {[-13, -7.6, -2, 3.6, 9, 14.2].map((x, i) => (
        <mesh key={x} position={[x, 3.6 + (i % 3) * 0.9, -11 - (i % 2) * 1.6]}>
          <boxGeometry args={[5.2, 7.2 + (i % 3) * 1.8, 3]} />
          <meshBasicMaterial map={windowsTexture(`m${i % 3}`, ["#2c2140", "#241d3a", "#332542"][i % 3], ["#ffd9a0", "#ffc46b", "#ffe9c4"], 6, 9, 0.5)} />
        </mesh>
      ))}
      <Sign text="노래방" vertical position={[-9.9, 5, -9.2]} size={[0.95, 3.4]} bg="#14091f" fg="#ff5fa8" glow="#ff2d86" />
      <Sign text="오락실" vertical position={[-0.2, 5.4, -9.2]} size={[0.95, 3.4]} bg="#08131f" fg="#5fe1ff" glow="#17b6ff" />
      <Sign text="만두" vertical position={[7.1, 5, -9.2]} size={[0.95, 2.6]} bg="#1c1206" fg="#ffd34d" glow="#ff9d00" />
      {BOOTHS.map((b, i) => (
        <group key={b.text} position={[b.x, 0, -5.1 - (i % 2) * 0.35]}>
          <mesh position={[0, 0.5, 0.2]}>
            <boxGeometry args={[2.7, 1, 0.9]} />
            <meshStandardMaterial color="#5b3b26" roughness={0.9} />
          </mesh>
          <mesh position={[0, 1.6, -0.5]}>
            <planeGeometry args={[2.7, 1.5]} />
            <meshBasicMaterial color="#ffcf8a" />
          </mesh>
          {[-1.3, 1.3].map((x) => (
            <mesh key={x} position={[x, 1.35, 0.6]}>
              <cylinderGeometry args={[0.04, 0.04, 2.7, 8]} />
              <meshStandardMaterial color="#3f2a1c" />
            </mesh>
          ))}
          <mesh position={[0, 2.72, 0.35]} rotation-x={-1.05}>
            <planeGeometry args={[3, 1.5]} />
            <meshStandardMaterial map={awning(b.a, b.b)} roughness={0.9} side={THREE.DoubleSide} emissive={b.a} emissiveIntensity={0.12} />
          </mesh>
          <Sign text={b.text} position={[0, 2.12, 0.98]} size={[1.7, 0.53]} bg="#1a120b" fg="#ffe9b8" glow="#ff9d2e" />
          <Glow position={[0, 1.55, 0.6]} color="#ffb14d" size={3.1} opacity={0.42} />
        </group>
      ))}
      <Lanterns lines={MARKET_LINES} color={["#ff5a36", "#ffb703", "#ff7b54", "#ffd166"]} glow="#ff9a3c" />
      <Crowd view={view} n={high ? 54 : 30} rows={high ? 3 : 2} z={-2.7} spread={19} palette={MARKET_CROWD} />
      <pointLight position={[-4, 3.2, -2.4]} color="#ffa04d" intensity={14} distance={9} decay={1.5} />
      <pointLight position={[4, 3.2, -2.4]} color="#ff8a5c" intensity={14} distance={9} decay={1.5} />
      <Drift n={high ? 70 : 34} color="#ffb703" size={0.045} fall={0.35} sway={0.5} up tex="ember" opacity={0.85} />
    </group>
  );
}

/* ── 네온 옥상 ──────────────────────────────────────────────────────── */

const skyRoof = (c: CanvasRenderingContext2D, w: number, h: number) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#04060f");
  g.addColorStop(0.5, "#101a3e");
  g.addColorStop(0.78, "#3b1f66");
  g.addColorStop(1, "#a83279");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.fillStyle = "rgba(255,255,255,0.75)";
  for (let i = 0; i < 70; i++) c.fillRect((i * 151.3) % w, (i * 57.7) % (h * 0.45), 1.5, 1.5);
};
const groundRoof = (c: CanvasRenderingContext2D, w: number, h: number) => {
  c.fillStyle = "#262b3a";
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    c.fillStyle = i % 2 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.09)";
    c.fillRect((i * 73.1) % w, (i * 131.7) % h, 3 + (i % 5) * 3, 2 + (i % 3) * 2);
  }
  c.strokeStyle = "rgba(0,0,0,0.4)";
  c.lineWidth = 3;
  c.strokeRect(0, 0, w, h);
};
const helipad = () =>
  paintedTexture("hanpan-helipad", 512, 512, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.strokeStyle = "rgba(250,204,21,0.8)";
    c.lineWidth = 15;
    c.beginPath();
    c.arc(w / 2, h / 2, 236, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 5;
    c.beginPath();
    c.arc(w / 2, h / 2, 208, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "rgba(248,250,252,0.62)";
    c.font = '900 210px "Noto Sans KR", "Malgun Gothic", sans-serif';
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("한판", w / 2, h / 2 + 10);
  });

const City = memo(function City({ n }: { n: number }) {
  const far = useRef<THREE.InstancedMesh>(null);
  const near = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const put = (m: THREE.InstancedMesh | null, count: number, z: number, spread: number, lo: number, hi: number) => {
      if (!m) return;
      for (let i = 0; i < count; i++) {
        const r = Math.abs(Math.sin(i * 78.233) * 43758.5) % 1;
        const h = lo + r * (hi - lo);
        m4.compose(p4.set((i / (count - 1) - 0.5) * spread, h / 2 - 7, z - (i % 3) * 2.4), q4.identity(), s4.set(2.2 + (i % 4) * 0.6, h, 2.4));
        m.setMatrixAt(i, m4);
        m.setColorAt(i, c4.setHSL(0.62 + (i % 5) * 0.05, 0.4, 0.55 + (i % 3) * 0.12));
      }
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    put(far.current, n, -26, 74, 9, 23);
    put(near.current, Math.ceil(n * 0.7), -15, 46, 5, 13);
  }, [n]);
  return (
    <>
      <instancedMesh ref={far} args={[undefined, undefined, n]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial map={windowsTexture("far", "#141a38", ["#ffe3a8", "#9fd8ff", "#ffb6e1"], 7, 18, 0.42)} />
      </instancedMesh>
      <instancedMesh ref={near} args={[undefined, undefined, Math.ceil(n * 0.7)]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial map={windowsTexture("near", "#1b1f45", ["#fff0c9", "#8ee7ff", "#ff9ad5"], 6, 12, 0.5)} />
      </instancedMesh>
    </>
  );
});

const ROOF_CROWD = ["#312e81", "#4c1d95", "#155e75", "#831843", "#1f2937"] as const;

function Roof({ view, high }: { view: View; high: boolean }) {
  const blink = useRef<THREE.Mesh>(null);
  const neon = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (blink.current) blink.current.visible = clock.elapsedTime % 1.6 < 0.8;
    // 네온은 아주 드물게 살짝 어두워진다 (빠른 깜빡임 없음)
    const u = clock.elapsedTime % 9;
    neon.current?.children.forEach((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m) m.opacity = u < 0.25 ? 0.7 : 1;
    });
  });
  const title = useMemo(
    () =>
      paintedTexture("hanpan-neon-title", 1024, 256, (c, w, h) => {
        c.clearRect(0, 0, w, h);
        c.font = '900 170px "Noto Sans KR", "Malgun Gothic", sans-serif';
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.lineJoin = "round";
        for (const [blur, color, width] of [[46, "#ff2d95", 14], [22, "#ff7ac0", 9], [6, "#fff0f8", 4]] as const) {
          c.shadowColor = "#ff2d95";
          c.shadowBlur = blur;
          c.strokeStyle = color;
          c.lineWidth = width * 1.5;
          c.strokeText("한판 붙자!", w / 2, h / 2 + 8);
        }
        // 획이 겹치는 자리의 안쪽 선을 지워 바깥 테두리만 남기고, 안은 옅게 밝힌다
        c.shadowBlur = 0;
        c.globalCompositeOperation = "destination-out";
        c.fillText("한판 붙자!", w / 2, h / 2 + 8);
        c.globalCompositeOperation = "source-over";
        c.fillStyle = "rgba(255,77,166,0.3)";
        c.fillText("한판 붙자!", w / 2, h / 2 + 8);
      }),
    [],
  );
  return (
    <group>
      <Sky name="roof" draw={skyRoof} />
      <Ground name="roof" draw={groundRoof} rough={0.42} metal={0.25} repeat={[8, 4]} />
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, -0.3]}>
        <planeGeometry args={[7.2, 5.4]} />
        <meshStandardMaterial map={helipad()} transparent roughness={0.6} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
      </mesh>
      {/* 젖은 바닥에 비친 네온 */}
      {([["#ff2d95", -3.4, 5], ["#22d3ee", 3.6, 4.6], ["#a855f7", 0.2, 6]] as const).map(([c, x, w]) => (
        <mesh key={c} rotation-x={-Math.PI / 2} position={[x, 0.01, -1.2]} scale={[w, 3.4, 1]}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial map={glowTexture()} color={c} transparent opacity={0.2} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
      <City n={high ? 34 : 22} />
      {/* 난간 */}
      <mesh position={[0, 0.3, -3.9]}>
        <boxGeometry args={[30, 0.6, 0.3]} />
        <meshStandardMaterial color="#2f3548" roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.18, -3.9]}>
        <boxGeometry args={[30, 0.07, 0.09]} />
        <meshStandardMaterial color="#8892ab" metalness={0.7} roughness={0.35} />
      </mesh>
      {/* 큰 네온 간판 */}
      <group position={[0, 4.35, -6.2]}>
        {[-3.4, 3.4].map((x) => (
          <mesh key={x} position={[x, -2.4, -0.1]}>
            <cylinderGeometry args={[0.07, 0.07, 5, 8]} />
            <meshStandardMaterial color="#3a415a" metalness={0.6} roughness={0.5} />
          </mesh>
        ))}
        <mesh position-z={-0.06}>
          <planeGeometry args={[7.6, 2]} />
          <meshStandardMaterial color="#0d1024" roughness={0.7} />
        </mesh>
        <group ref={neon}>
          <mesh>
            <planeGeometry args={[7.4, 1.85]} />
            <meshBasicMaterial map={title} transparent toneMapped={false} depthWrite={false} />
          </mesh>
        </group>
        <Glow position={[0, 0, -0.03]} color="#ff2d95" size={9} opacity={0.34} />
      </group>
      <Sign text="24시" position={[-7.4, 2.7, -5]} size={[1.7, 0.6]} bg="#06131c" fg="#5ef2ff" glow="#12c8ff" rotation={[0, 0.3, 0]} />
      <Sign text="옥상 다방" position={[7.3, 2.6, -5]} size={[2.5, 0.7]} bg="#160a22" fg="#d8a6ff" glow="#a855f7" rotation={[0, -0.3, 0]} />
      {/* 물탱크 · 안테나 */}
      <group position={[-9.6, 0, -5.6]}>
        <mesh position-y={2.5}>
          <cylinderGeometry args={[1.2, 1.2, 1.9, 20]} />
          <meshStandardMaterial color="#4b5b7c" roughness={0.6} metalness={0.3} />
        </mesh>
        <mesh position-y={3.75}>
          <coneGeometry args={[1.3, 0.7, 20]} />
          <meshStandardMaterial color="#39466a" roughness={0.6} />
        </mesh>
        {[-0.8, 0.8].map((x) => (
          <mesh key={x} position={[x, 0.8, 0.4]}>
            <cylinderGeometry args={[0.07, 0.07, 1.6, 8]} />
            <meshStandardMaterial color="#2f3548" />
          </mesh>
        ))}
      </group>
      <group position={[9.8, 0, -5.8]}>
        <mesh position-y={2.8}>
          <cylinderGeometry args={[0.04, 0.07, 5.6, 8]} />
          <meshStandardMaterial color="#8892ab" metalness={0.7} roughness={0.4} />
        </mesh>
        <mesh ref={blink} position-y={5.65}>
          <sphereGeometry args={[0.1, 10, 8]} />
          <meshBasicMaterial color="#ff3b3b" toneMapped={false} />
        </mesh>
      </group>
      <Crowd view={view} n={high ? 34 : 20} rows={2} z={-2.75} spread={19} palette={ROOF_CROWD} />
      <pointLight position={[-4, 3, -1.8]} color="#ff4fa3" intensity={16} distance={9} decay={1.5} />
      <pointLight position={[4.2, 3, -1.8]} color="#35d6ff" intensity={16} distance={9} decay={1.5} />
      <Drift n={high ? 150 : 60} color="#a9c7ff" size={0.13} fall={8} sway={0.05} tex="rain" opacity={0.4} />
    </group>
  );
}

/* ── 달빛 궁궐 ──────────────────────────────────────────────────────── */

const skyPalace = (c: CanvasRenderingContext2D, w: number, h: number) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#050a1f");
  g.addColorStop(0.6, "#12295a");
  g.addColorStop(1, "#3f5f9a");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.fillStyle = "rgba(255,255,255,0.85)";
  for (let i = 0; i < 150; i++) c.fillRect((i * 167.9) % w, (i * 83.1) % (h * 0.7), 1 + (i % 3) * 0.5, 1 + (i % 3) * 0.5);
  const mx = w * 0.615, my = h * 0.3, r = 50;
  const halo = c.createRadialGradient(mx, my, r * 0.6, mx, my, r * 4.2);
  halo.addColorStop(0, "rgba(214,232,255,0.6)");
  halo.addColorStop(1, "rgba(214,232,255,0)");
  c.fillStyle = halo;
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#fdf6dc";
  c.beginPath();
  c.arc(mx, my, r, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "rgba(180,170,140,0.35)";
  for (const [x, y, s] of [[-16, -10, 12], [14, 8, 15], [-4, 21, 8], [20, -17, 6]]) {
    c.beginPath();
    c.arc(mx + x, my + y, s, 0, Math.PI * 2);
    c.fill();
  }
  // 산줄기
  c.fillStyle = "#0e1d44";
  c.beginPath();
  c.moveTo(0, h);
  for (let x = 0; x <= w; x += 16) c.lineTo(x, h * 0.86 - Math.sin(x * 0.011) * 38 - Math.sin(x * 0.027 + 1) * 17);
  c.lineTo(w, h);
  c.fill();
};
const groundPalace = (c: CanvasRenderingContext2D, w: number, h: number) => {
  c.fillStyle = "#3d4353";
  c.fillRect(0, 0, w, h);
  // 박석: 크기가 제각각인 화강암
  let y = 0, r = 0;
  while (y < h) {
    const rh = 58 + ((r * 37) % 30);
    let x = -((r * 53) % 60), k = 0;
    while (x < w) {
      const rw = 78 + ((r * 31 + k * 47) % 66);
      const v = 112 + ((r * 17 + k * 29) % 38);
      c.fillStyle = `rgb(${v},${v + 4},${v + 14})`;
      c.beginPath();
      c.roundRect(x + 3, y + 3, rw - 6, rh - 6, 10);
      c.fill();
      c.fillStyle = "rgba(255,255,255,0.09)";
      c.fillRect(x + 9, y + 6, rw - 20, 4);
      x += rw;
      k++;
    }
    y += rh;
    r++;
  }
};
const PALACE_CROWD = ["#7f1d1d", "#1e3a8a", "#14532d", "#78350f", "#e7e5e4", "#581c87"] as const;

function Palace({ view, high }: { view: View; high: boolean }) {
  return (
    <group>
      <Sky name="palace" draw={skyPalace} />
      <Ground name="palace" draw={groundPalace} repeat={[7, 3.5]} />
      <Hall width={15} z={-11.5} tiers={2} snow={false} base={1.5} />
      {/* 어도와 품계석 */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.008, -6]}>
        <planeGeometry args={[2.6, 8]} />
        <meshStandardMaterial color="#c3c9d6" roughness={0.95} polygonOffset polygonOffsetFactor={-1} />
      </mesh>
      {[-4.6, -3.1, 3.1, 4.6].map((x, i) => (
        <mesh key={x} position={[x, 0.42, -5.6 - (i % 2) * 1.2]}>
          <boxGeometry args={[0.34, 0.84, 0.24]} />
          <meshStandardMaterial color="#b9c0cf" roughness={0.95} />
        </mesh>
      ))}
      <Brazier x={-6.1} z={-2.5} />
      <Brazier x={6.1} z={-2.5} />
      <Crowd view={view} n={high ? 40 : 24} rows={2} z={-3.1} spread={20} palette={PALACE_CROWD} />
      <Drift n={high ? 90 : 44} color="#ffc6dc" size={0.075} fall={0.55} sway={0.9} spin={1.4} tex="petal" opacity={0.95} />
    </group>
  );
}

/* ── 눈 내리는 산사 ─────────────────────────────────────────────────── */

const skySnow = (c: CanvasRenderingContext2D, w: number, h: number) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#31436b");
  g.addColorStop(0.6, "#7f97bd");
  g.addColorStop(1, "#dfe7f2");
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (const [base, color, a, f] of [[0.72, "#8ea3c4", 70, 0.006], [0.82, "#6d83a8", 52, 0.011], [0.93, "#516788", 34, 0.019]] as const) {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) c.lineTo(x, h * base - Math.abs(Math.sin(x * f + a)) * a - Math.sin(x * f * 3.1) * a * 0.22);
    c.lineTo(w, h);
    c.fill();
  }
};
const groundSnow = (c: CanvasRenderingContext2D, w: number, h: number) => {
  c.fillStyle = "#e8eef7";
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const x = (i * 97.3) % w, y = (i * 61.7) % h;
    c.fillStyle = i % 3 ? "rgba(160,180,210,0.13)" : "rgba(255,255,255,0.6)";
    c.beginPath();
    c.ellipse(x, y, 12 + (i % 7) * 4, 4 + (i % 4) * 2, 0, 0, Math.PI * 2);
    c.fill();
  }
};

const Pines = memo(function Pines({ spots }: { spots: readonly (readonly [number, number, number])[] }) {
  const green = useRef<THREE.InstancedMesh>(null);
  const white = useRef<THREE.InstancedMesh>(null);
  const trunk = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    let i = 0;
    spots.forEach(([x, z, s], k) => {
      for (let t = 0; t < 3; t++, i++) {
        const y = (1.5 + t * 1.05) * s, r = (1.25 - t * 0.32) * s;
        m4.compose(p4.set(x, y, z), q4.identity(), s4.set(r, 1.5 * s, r));
        green.current?.setMatrixAt(i, m4);
        m4.compose(p4.set(x, y + 0.24 * s, z), q4.identity(), s4.set(r * 0.86, 1.18 * s, r * 0.86));
        white.current?.setMatrixAt(i, m4);
      }
      m4.compose(p4.set(x, 0.5 * s, z), q4.identity(), s4.set(s, s, s));
      trunk.current?.setMatrixAt(k, m4);
    });
    for (const m of [green.current, white.current, trunk.current]) if (m) m.instanceMatrix.needsUpdate = true;
  }, [spots]);
  return (
    <>
      <instancedMesh ref={green} args={[undefined, undefined, spots.length * 3]} frustumCulled={false}>
        <coneGeometry args={[1, 1, 9]} />
        <meshStandardMaterial color="#24483f" roughness={0.95} flatShading />
      </instancedMesh>
      <instancedMesh ref={white} args={[undefined, undefined, spots.length * 3]} frustumCulled={false}>
        <coneGeometry args={[1, 1, 9]} />
        <meshStandardMaterial color="#f4f8fd" roughness={0.95} flatShading />
      </instancedMesh>
      <instancedMesh ref={trunk} args={[undefined, undefined, spots.length]} frustumCulled={false}>
        <cylinderGeometry args={[0.13, 0.18, 1, 8]} />
        <meshStandardMaterial color="#4a3423" roughness={1} />
      </instancedMesh>
    </>
  );
});
const PINES = [[-12, -8.5, 1.5], [-9.6, -6.6, 1.15], [-7.6, -10, 1.35], [8.2, -9.4, 1.4], [10.2, -6.4, 1.2], [12.8, -8.6, 1.6], [-14.5, -11, 1.8], [15.5, -11, 1.8]] as const;

/** 석탑 */
function Pagoda({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position-y={0.3}>
        <boxGeometry args={[1.7, 0.6, 1.7]} />
        <meshStandardMaterial color="#a9b2c0" roughness={0.95} />
      </mesh>
      {[0, 1, 2, 3].map((i) => (
        <group key={i} position-y={0.6 + i * 0.78}>
          <mesh position-y={0.28}>
            <boxGeometry args={[1.02 - i * 0.16, 0.56, 1.02 - i * 0.16]} />
            <meshStandardMaterial color="#b4bdca" roughness={0.95} />
          </mesh>
          <mesh position-y={0.64}>
            <boxGeometry args={[1.62 - i * 0.24, 0.16, 1.62 - i * 0.24]} />
            <meshStandardMaterial color="#99a3b3" roughness={0.95} />
          </mesh>
          <mesh position-y={0.74}>
            <boxGeometry args={[1.56 - i * 0.24, 0.08, 1.56 - i * 0.24]} />
            <meshStandardMaterial color="#f7fafd" roughness={0.9} />
          </mesh>
        </group>
      ))}
      <mesh position-y={3.95}>
        <coneGeometry args={[0.16, 0.6, 8]} />
        <meshStandardMaterial color="#b4bdca" roughness={0.9} />
      </mesh>
    </group>
  );
}
const SNOW_LINES = [
  { from: [-10, 4.3, -4.6], to: [0, 4.5, -4], sag: 0.7, n: 8 },
  { from: [0, 4.5, -4], to: [10, 4.3, -4.6], sag: 0.7, n: 8 },
] as { from: [number, number, number]; to: [number, number, number]; sag: number; n: number }[];
const SNOW_CROWD = ["#6b7280", "#7c5c43", "#94a3b8", "#475569", "#9a6a4f"] as const;

function Snow({ view, high }: { view: View; high: boolean }) {
  return (
    <group>
      <Sky name="snow" draw={skySnow} />
      <Ground name="snow" draw={groundSnow} repeat={[5, 2.5]} />
      <Hall width={9.5} z={-10.5} tiers={1} snow base={0.9} />
      <Pines spots={PINES} />
      <Pagoda x={-5.9} z={-5.8} />
      <Lanterns lines={SNOW_LINES} color={["#f472b6", "#facc15", "#34d399", "#60a5fa", "#fb7185"]} glow="#ffd9a0" size={0.18} />
      <Crowd view={view} n={high ? 30 : 18} rows={2} z={-3.1} spread={18} palette={SNOW_CROWD} shade={0.44} />
      <Drift n={high ? 260 : 110} color="#ffffff" size={0.05} fall={0.75} sway={0.6} tex="snow" opacity={0.95} />
    </group>
  );
}

/* ── 빛 ─────────────────────────────────────────────────────────────── */

const LIGHTS: Record<StageId, { fog: [string, number, number]; hemi: [string, string, number]; key: [string, number]; rim: [string, number]; bg: string }> = {
  market: { bg: "#1a1536", fog: ["#3a2648", 16, 46], hemi: ["#ffd9b8", "#4a3352", 1.15], key: ["#ffe3c2", 2.1], rim: ["#ff8a5c", 1.7] },
  roof: { bg: "#0a0f26", fog: ["#241a4e", 20, 60], hemi: ["#b9c9ff", "#3b2a5e", 1.15], key: ["#dfe8ff", 1.9], rim: ["#ff5fb0", 2.1] },
  palace: { bg: "#0b1634", fog: ["#1f3566", 20, 58], hemi: ["#c4d8ff", "#3e4a6b", 1.2], key: ["#e9f1ff", 1.95], rim: ["#8fb8ff", 2] },
  snow: { bg: "#8ea3c4", fog: ["#b9c8de", 16, 50], hemi: ["#ffffff", "#b4c4dc", 1.5], key: ["#fff6e6", 1.75], rim: ["#cfe2ff", 1.3] },
};

export default memo(function Stage({ id, view, high }: { id: StageId; view: View; high: boolean }) {
  const l = LIGHTS[id];
  return (
    <>
      <color attach="background" args={[l.bg]} />
      <fog attach="fog" args={l.fog} />
      <hemisphereLight args={l.hemi} />
      <directionalLight position={[2.4, 6, 5]} color={l.key[0]} intensity={l.key[1]} castShadow={high} shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-camera-left={-6.4} shadow-camera-right={6.4} shadow-camera-top={4.6} shadow-camera-bottom={-3} shadow-camera-near={0.5} shadow-camera-far={18} shadow-bias={-0.0006} />
      <directionalLight position={[-3, 4, -5]} color={l.rim[0]} intensity={l.rim[1]} />
      {id === "market" ? <Market view={view} high={high} /> : id === "roof" ? <Roof view={view} high={high} /> : id === "palace" ? <Palace view={view} high={high} /> : <Snow view={view} high={high} />}
    </>
  );
});
