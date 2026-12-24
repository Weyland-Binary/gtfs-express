/**
 * What a transformation changed, row by row, as SQL that replays it (redo) or reverts it (undo). Operators never
 * write the person's feed: they transform a sandbox, and the engine commits the diff as ONE edit (one undo reverts
 * it). On a tracked sandbox (a byte copy, so rowids match) temporary triggers record the rowids written, so a change
 * to one line of a 1.7-million-row stop_times compares a few thousand rows, not the whole table.
 */

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const Database = require("better-sqlite3");

// Never the _edit_* bookkeeping.
const GTFS_TABLES = [
  "agency", "routes", "stops", "calendar", "calendar_dates", "trips", "stop_times", "shapes", "feed_info", "frequencies",
  "levels", "pathways", "transfers", "translations", "attributions", "fare_attributes", "fare_rules", "areas", "stop_areas",
  "networks", "route_networks", "fare_media", "rider_categories", "fare_products", "timeframes", "fare_leg_rules",
  "fare_leg_join_rules", "fare_transfer_rules", "booking_rules", "location_groups", "location_group_stops",
];
// What the working copy keeps of its source beyond the GTFS tables (db/sourceStore): compared and replayed with a change
// so a draft applied or a plan committed carries the rows loaded from aside, the extension values a renamed key took
// and the padded values a repair writes as they read, undone with it; never counted nor listed among the change's rows.
const SOURCE_TABLES = ["_source_extra_columns", "_source_extras", "_source_padded", "_source_aside"];

// Insert order respecting references (parents first); deletes run reversed.
const ORDER = ["agency", "networks", "routes", "route_networks", "levels", "stops", "areas", "stop_areas", "calendar", "calendar_dates", "shapes", "trips", "stop_times", "frequencies", "transfers", "pathways", "fare_attributes", "fare_rules", "fare_media", "rider_categories", "fare_products", "timeframes", "fare_leg_rules", "fare_leg_join_rules", "fare_transfer_rules", "booking_rules", "location_groups", "location_group_stops", "translations", "attributions", "feed_info"];

/**
 * An in-memory image cannot open a WAL database: the header's read/write versions (bytes 18-19) are set back to
 * rollback mode.
 */
const sandboxOf = (db) => {
  const image = db.serialize();
  if (image.length > 19 && (image[18] === 2 || image[19] === 2)) {
    image[18] = 1;
    image[19] = 1;
  }
  const copy = new Database(image);
  copy.pragma("foreign_keys = OFF");
  return copy;
};

// The copies kept in a file, removed with the process when a caller did not close its own.
const scratchFiles = new Set();
const removeScratch = (file) => {
  for (const f of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) {
    try {
      fs.rmSync(f, { force: true });
    } catch {
      /* held by a reader still leaving: the system's temp folder is swept in time */
    }
  }
  scratchFiles.delete(file);
};
process.once("exit", () => {
  for (const f of [...scratchFiles]) removeScratch(f);
});

/**
 * A copy of the feed in a file of its own, for a copy that is read and written many times: a reader out of process
 * opens the file where an in-memory copy is sent to it whole each time. `closeScratch` closes and removes it. A
 * temp folder that cannot hold the file (no room, no right) leaves the copy in memory: slower, never refused.
 */
const scratchOf = async (db) => {
  try {
    return await fileCopyOf(db);
  } catch (err) {
    console.warn("scratch copy kept in memory:", err.code || err.message);
    return sandboxOf(db);
  }
};
const fileCopyOf = async (db) => {
  const file = path.join(os.tmpdir(), `gtfs-scratch-${crypto.randomBytes(9).toString("hex")}.db`);
  scratchFiles.add(file);
  try {
    if (db.memory) fs.writeFileSync(file, db.serialize());
    else await db.backup(file);
    const copy = new Database(file);
    copy.pragma("foreign_keys = OFF");
    // Nothing of this copy outlives the process: its writes need not reach the disk before they are answered.
    copy.pragma("synchronous = OFF");
    return copy;
  } catch (err) {
    removeScratch(file);
    throw err;
  }
};
const closeScratch = (copy) => {
  if (!copy) return;
  const file = copy.name;
  if (copy.open) copy.close();
  if (file && scratchFiles.has(file)) removeScratch(file);
};

const BEFORE = "gx_before";

/**
 * A standing draft read where it lies, with the working copy it left attached beside it, in one read transaction: no
 * copy of the feed is held, and both stand as they were when the reading began. Null when either is not a file whose
 * writes are all committed; the caller then copies the draft (sandboxOf).
 */
const standingView = (db, draftDb) => {
  if (!db || !draftDb || db.memory || draftDb.memory || db.inTransaction || draftDb.inTransaction || !db.name || !draftDb.name) return null;
  let view = null;
  try {
    view = new Database(draftDb.name, { readonly: true, fileMustExist: true });
    view.prepare(`ATTACH DATABASE ? AS ${BEFORE}`).run(db.name);
    view.exec("BEGIN");
    // Both snapshots start here, before anything is compared.
    view.prepare("SELECT (SELECT COUNT(*) FROM main.sqlite_master) + (SELECT COUNT(*) FROM gx_before.sqlite_master) AS n").get();
    view._gxBefore = db;
    return view;
  } catch {
    if (view && view.open) view.close();
    return null;
  }
};

/**
 * On a standing view, the rowids of the rows of table `t` that one side holds and the other does not hold as they
 * are, found inside SQLite: { before, after }. The comparison is the storage's own (NULL is not ""), so it names every
 * row the row-by-row reading would call changed, and a few it calls the same. Null when a key column may hold a NULL
 * (two rows could then share a key) or when the two tables are not laid out alike: the table is then read whole.
 */
const differingRows = (view, t, columns, keyCols) => {
  try {
    const nullable = view.prepare(`PRAGMA table_info(${t})`).all().filter((c) => keyCols.includes(c.name) && !c.notnull).map((c) => c.name);
    if (nullable.length) {
      const holdsNull = `WHERE ${nullable.map((c) => `${c} IS NULL`).join(" OR ")} LIMIT 1`;
      if (view.prepare(`SELECT 1 FROM main.${t} ${holdsNull}`).get() || view.prepare(`SELECT 1 FROM ${BEFORE}.${t} ${holdsNull}`).get()) return null;
    }
    const held = [...keyCols.map((c) => `o.${c} = s.${c}`), ...columns.filter((c) => !keyCols.includes(c)).map((c) => `o.${c} IS s.${c}`)].join(" AND ");
    // A draft is a copy: most rows sit at the rowid they had, which is read first and in order; the key is only sought for the rest.
    const inPlace = `o.rowid = s.rowid AND ${columns.map((c) => `o.${c} IS s.${c}`).join(" AND ")}`;
    const alone = (self, other) => view.prepare(`SELECT s.rowid FROM ${self}.${t} s WHERE NOT EXISTS (SELECT 1 FROM ${other}.${t} o WHERE ${inPlace}) AND NOT EXISTS (SELECT 1 FROM ${other}.${t} o WHERE ${held}) ORDER BY s.rowid`).pluck().all();
    return { before: alone(BEFORE, "main"), after: alone("main", BEFORE) };
  } catch {
    return null;
  }
};

const trackChanges = (sandbox) => {
  // So that INSERT OR REPLACE records the row it replaces.
  sandbox.pragma("recursive_triggers = ON");
  // No uniqueness on purpose: the conflict policy of an outer UPSERT would
  // override the triggers' own; readers take DISTINCT rowids.
  sandbox.exec("CREATE TEMP TABLE IF NOT EXISTS _gx_changed (tbl TEXT NOT NULL, rid INTEGER NOT NULL)");
  sandbox.exec("CREATE INDEX IF NOT EXISTS temp._gx_changed_tbl ON _gx_changed (tbl, rid)");
  const tracked = [];
  for (const t of [...GTFS_TABLES, ...SOURCE_TABLES]) {
    const row = sandbox.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    if (!row || /WITHOUT\s+ROWID/i.test(row.sql || "")) continue;
    sandbox.exec(`
      CREATE TEMP TRIGGER IF NOT EXISTS _gx_${t}_i AFTER INSERT ON main.${t} BEGIN INSERT INTO _gx_changed VALUES ('${t}', NEW.rowid); END;
      CREATE TEMP TRIGGER IF NOT EXISTS _gx_${t}_u AFTER UPDATE ON main.${t} BEGIN INSERT INTO _gx_changed VALUES ('${t}', OLD.rowid); INSERT INTO _gx_changed VALUES ('${t}', NEW.rowid); END;
      CREATE TEMP TRIGGER IF NOT EXISTS _gx_${t}_d AFTER DELETE ON main.${t} BEGIN INSERT INTO _gx_changed VALUES ('${t}', OLD.rowid); END;`);
    tracked.push(t);
  }
  sandbox._gxTracked = new Set(tracked);
  return tracked;
};

/** The rows `from` recorded as written are recorded in `to`, a copy of it made since and tracked: `to` is compared as `from` is. */
const carryChanges = (from, to) => {
  const put = to.prepare("INSERT INTO temp._gx_changed (tbl, rid) VALUES (?, ?)");
  to.transaction(() => {
    for (const row of from.prepare("SELECT DISTINCT tbl, rid FROM temp._gx_changed").raw().iterate()) put.run(row[0], row[1]);
  })();
};

/** Before (in `db`, at the same rowids) and after; null when the table is not tracked. */
const writtenValues = (db, sandbox, table, column) => {
  if (!sandbox._gxTracked || !sandbox._gxTracked.has(table)) return null;
  const rids = sandbox.prepare("SELECT DISTINCT rid FROM temp._gx_changed WHERE tbl = ?").all(table).map((r) => r.rid);
  const out = new Set();
  for (const side of [db, sandbox]) {
    for (let i = 0; i < rids.length; i += 500) {
      const chunk = rids.slice(i, i + 500);
      for (const r of side.prepare(`SELECT ${column} AS v FROM ${table} WHERE rowid IN (${chunk.map(() => "?").join(", ")})`).iterate(...chunk)) out.add(r.v);
    }
  }
  return out;
};

const tableExists = (db, t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t));

const tableInfo = (db, t) => {
  const cols = db.prepare(`PRAGMA table_info(${t})`).all();
  const pk = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
  return { columns: cols.map((c) => c.name), pk };
};

// An INTEGER surrogate key means nothing across the two databases: rows are matched by their other columns.
const surrogate = (db, t, pk) => {
  if (pk.length !== 1) return false;
  const c = db.prepare(`PRAGMA table_info(${t})`).all().find((x) => x.name === pk[0]);
  return Boolean(c && /INT/i.test(c.type) && (pk[0] === "rowid" || pk[0] === "id"));
};

// A surrogate-keyed table's one UNIQUE constraint is its identity: matching by every column would read a changed row
// as one deleted and one inserted sharing the key, which the replay's INSERT then trips on.
const uniqueKeyOf = (db, t, pk) => {
  const unique = db.prepare(`PRAGMA index_list(${t})`).all().filter((i) => i.unique && i.origin === "u");
  if (unique.length !== 1) return null;
  const cols = db.prepare(`PRAGMA index_info(${unique[0].name})`).all().sort((a, b) => a.seqno - b.seqno).map((c) => c.name);
  return cols.length && !cols.some((c) => pk.includes(c)) ? cols : null;
};

const keyOf = (row, cols) => JSON.stringify(cols.map((c) => (row[c] === undefined ? null : row[c])));
const same = (a, b, cols) => cols.every((c) => (a[c] ?? null) === (b[c] ?? null) || String(a[c] ?? "") === String(b[c] ?? ""));

// Chunked: a statement takes a bounded number of parameters.
function* rowsAt(db, t, rids) {
  for (let i = 0; i < rids.length; i += 500) {
    const chunk = rids.slice(i, i + 500);
    yield* db.prepare(`SELECT * FROM ${t} WHERE rowid IN (${chunk.map(() => "?").join(", ")})`).iterate(...chunk);
  }
}

const diffTable = (before, after, t) => {
  if (!tableExists(before, t) || !tableExists(after, t)) return null;
  const { columns, pk } = tableInfo(before, t);
  const useSurrogate = surrogate(before, t, pk);
  const uniqueKey = useSurrogate ? uniqueKeyOf(before, t, pk) : null;
  const allCols = columns.filter((c) => !(useSurrogate && c === pk[0]));
  const keyCols = pk.length && !useSurrogate ? pk : uniqueKey || allCols;
  const valueCols = columns.filter((c) => !keyCols.includes(c) && !(useSurrogate && c === pk[0]));
  // SQLite's UNIQUE holds NULLs apart: a row whose unique key has one is matched by all its columns, as before.
  const rowKey = (r) => (uniqueKey && uniqueKey.some((c) => r[c] === null || r[c] === undefined) ? `*${keyOf(r, allCols)}` : keyOf(r, keyCols));
  let rids = null;
  if (after._gxTracked && after._gxTracked.has(t)) {
    rids = after.prepare("SELECT DISTINCT rid FROM temp._gx_changed WHERE tbl = ? ORDER BY rid").all(t).map((r) => r.rid);
    if (!rids.length) return null;
  }
  // A key that is the table's own and holds no NULL names one row a side: the rows both sides hold alike can be left
  // out before the reading, which then finds the same changes in the same order.
  const sides = !rids && after._gxBefore === before && pk.length && !useSurrogate ? differingRows(after, t, columns, pk) : null;
  if (sides && !sides.before.length && !sides.after.length) return null;
  const beforeRows = rids ? rowsAt(before, t, rids) : sides ? rowsAt(before, t, sides.before) : before.prepare(`SELECT * FROM ${t}`).iterate();
  const afterRows = () => (rids ? rowsAt(after, t, rids) : sides ? rowsAt(after, t, sides.after) : after.prepare(`SELECT * FROM ${t}`).iterate());
  const a = new Map();
  for (const r of beforeRows) {
    const k = rowKey(r);
    if (!a.has(k)) a.set(k, []);
    a.get(k).push(r);
  }
  const inserted = [];
  const updated = [];
  for (const r of afterRows()) {
    const k = rowKey(r);
    const list = a.get(k);
    if (!list || !list.length) {
      inserted.push(r);
      continue;
    }
    const old = list.shift();
    if (!same(old, r, valueCols)) updated.push({ before: old, after: r });
  }
  const deleted = [];
  for (const list of a.values()) deleted.push(...list);
  if (!inserted.length && !deleted.length && !updated.length) return null;
  return { columns: columns.filter((c) => !(useSurrogate && c === pk[0])), keyCols, surrogateKey: useSurrogate ? pk[0] : null, inserted, deleted, updated };
};

// The rows kept aside count by what they hold: a copy restored from a version names the same rows by other ids and lines.
const asideChanged = (d) => {
  if (!d) return false;
  const bag = new Map();
  const count = (r, n) => {
    const k = JSON.stringify([r.tbl, r.data]);
    bag.set(k, (bag.get(k) || 0) + n);
  };
  for (const r of d.deleted) count(r, 1);
  for (const r of d.inserted) count(r, -1);
  for (const u of d.updated) {
    count(u.before, 1);
    count(u.after, -1);
  }
  return [...bag.values()].some((n) => n !== 0);
};

/** On a tracked sandbox, every table written is compared, listed in `tables` or not. */
const computeChangeset = (before, after, tables = null) => {
  const out = {};
  const counts = { inserted: 0, deleted: 0, updated: 0 };
  let list = tables && tables.length ? tables.filter((x) => GTFS_TABLES.includes(x)) : GTFS_TABLES;
  if (after._gxTracked) {
    const written = after.prepare("SELECT DISTINCT tbl FROM temp._gx_changed").all().map((r) => r.tbl);
    list = [...new Set([...list.filter((t) => !after._gxTracked.has(t)), ...written])];
  }
  for (const t of list) {
    const d = diffTable(before, after, t);
    if (!d) continue;
    out[t] = d;
    counts.inserted += d.inserted.length;
    counts.deleted += d.deleted.length;
    counts.updated += d.updated.length;
  }
  const source = {};
  for (const t of SOURCE_TABLES) {
    const d = diffTable(before, after, t);
    if (d) source[t] = d;
  }
  // The rekeying triggers the change's copy holds, so the working copy keeps following its renamed keys.
  const keyed = ["_source_extras", "_source_padded"].filter((t) => tableExists(after, t));
  const triggers = Object.keys(source).length && keyed.length
    ? after.prepare(keyed.map((t) => `SELECT tbl FROM ${t}`).join(" UNION ")).all().map((r) => require("../db/sourceStore").rekeyTriggerSql(after, r.tbl)).filter(Boolean)
    : [];
  // A change of the rows kept aside alone (a duplicate the person removed), or of the values written as they read
  // alone, is a change: the export it gives differs.
  const empty = counts.inserted + counts.deleted + counts.updated === 0 && !asideChanged(source._source_aside) && !source._source_padded;
  return { tables: out, counts, empty, source, triggers };
};

const whereOf = (keyCols, row) => ({
  sql: keyCols.map((c) => (row[c] === null || row[c] === undefined ? `${c} IS NULL` : `${c} = ?`)).join(" AND "),
  params: keyCols.filter((c) => !(row[c] === null || row[c] === undefined)).map((c) => row[c]),
});
const insertOp = (t, cols, row) => ({ sql: `INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, params: cols.map((c) => (row[c] === undefined ? null : row[c])) });
// A surrogate-keyed row is deleted by all its columns (its id differs between copies).
const deleteOp = (t, d, row) => {
  const w = whereOf(d.surrogateKey ? d.columns : d.keyCols, row);
  return { sql: `DELETE FROM ${t} WHERE ${d.surrogateKey ? `rowid IN (SELECT rowid FROM ${t} WHERE ${w.sql} LIMIT 1)` : w.sql}`, params: w.params };
};
const updateOp = (t, d, from, to) => {
  const cols = d.columns.filter((c) => !d.keyCols.includes(c) && (from[c] ?? null) !== (to[c] ?? null));
  const w = whereOf(d.keyCols, from);
  return { sql: `UPDATE ${t} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE ${w.sql}`, params: [...cols.map((c) => (to[c] === undefined ? null : to[c])), ...w.params] };
};

/**
 * The change as statements: { redoOps, undoOps }. The operations of one table and shape share one SQL text, so that a
 * change of half a million rows costs its rows, not as many copies of their statement.
 */
const toOps = (changeset) => {
  const texts = new Map();
  const shared = (op) => {
    const known = texts.get(op.sql);
    if (known === undefined) texts.set(op.sql, op.sql);
    else op.sql = known;
    return op;
  };
  const redo = { del: [], upd: [], ins: [] };
  const undo = { del: [], upd: [], ins: [] };
  const tables = Object.keys(changeset.tables).sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y));
  for (const t of tables) {
    const d = changeset.tables[t];
    for (const r of d.deleted) {
      redo.del.push({ t, op: shared(deleteOp(t, d, r)) });
      undo.ins.push({ t, op: shared(insertOp(t, d.columns, r)) });
    }
    for (const { before, after } of d.updated) {
      redo.upd.push({ t, op: shared(updateOp(t, d, before, after)) });
      undo.upd.push({ t, op: shared(updateOp(t, d, after, before)) });
    }
    for (const r of d.inserted) {
      redo.ins.push({ t, op: shared(insertOp(t, d.columns, r)) });
      undo.del.push({ t, op: shared(deleteOp(t, d, r)) });
    }
  }
  // Inserts parents-first, updates, then deletes children-first: the working copy keeps foreign keys ON with ON
  // DELETE CASCADE, the sandbox ran without them, so a parent deleted before its children move (a line merged, a stop
  // renamed) would take them in a cascade the preview never showed.
  const byOrder = (desc) => (x, y) => (desc ? ORDER.indexOf(y.t) - ORDER.indexOf(x.t) : ORDER.indexOf(x.t) - ORDER.indexOf(y.t));
  const seq = (s) => [...s.ins.sort(byOrder(false)), ...s.upd, ...s.del.sort(byOrder(true))].map((x) => x.op).filter((op) => !/SET\s+WHERE/.test(op.sql));
  // The source tables after the GTFS rows, deletions first so a key moved within one is free when it is inserted.
  const sourceRedo = [];
  const sourceUndo = [];
  for (const [t, d] of Object.entries(changeset.source || {})) {
    for (const r of d.deleted) {
      sourceRedo.unshift(deleteOp(t, d, r));
      sourceUndo.push(insertOp(t, d.columns, r));
    }
    for (const { before, after } of d.updated) {
      sourceRedo.push(updateOp(t, d, before, after));
      sourceUndo.push(updateOp(t, d, after, before));
    }
    for (const r of d.inserted) {
      sourceRedo.push(insertOp(t, d.columns, r));
      sourceUndo.unshift(deleteOp(t, d, r));
    }
  }
  const valid = (op) => !/SET\s+WHERE/.test(op.sql);
  return {
    redoOps: [...seq(redo), ...sourceRedo.filter(valid), ...(changeset.triggers || []).map((sql) => ({ sql, params: [] }))],
    undoOps: [...seq(undo), ...sourceUndo.filter(valid)],
  };
};

const applyOps = (db, ops) => {
  const cache = new Map();
  for (const op of ops) {
    let stmt = cache.get(op.sql);
    if (!stmt) {
      stmt = db.prepare(op.sql);
      cache.set(op.sql, stmt);
    }
    stmt.run(op.params || []);
  }
};

const summarize = (changeset) => Object.fromEntries(Object.entries(changeset.tables).map(([t, d]) => [t, { inserted: d.inserted.length, deleted: d.deleted.length, updated: d.updated.length }]));

/**
 * A preview records the sandbox's counts, the commit compares the working copy's after the replay: a cascade or a
 * refused statement leaving the feed different from what was shown is seen before anything is kept (G6).
 */
const tableCounts = (db) => Object.fromEntries(GTFS_TABLES.filter((t) => tableExists(db, t)).map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n]));

const countDifferences = (previewed, written) => Object.keys(previewed || {}).filter((t) => written[t] !== previewed[t]).map((t) => ({ table: t, previewed: previewed[t], written: written[t] ?? null }));

module.exports = { sandboxOf, scratchOf, closeScratch, standingView, trackChanges, carryChanges, writtenValues, computeChangeset, toOps, applyOps, summarize, tableCounts, countDifferences, GTFS_TABLES, SOURCE_TABLES, _internals: { differingRows } };
