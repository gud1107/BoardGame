/**
 * 실시간 방의 방장 감시: 판정을 돌리는 기기가 사라졌는지, 누가 더 나중에 이어받았는지, 화면을 내려도 도는 타이머.
 *
 * 공벼락에서 만들고(2026-12-27) 한판 붙자!와 함께 쓴다. 다음 방장을 고르는 순서는 hostHeir.ts.
 */

/** 누가 판정을 돌리나: [몇 번째 승계인지, 그 사람 자리] */
export type Term = [number, number];

/** a가 b보다 나중에 이어받은 방장인가. 둘이 동시에 이어받았으면 앞자리가 이긴다 */
export function newerHost(a: Term | undefined, b: Term | undefined): boolean {
  const [an, as] = a ?? [0, 0];
  const [bn, bs] = b ?? [0, 0];
  return an !== bn ? an > bn : as < bs;
}

/** 방장이 나간 뒤 기다리는 시간 */
export const HOST_GRACE_MS = 3000;
/** 명단에는 있는데 스냅샷이 이만큼 안 오면 멈춘 방장으로 본다 (앱을 내린 휴대폰) */
export const HOST_SILENT_MS = 8000;

/**
 * 방장이 사라진 시각 (멀쩡하면 null).
 * 퇴장 알림과 스냅샷은 다른 길로 와서 마지막 스냅샷이 퇴장 알림보다 늦게 올 수 있다 —
 * 그때 퇴장 기록을 지우면 아무도 판을 이어받지 않는다. 그래서 지우지 않고 뒤로 미루기만 한다.
 */
export function hostGoneAt(leftAt: number | null, lastSnapAt: number, now: number, silentMs = HOST_SILENT_MS): number | null {
  if (leftAt !== null) return Math.max(leftAt, lastSnapAt);
  return now - lastSnapAt >= silentMs ? lastSnapAt + silentMs - HOST_GRACE_MS : null;
}

/** 탭을 내려도 느려지지 않는 반복 타이머 (워커의 타이머는 브라우저가 1초로 늦추지 않는다) */
export function startTicker(ms: number, fn: () => void): () => void {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: "text/javascript" }));
    const w = new Worker(url);
    let backup = 0;
    w.onmessage = fn;
    w.onerror = () => {
      w.terminate();
      backup ||= window.setInterval(fn, ms);
    };
    return () => {
      w.terminate();
      URL.revokeObjectURL(url);
      window.clearInterval(backup);
    };
  } catch {
    const id = window.setInterval(fn, ms);
    return () => window.clearInterval(id);
  }
}
