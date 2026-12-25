import type { RootState } from "@react-three/fiber";
import type * as THREE from "three";
import { startQualityProbe } from "./qualityProbe";
import { shadowsOnChange } from "./shadowOnChange";

/**
 * `onCreated` for every 3D `<Canvas>`: production builds skip three's shader error check.
 *
 * With the check on (three's default), the first draw of every new material reads its
 * program's info log — a synchronous round trip that, in Chrome, waits until the GPU
 * process has finished compiling and linking that program (and everything queued before it).
 * A VRM table builds ~100 programs on its opening, so that check alone froze the page for
 * ~9 s in 1–3 s chunks, and it also defeats background compiling ({@link compileInBackground}).
 * three recommends turning it off in production; development keeps it for real error messages.
 * Also installs {@link shadowsOnChange} and starts the detail probe (qualityProbe.ts).
 */
export function fastShaders({ gl }: Pick<RootState, "gl">) {
  gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  // shadow maps only redrawn when a caster moved (shadowOnChange.ts, 2026-12-20)
  shadowsOnChange(gl);
  // times frames to remember whether this device opens the next table at high or low detail
  startQualityProbe();
}

/**
 * Run `compile` (one or more synchronous `gl.compile(...)` calls) and resolve once every program
 * it created has finished linking — polled with KHR_parallel_shader_compile, so nothing blocks.
 * The first draw that uses them then only binds them; drawing a program that is still linking
 * stalls the page until the driver is done.
 *
 * Unlike three's `compileAsync`, this waits on the new programs themselves: `compileAsync`
 * watches each material's current program, which the next frame resets to the variant it is
 * drawn with — so while the scene keeps rendering (switching post-processing off, say) it
 * resolved at once and the "pre-compiled" programs still froze the first frame.
 * Without the extension, three reports programs ready right away (no worse than before).
 */
export function compileInBackground(gl: THREE.WebGLRenderer, compile: () => void, timeoutMs = 15000): Promise<void> {
  const before = new Set(gl.info.programs ?? []);
  compile();
  const fresh = (gl.info.programs ?? []).filter((p) => !before.has(p)) as unknown as { isReady?: () => boolean }[];
  const until = performance.now() + timeoutMs;
  return new Promise((resolve) => {
    const check = () => {
      if (performance.now() > until || fresh.every((p) => p.isReady?.() ?? true)) resolve();
      else setTimeout(check, 16);
    };
    check();
  });
}
