/**
 * The whole seconds a long wait has lasted (a territory read, a feed downloaded, the validator's run), shown in place of
 * a bare spinner.
 */

import { useEffect, useMemo, useReducer } from "react";

/**
 * Since `since` (a time in ms), 0 without one. Counted by the very piece that shows it: a wait begun higher up hands its
 * beginning down, never its seconds, which would draw everything between the two again each time they change.
 */
export function useElapsedSince(since) {
  const [, tick] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (since == null) return undefined;
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [since]);
  return since == null ? 0 : Math.max(0, Math.floor((Date.now() - since) / 1000));
}

/** Since `active` turned true, 0 while it is not. */
export default function useElapsed(active) {
  return useElapsedSince(useMemo(() => (active ? Date.now() : null), [active]));
}
