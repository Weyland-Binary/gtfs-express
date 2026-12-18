/**
 * A feed kept to the dates of one period, written on a copy: what a network delivers for that period alone. Each
 * service keeps its dates in the period; a trip whose service runs none goes with the rows that name it, then a line
 * left without a trip and a shape no trip draws; feed_info's dates become the period's. Nothing that runs in the period changes.
 */

"use strict";

const DOW = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MAX_DAYS = 800;

const dayOf = (ymd) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)));
const ymdOf = (d) => d.toISOString().slice(0, 10).replace(/-/g, "");
const tablesOf = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
const columnsOf = (db, table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);

/** The dates a service runs within [from, to], read from its calendar row and its exceptions. */
const datesOf = (cal, exceptions, from, to) => {
  const out = new Set();
  if (cal) {
    const start = String(cal.start_date) > from ? String(cal.start_date) : from;
    const end = String(cal.end_date) < to ? String(cal.end_date) : to;
    for (let d = dayOf(start), i = 0; ymdOf(d) <= end && i < MAX_DAYS; d.setUTCDate(d.getUTCDate() + 1), i += 1) {
      if (String(cal[DOW[d.getUTCDay()]]) === "1") out.add(ymdOf(d));
    }
  }
  for (const e of exceptions) {
    const d = String(e.date);
    if (d < from || d > to) continue;
    if (String(e.exception_type) === "1") out.add(d);
    else out.delete(d);
  }
  return out;
};

/** The services of `db`'s calendars that run on no date from `from` to `to`, with `days`, those one of them runs on. */
const servicesIn = (db, tables, { from, to }) => {
  const calendars = tables.has("calendar") ? db.prepare("SELECT * FROM calendar").all() : [];
  const exceptions = tables.has("calendar_dates") ? db.prepare("SELECT service_id, date, exception_type FROM calendar_dates").all() : [];
  const services = new Map();
  for (const c of calendars) services.set(String(c.service_id), { cal: c, ex: [] });
  for (const e of exceptions) {
    const id = String(e.service_id);
    if (!services.has(id)) services.set(id, { cal: null, ex: [] });
    services.get(id).ex.push(e);
  }
  const idle = new Set();
  const running = new Set();
  for (const [id, s] of services) {
    const dates = datesOf(s.cal, s.ex, from, to);
    dates.forEach((d) => running.add(d));
    if (!dates.size) idle.add(id);
  }
  return { idle, days: [...running].sort() };
};
const idleServices = (db, period) => servicesIn(db, new Set(tablesOf(db)), period).idle;

const count = (db, sql) => db.prepare(sql).get().n;
const changesOf = (db) => db.prepare("SELECT total_changes() AS n").get().n;

/**
 * Keeps `db` (a writable copy) to the dates from `from` to `to` (YYYYMMDD). Answers what went, the period's first
 * and last dates the feed runs and whether any row changed: { services, trips, routes, shapes, first, last, changed }.
 * A weekly calendar shortened, an exception dropped or a feed_info date set is a change though nothing went whole.
 */
const restrictToPeriod = (db, { from, to }) => {
  const tables = new Set(tablesOf(db));
  const out = { services: 0, trips: 0, routes: 0, shapes: 0, first: null, last: null, changed: false };
  const before = changesOf(db);
  // Deletes the rows of every other table whose `column` names a key `table` no longer holds.
  const dropDangling = (column, table, key) => {
    for (const t of tables) {
      if (t === table || !columnsOf(db, t).includes(column)) continue;
      db.prepare(`DELETE FROM "${t}" WHERE "${column}" IS NOT NULL AND "${column}" <> '' AND "${column}" NOT IN (SELECT "${key}" FROM "${table}" WHERE "${key}" IS NOT NULL)`).run();
    }
  };
  db.transaction(() => {
    const { idle: dead, days } = servicesIn(db, tables, { from, to });
    out.first = days[0] || null;
    out.last = days[days.length - 1] || null;
    out.services = dead.size;

    // Another table may name a service (a fare's hours, a booking rule's office days): its calendar row stays, without a
    // day, rather than leave it dangling.
    const timed = new Set();
    for (const t of tables) {
      if (t.startsWith("_") || ["trips", "calendar", "calendar_dates"].includes(t)) continue;
      for (const c of columnsOf(db, t).filter((name) => /(^|_)service_id$/.test(name))) for (const { id } of db.prepare(`SELECT DISTINCT "${c}" AS id FROM "${t}" WHERE "${c}" IS NOT NULL AND "${c}" <> ''`).all()) timed.add(String(id));
    }
    if (tables.has("calendar_dates")) db.prepare("DELETE FROM calendar_dates WHERE date < ? OR date > ?").run(from, to);
    if (tables.has("calendar")) {
      db.prepare("UPDATE calendar SET start_date = MAX(start_date, ?), end_date = MIN(end_date, ?) WHERE start_date < ? OR end_date > ?").run(from, to, from, to);
      const emptied = db.prepare("SELECT service_id FROM calendar WHERE start_date > end_date").all().map((r) => String(r.service_id));
      const noDay = db.prepare(`UPDATE calendar SET ${DOW.map((d) => `${d} = '0'`).join(", ")}, start_date = ?, end_date = ? WHERE service_id = ?`);
      const drop = db.prepare("DELETE FROM calendar WHERE service_id = ?");
      for (const id of emptied) (timed.has(id) ? noDay.run(from, from, id) : drop.run(id));
    }
    const del = tables.has("calendar_dates") ? db.prepare("DELETE FROM calendar_dates WHERE service_id = ?") : null;
    const dropCal = tables.has("calendar") ? db.prepare("DELETE FROM calendar WHERE service_id = ?") : null;
    for (const id of dead) {
      if (del) del.run(id);
      if (dropCal && !timed.has(id)) dropCal.run(id);
    }

    const tripsBefore = count(db, "SELECT COUNT(*) AS n FROM trips");
    const delTrips = db.prepare("DELETE FROM trips WHERE service_id = ?");
    for (const id of dead) delTrips.run(id);
    out.trips = tripsBefore - count(db, "SELECT COUNT(*) AS n FROM trips");
    // Millions of calls are only read again when a trip of theirs is gone.
    if (out.trips) for (const c of ["trip_id", "from_trip_id", "to_trip_id"]) dropDangling(c, "trips", "trip_id");

    const routesBefore = count(db, "SELECT COUNT(*) AS n FROM routes");
    db.prepare("DELETE FROM routes WHERE route_id NOT IN (SELECT route_id FROM trips WHERE route_id IS NOT NULL)").run();
    out.routes = routesBefore - count(db, "SELECT COUNT(*) AS n FROM routes");
    if (out.routes) for (const c of ["route_id", "from_route_id", "to_route_id"]) dropDangling(c, "routes", "route_id");

    if (tables.has("shapes")) {
      const shapesBefore = count(db, "SELECT COUNT(DISTINCT shape_id) AS n FROM shapes");
      db.prepare("DELETE FROM shapes WHERE shape_id NOT IN (SELECT shape_id FROM trips WHERE shape_id IS NOT NULL)").run();
      out.shapes = shapesBefore - count(db, "SELECT COUNT(DISTINCT shape_id) AS n FROM shapes");
    }
    if (tables.has("feed_info")) {
      // The feed is valid for the period it now holds: a date it gave is set to the period's, one it left empty stays so.
      db.prepare("UPDATE feed_info SET feed_start_date = ? WHERE feed_start_date IS NOT NULL AND feed_start_date <> '' AND feed_start_date <> ?").run(from, from);
      db.prepare("UPDATE feed_info SET feed_end_date = ? WHERE feed_end_date IS NOT NULL AND feed_end_date <> '' AND feed_end_date <> ?").run(to, to);
    }
  })();
  out.changed = changesOf(db) > before;
  return out;
};

module.exports = { restrictToPeriod, idleServices };
