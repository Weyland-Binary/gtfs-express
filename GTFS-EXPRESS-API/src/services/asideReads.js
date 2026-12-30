/**
 * The rows the import kept aside (a key missing, a duplicate key with other values) and the columns a file holds
 * without a name, as anyone reads them: GET /edit/aside lists them, GET /edit/aside/:id reads one with the rows that go
 * with it, GET /edit/aside/duplicates groups the duplicates by what they belong to (a trip's calls, a shape's points).
 * Settling them is an edit (services/edit/asideService).
 */

"use strict";

const { validateSessionId, refuseInvalidSession, refuseSessionNotFound } = require("./sessionManager");
const { readDbFor } = require("./transform/previewLens");
const { refusal } = require("./refusal");
const { TABLE_MAP } = require("./db/feedImport");
const { KEY_COLUMNS } = require("../utils/importPolicy");
const { hasSourceTables, keyColumnsOf, keyExprOf, extraColumnsOf, namelessColumnsOf } = require("./db/sourceStore");

const LIST_MAX = 500;
const GROUPS_MAX = 200;
const entryOf = (table) => TABLE_MAP.find((e) => e.table === table) || null;
const parse = (r) => ({ id: r.id, table: r.tbl, file: `${r.tbl}.txt`, line: r.line, row: JSON.parse(r.data), reasons: JSON.parse(r.reasons), grp: r.grp });

/**
 * The columns that name a row of the table among the ones a file writes: its primary key, else its one unique key
 * (route_networks, fare_products); none for a table held by its rowid alone, whose duplicates the import loads.
 */
const naturalKeyOf = (db, entry, table) => {
  const pk = keyColumnsOf(db, table);
  if (pk[0] !== "rowid") return pk.every((c) => entry.columns.includes(c)) ? pk : [];
  const uniques = db
    .prepare(`PRAGMA index_list(${table})`)
    .all()
    .filter((i) => i.unique && i.origin !== "pk")
    .map((i) => db.prepare(`PRAGMA index_info(${i.name})`).all().sort((a, b) => a.seqno - b.seqno).map((c) => c.name));
  return uniques.length === 1 && uniques[0].every((c) => entry.columns.includes(c)) ? uniques[0] : [];
};

const sessionDb = (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId || !validateSessionId(sessionId)) return refuseInvalidSession(res) && null;
  const db = readDbFor(req, res, sessionId);
  if (db === false) return null;
  if (!db) return refuseSessionNotFound(res) && null;
  return db;
};

/** The values a table stores for a row as read: its spec columns coerced as the import coerces them. */
const storedValues = (entry, row) => {
  const coerced = entry.coerce ? entry.coerce(row) : row;
  return entry.columns.map((c) => {
    const v = coerced[c];
    return v === undefined || v === "" ? null : v;
  });
};

/** Reads what the loaded row named by `keys` holds under the columns its file adds to the specification. */
const keptStatement = (db, table, keys) =>
  db.prepare(`SELECT e.data FROM ${table} t JOIN _source_extras e ON e.tbl = ? AND e.row_key = ${keyExprOf(db, table, "t.")} WHERE ${keys.map((k) => `t.${k} IS ?`).join(" AND ")} LIMIT 1`);
/** Those values by column, "" where the row holds none. */
const keptValues = (statement, table, keyValues, extension) => {
  const row = statement.get(table, ...keyValues);
  const values = row ? JSON.parse(row.data) : [];
  return Object.fromEntries(extension.map((name, i) => [name, values[i] == null ? "" : String(values[i])]));
};

// A duplicate whose key a loaded row still holds: only the person's decision settles it, and while it stays aside every
// export writes the key twice (duplicate_key), whatever the network shows.
const isDuplicate = (a) => a.reasons.some((r) => r.kind === "duplicate_key");

/**
 * The duplicates kept aside whose key a loaded row holds, each with that row: [{ ...aside, entry, keys, loaded,
 * extension, kept }], `kept` what the loaded row holds under the columns its file adds to the specification
 * (`extension`): a copy may differ from it there alone.
 */
const duplicatesOf = (db) => {
  const held = new Map();
  const out = [];
  for (const a of db.prepare("SELECT * FROM _source_aside WHERE reasons LIKE '%duplicate_key%' ORDER BY id").all().map(parse)) {
    const entry = entryOf(a.table);
    if (!entry || !isDuplicate(a)) continue;
    if (!held.has(a.table)) {
      const keys = naturalKeyOf(db, entry, a.table);
      const extension = keys.length ? extraColumnsOf(db, a.table) : [];
      held.set(a.table, keys.length ? { keys, extension, stmt: db.prepare(`SELECT * FROM ${a.table} WHERE ${keys.map((k) => `${k} IS ?`).join(" AND ")} LIMIT 1`), kept: extension.length ? keptStatement(db, a.table, keys) : null } : null);
    }
    const h = held.get(a.table);
    if (!h) continue;
    const values = storedValues(entry, a.row);
    const keyValues = h.keys.map((k) => values[entry.columns.indexOf(k)]);
    const loaded = h.stmt.get(keyValues);
    if (loaded) out.push({ ...a, entry, keys: h.keys, loaded, extension: h.extension, kept: h.kept ? keptValues(h.kept, a.table, keyValues, h.extension) : {} });
  }
  return out;
};

const listAside = (req, res, next) => {
  const db = sessionDb(req, res);
  if (!db) return undefined;
  try {
    if (!hasSourceTables(db)) return res.json({ rows: [], total: 0, tables: {}, duplicates: 0, nameless: {} });
    const total = db.prepare("SELECT COUNT(*) AS n FROM _source_aside").get().n;
    const tables = Object.fromEntries(db.prepare("SELECT tbl, COUNT(*) AS n FROM _source_aside GROUP BY tbl").all().map((r) => [r.tbl, r.n]));
    const duplicates = total ? duplicatesOf(db).length : 0;
    const nameless = namelessColumnsOf(db);
    if (req.query.summary) return res.json({ total, tables, duplicates, nameless });
    const rows = db.prepare("SELECT * FROM _source_aside ORDER BY id LIMIT ?").all(LIST_MAX).map(parse);
    return res.json({ rows, total, tables, duplicates, nameless });
  } catch (err) {
    return next(err);
  }
};

// What a duplicate belongs to: a trip's calls, a shape's points, a service's dates are one thing written twice.
const GROUP_BY = Object.freeze({ stop_times: ["trip_id"], shapes: ["shape_id"], frequencies: ["trip_id"], calendar_dates: ["service_id"], location_group_stops: ["location_group_id"] });
const shown = (v) => (v === null || v === undefined ? "" : String(v));

/** A trip's calls in sequence order, as the network holds them and as the copy aside reads. */
const callsOf = (rows) => {
  const sorted = [...rows].sort((x, y) => Number(x.stop_sequence) - Number(y.stop_sequence));
  const first = sorted[0] || {};
  const last = sorted[sorted.length - 1] || {};
  return { calls: sorted.length, first: shown(first.departure_time || first.arrival_time), last: shown(last.arrival_time || last.departure_time) };
};

const duplicateGroups = (req, res, next) => {
  const db = sessionDb(req, res);
  if (!db) return undefined;
  try {
    if (!hasSourceTables(db)) return res.json({ groups: [], total: 0, rows: 0 });
    const items = duplicatesOf(db);
    const groups = new Map();
    for (const a of items) {
      const by = GROUP_BY[a.table] || a.keys;
      const values = storedValues(a.entry, a.row);
      const key = Object.fromEntries(by.map((c) => [c, shown(values[a.entry.columns.indexOf(c)])]));
      const id = `${a.table}\u0000${JSON.stringify(key)}`;
      if (!groups.has(id)) groups.set(id, { table: a.table, file: a.file, key, ids: [], rows: [] });
      const group = groups.get(id);
      group.ids.push(a.id);
      const differing = [
        ...a.entry.columns
          .filter((c) => !a.keys.includes(c) && shown(values[a.entry.columns.indexOf(c)]) !== shown(a.loaded[c]))
          .map((c) => ({ column: c, shown: shown(a.loaded[c]), copy: shown(values[a.entry.columns.indexOf(c)]) })),
        ...a.extension.filter((c) => shown(a.row[c]) !== a.kept[c]).map((c) => ({ column: c, shown: a.kept[c], copy: shown(a.row[c]) })),
      ];
      group.rows.push({ id: a.id, line: a.line, key: Object.fromEntries(a.keys.map((c) => [c, shown(a.loaded[c])])), differing });
    }
    const out = [...groups.values()].slice(0, GROUPS_MAX).map((g) => {
      if (g.table !== "stop_times") return g;
      // The trip as the network shows it beside its copy: both read in their own order.
      const loaded = db.prepare("SELECT stop_sequence, arrival_time, departure_time FROM stop_times WHERE trip_id = ?").all(g.key.trip_id);
      const copy = items.filter((a) => g.ids.includes(a.id)).map((a) => a.row);
      return { ...g, shown: callsOf(loaded), copy: callsOf(copy) };
    });
    return res.json({ groups: out, total: groups.size, rows: items.length });
  } catch (err) {
    return next(err);
  }
};

const getAside = (req, res, next) => {
  const db = sessionDb(req, res);
  if (!db) return undefined;
  try {
    const id = Number(req.params.id);
    const row = hasSourceTables(db) && Number.isInteger(id) ? db.prepare("SELECT * FROM _source_aside WHERE id = ?").get(id) : null;
    if (!row) return next(refusal(404, "ASIDE_ROW_NOT_FOUND", "This row is no longer kept aside."));
    const a = parse(row);
    const entry = entryOf(a.table);
    const group = a.grp ? db.prepare("SELECT * FROM _source_aside WHERE grp = ? AND id <> ? ORDER BY id").all(a.grp, a.id).map(parse) : [];
    // A duplicate shows the version loaded under its key, so the person sees what a swap would replace: its values
    // under the columns the file adds to the specification with it.
    const extension = extraColumnsOf(db, a.table);
    let loaded = null;
    if (entry && isDuplicate(a)) {
      const keys = naturalKeyOf(db, entry, a.table);
      if (keys.length) {
        const values = storedValues(entry, a.row);
        const keyValues = keys.map((k) => values[entry.columns.indexOf(k)]);
        loaded = db.prepare(`SELECT * FROM ${a.table} WHERE ${keys.map((k) => `${k} IS ?`).join(" AND ")}`).get(keyValues) || null;
        if (loaded && extension.length) loaded = { ...loaded, ...keptValues(keptStatement(db, a.table, keys), a.table, keyValues, extension) };
      }
    }
    return res.json({ ...a, columns: [...(entry ? entry.columns : []), ...extension], keys: KEY_COLUMNS[a.table] || [], group, loaded });
  } catch (err) {
    return next(err);
  }
};

module.exports = { listAside, getAside, duplicateGroups, entryOf, parse, naturalKeyOf, storedValues, duplicatesOf };
