/** The SQLite handle of each session's working copy (`uploads/<session>/gtfs.db`), open while the session lives. */

// Session ids never in clear in a log line (utils/sessionTag).
const { sessionTag } = require("../../utils/sessionTag");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");
const { GTFS_UPLOAD_DIR } = require("../../config");
const { applySchema } = require("./schema");

const DB_FILENAME = "gtfs.db";
// The database a large feed's stop times are loaded into while the first one is read: a copy of it, which takes its
// place once they are in (services/timetablesLoading).
const NEXT_DB_FILENAME = "gtfs.next.db";
// The network a draft's period starts from (transform/draftBase), kept beside the draft and only ever read.
const BASE_DB_FILENAME = "_base.db";
const BUSY_TIMEOUT_MS = 100;

const handles = new Map();

// Edit mode is a permission flag apart from the handle: the database opens at upload so reading works at
// once, while POST /edit/enter (behind the licence under the paid offer) turns editing on.
const editModeFlags = new Map();

const dbPathFor = (sessionId) =>
  path.join(GTFS_UPLOAD_DIR, sessionId, DB_FILENAME);

const nextDbPathFor = (sessionId) => path.join(path.dirname(dbPathFor(sessionId)), NEXT_DB_FILENAME);

const hasEditDb = (sessionId) => handles.has(sessionId);

// Process-local so every mutation reads it cheaply; after a restart requireEditMode recovers it from
// `_project_meta.edit_mode_active`.
const isEditMode = (sessionId) => editModeFlags.get(sessionId) === true;
const setEditMode = (sessionId, enabled) => {
  if (enabled) editModeFlags.set(sessionId, true);
  else editModeFlags.delete(sessionId);
};
const clearEditMode = (sessionId) => editModeFlags.delete(sessionId);

/** Whether the session's gtfs.db exists on disk, open or not (recovery after a restart). */
// A database whose import has not answered yet (or never will, after a restart) is not a working copy, unless this
// process holds it as a network read while its stop times load.
const hasEditDbOnDisk = (sessionId) => {
  try {
    if (!fs.existsSync(dbPathFor(sessionId))) return false;
    return !fs.existsSync(path.join(path.dirname(dbPathFor(sessionId)), "_importing")) || require("../timetablesLoading").isLoading(sessionId);
  } catch {
    return false;
  }
};

/** Opens (or creates, with the schema) the session's database; the caller fills a freshly created one. */
const openEditDb = (sessionId) => {
  if (handles.has(sessionId)) {
    return { db: handles.get(sessionId), freshlyCreated: false };
  }
  const file = dbPathFor(sessionId);
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) {
    throw new Error(`Session directory does not exist: ${sessionId}`);
  }
  const freshlyCreated = !fs.existsSync(file);
  const db = new Database(file);
  db.pragma("foreign_keys = ON");
  // A wait for another process's write lock (WAL: one writer) holds the API's one thread: the children that take it
  // stand in db/writeGate, which refuses a write before it starts, so only a lock nobody announced is waited for, briefly.
  db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  applySchema(db);
  handles.set(sessionId, db);
  return { db, freshlyCreated };
};

const getEditDb = (sessionId) => {
  const entry = handles.get(sessionId);
  if (!entry) {
    throw new Error(
      `No edit session active for ${sessionId}. Call POST /gtfs/edit/enter first.`,
    );
  }
  return entry;
};

// What is kept of a working copy leaves when its handle closes, whoever closes it: fn(db).
const closing = new Set();
const onClose = (fn) => closing.add(fn);

/**
 * `removeFile: true` tears the session down (the file and the edit-mode flag); `removeFile: false` only
 * releases the SQLite lock (Windows) and keeps the edit state, so `ensureDbHandle` can reopen it.
 */
const closeEditDb = (sessionId, { removeFile = true } = {}) => {
  for (const id of [sessionId, baseIdOf(sessionId)]) {
    const db = handles.get(id);
    if (!db) continue;
    try {
      db.close();
    } catch (err) {
      console.warn(`Error closing DB for ${sessionTag(sessionId)}:`, err.message);
    }
    handles.delete(id);
    for (const fn of closing) fn(db);
  }
  if (removeFile) {
    editModeFlags.delete(sessionId);
    const file = dbPathFor(sessionId);
    // The database file and its WAL/SHM sidecars.
    for (const suffix of ["", "-wal", "-shm"]) {
      const p = file + suffix;
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch (err) {
          console.warn(`Could not delete ${p}:`, err.message);
        }
      }
    }
  }
};

const closeAll = () => {
  for (const sessionId of [...handles.keys()]) {
    closeEditDb(sessionId, { removeFile: false });
  }
  editModeFlags.clear();
};

const SIDECARS = ["", "-wal", "-shm"];
/**
 * Another database, `file`, takes the place of a session's own, whole; the one it replaces is kept as `keepAs`, or
 * removed. The session's handle is closed first: a request that still read through it is answered as any that meets a
 * network being written (db/writeGate isBusy). Nothing moved when one of the files cannot be, and the session is never
 * without a database: the one replaced takes its second name before the other takes the first.
 */
const replaceDb = (sessionId, file, { keepAs = null } = {}) => {
  // Its journal written in it, its file says everything; where another process still reads it, the journal moves with it.
  const held = handles.get(sessionId);
  const whole = !held || !held.pragma("wal_checkpoint(TRUNCATE)")[0]?.busy;
  closeEditDb(sessionId, { removeFile: false });
  const own = dbPathFor(sessionId);
  const old = keepAs || `${own}.old`;
  const done = [];
  const move = (from, to) => {
    if (!fs.existsSync(from)) return;
    fs.renameSync(from, to);
    done.push(() => fs.renameSync(to, from));
  };
  const linked = () => {
    try {
      fs.linkSync(own, old);
    } catch {
      return false; // a volume without hard links
    }
    done.push(() => (fs.existsSync(own) ? fs.rmSync(old, { force: true }) : fs.renameSync(old, own)));
    for (const end of SIDECARS.slice(1)) fs.rmSync(own + end, { force: true });
    return true;
  };
  for (const end of SIDECARS) fs.rmSync(old + end, { force: true });
  try {
    if (!whole || !linked()) for (const end of SIDECARS) move(own + end, old + end);
    for (const end of SIDECARS) move(file + end, own + end);
  } catch (err) {
    for (const back of done.reverse()) back();
    throw err;
  }
  if (!keepAs) for (const end of SIDECARS) fs.rmSync(old + end, { force: true });
  require("../sessionManager").dropReadCaches(sessionId);
};

/** The name a draft's base is read under, as a session's own database is under its id. */
const baseIdOf = (sessionId) => `${sessionId}:base`;
const basePathFor = (sessionId) => path.join(path.dirname(dbPathFor(sessionId)), BASE_DB_FILENAME);
/** The base of a draft's period, read only; null without one. */
const ensureBaseHandle = (sessionId) => {
  const id = baseIdOf(sessionId);
  if (handles.has(id)) return handles.get(id);
  if (!fs.existsSync(basePathFor(sessionId))) return null;
  const db = new Database(basePathFor(sessionId), { readonly: true });
  handles.set(id, db);
  return db;
};

/** The session's handle, reopened from disk after a restart or a release; null without a gtfs.db. */
const ensureDbHandle = (sessionId) => {
  if (handles.has(sessionId)) return handles.get(sessionId);
  if (!hasEditDbOnDisk(sessionId)) return null;
  try {
    return openEditDb(sessionId).db;
  } catch (err) {
    console.warn(`Could not reopen edit DB for ${sessionTag(sessionId)}:`, err.message);
    return null;
  }
};

// Only 'exit' here: app.js handles SIGINT/SIGTERM so the HTTP server drains in-flight requests first.
process.on("exit", closeAll);

module.exports = {
  openEditDb,
  closeAll,
  getEditDb,
  closeEditDb,
  onClose,
  hasEditDb,
  hasEditDbOnDisk,
  ensureDbHandle,
  dbPathFor,
  nextDbPathFor,
  replaceDb,
  baseIdOf,
  basePathFor,
  ensureBaseHandle,
  isEditMode,
  setEditMode,
  clearEditMode,
};
