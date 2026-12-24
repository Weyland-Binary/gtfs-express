/**
 * What the import said of a network's files when it opened: the files it could not read as UTF-8 and read as
 * Windows-1252, the UTF-8 files of which a few bytes alone were read so (`strays`, their number), and the files the door
 * rewrote on the person's ask (`doorRepairs`). Kept by working
 * copy for the tab, a reload included, so that the validation report's notices name them.
 */

const keyOf = (sessionId) => `gtfs:import-notes:${sessionId}`;

/** Keeps what an opening's answer says (the `meta` of an upload or of a published feed's opening) for its session. */
export const noteImport = (sessionId, meta) => {
  if (!sessionId) return;
  const files = (Array.isArray(meta?.encodingFallbacks) ? meta.encodingFallbacks : []).filter((f) => f && typeof f.fileName === "string").map((f) => ({ fileName: f.fileName, encoding: String(f.encoding || ""), ...(Number.isInteger(f.strays) && f.strays > 0 ? { strays: f.strays } : {}) }));
  const repaired = (Array.isArray(meta?.doorRepairs) ? meta.doorRepairs : []).filter((r) => r && typeof r.file === "string" && Array.isArray(r.causes));
  try {
    if (files.length > 0 || repaired.length > 0) sessionStorage.setItem(keyOf(sessionId), JSON.stringify({ encodingFallbacks: files, doorRepairs: repaired }));
    else sessionStorage.removeItem(keyOf(sessionId));
  } catch {
    // Storage refused (private mode, quota): the notice is not shown.
  }
};

/** The files the door rewrote at that working copy's opening, on the person's ask: [{ file, causes, … }], [] when none. */
export const doorRepairsOf = (sessionId) => {
  if (!sessionId) return [];
  try {
    const files = JSON.parse(sessionStorage.getItem(keyOf(sessionId)) || "null")?.doorRepairs;
    return Array.isArray(files) ? files : [];
  } catch {
    return [];
  }
};

/** The files of that working copy not read as UTF-8 whole: [{ fileName, encoding, strays? }], [] when none. */
export const encodingFallbacksOf = (sessionId) => {
  if (!sessionId) return [];
  try {
    const files = JSON.parse(sessionStorage.getItem(keyOf(sessionId)) || "null")?.encodingFallbacks;
    return Array.isArray(files) ? files : [];
  } catch {
    return [];
  }
};
