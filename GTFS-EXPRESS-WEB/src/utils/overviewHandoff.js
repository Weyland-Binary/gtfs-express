/**
 * The overview's first reads, made by an opening before the reader shows: the screen then opens on its figures and
 * its map instead of their skeletons. Each answer is drawn once, by the screen of the same session, while fresh;
 * a read that fails or is still running at the ceiling is left to the screen, which reads it itself.
 */

import API_BASE_URL from "../config";
import * as sessions from "./sessionManager";

export const OVERVIEW_READS = Object.freeze({ statistics: "/statistics", shapes: "/all_shapes?simplify=1", audit: "/quality_audit" });
// Never longer than this before the reader shows: a slow read keeps its skeleton rather than hold the opening.
export const PREPARE_WITHIN_MS = 8000;
const KEEP_MS = 60_000;

const kept = new Map();
const keyOf = (sessionId, path) => `${sessionId} ${path}`;

/** Reads the overview of `sessionId` and keeps the answers; resolves once they are in, or at `withinMs`. */
export async function prepareOverview(sessionId, { withinMs = PREPARE_WITHIN_MS } = {}) {
  if (!sessionId) return;
  for (const [key, entry] of kept) if (Date.now() - entry.at > KEEP_MS) kept.delete(key);
  const controller = new AbortController();
  let timer = null;
  const ceiling = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve();
    }, withinMs);
  });
  const reads = Promise.all(
    Object.values(OVERVIEW_READS).map(async (path) => {
      try {
        const res = await sessions.fetchWithSession(`${API_BASE_URL}${path}`, { headers: { "X-Session-ID": sessionId }, signal: controller.signal });
        if (!res.ok) return;
        const text = await res.text();
        kept.set(keyOf(sessionId, path), { text, at: Date.now() });
      } catch {
        /* the screen reads it itself */
      }
    }),
  );
  try {
    await Promise.race([reads, ceiling]);
  } finally {
    clearTimeout(timer);
  }
}

// The session the reader shows: a kept answer is drawn only by its own session's screen.
const shownSession = () => {
  try {
    return sessions.getSessionId();
  } catch {
    return null;
  }
};

/** The answer an opening kept for `path` on the session shown (its text) while fresh, else null; read, never removed. */
export const keptOverview = (path) => {
  const sessionId = shownSession();
  const entry = sessionId ? kept.get(keyOf(sessionId, path)) : null;
  return entry && Date.now() - entry.at <= KEEP_MS ? entry.text : null;
};

/** The kept answer has been drawn: a later screen reads the network itself. */
export const dropOverview = (path) => {
  const sessionId = shownSession();
  if (sessionId) kept.delete(keyOf(sessionId, path));
};

/** A kept answer as JSON, or null. */
export const keptOverviewJson = (path) => {
  const text = keptOverview(path);
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

export const _internals = { reset: () => kept.clear(), kept };
