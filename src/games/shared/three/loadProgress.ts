import { createContext, useContext, useEffect } from "react";

/**
 * Real progress for a 3D table's opening (2026-12-20 "체감 렉" pass): every character model that
 * starts loading registers here and reports when it is in the scene (or failed). The table's
 * opening overlay shows these counts as steps, the way an elevator shows its floor — never a
 * timed bar that pretends.
 */
export interface LoadSnapshot {
  /** Character models that started loading. */
  total: number;
  /** …of which are in the scene (or gave up — a failed seat stays empty, it isn't waited on). */
  done: number;
}

export interface LoadTracker {
  begin(): () => void;
  subscribe(cb: () => void): () => void;
  get(): LoadSnapshot;
}

export function createLoadTracker(): LoadTracker {
  let snap: LoadSnapshot = { total: 0, done: 0 };
  const subs = new Set<() => void>();
  const emit = (next: LoadSnapshot) => {
    snap = next;
    subs.forEach((cb) => cb());
  };
  return {
    begin() {
      emit({ total: snap.total + 1, done: snap.done });
      let ended = false;
      return () => {
        if (ended) return;
        ended = true;
        emit({ total: snap.total, done: snap.done + 1 });
      };
    },
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    get: () => snap,
  };
}

export const LoadTrackerContext = createContext<LoadTracker | null>(null);

/**
 * Counts one load toward the surrounding table's opening while `loading` is true. Outside a
 * tracked table (standing rigs in other games) it does nothing.
 */
export function useTrackLoad(loading: boolean) {
  const tracker = useContext(LoadTrackerContext);
  useEffect(() => {
    if (!tracker || !loading) return;
    return tracker.begin();
  }, [tracker, loading]);
}
