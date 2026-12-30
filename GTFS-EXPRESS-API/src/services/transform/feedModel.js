/**
 * A GTFS feed read from the session's SQLite tables with all the measures need: every
 * trip's real stop sequence and times, the patterns (distinct stop sequences) per route and
 * direction, the real service days (calendar + calendar_dates), frequencies.txt expanded
 * into departures, and a representative date per weekday (its most typical service day,
 * avoiding holidays and one-off exceptions). Deterministic and read-only.
 */

"use strict";

const { rowReader } = require("./tableRows");
const room = require("./modelRoom");
const { drain } = require("./slices");

const DOW = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_COLS = { mon: "monday", tue: "tuesday", wed: "wednesday", thu: "thursday", fri: "friday", sat: "saturday", sun: "sunday" };
const MAX_DAYS = 800;
// A date is part of the timetable's own period when it runs a quarter of the fullest date's departures. Measured on
// the public feeds: the stretches a calendar adds past its timetable run 2 to 18 % of the fullest date, the lowest
// season of a real timetable 39 % or more.
const OWN_PERIOD_SHARE = 0.25;
const { parseFeedTime, formatTime, fillUntimed } = require("../../utils/time");
const { modeOfRouteType } = require("../../utils/routeMode");
const { mostStarts, runsOf, startsByWindow, ROOM } = require("../../utils/headways");

// What a reader keeps of a departure beside its calls, in calls.
const KEPT_A_START = 10;

const timeToSec = parseFeedTime;
const secToTime = (v) => formatTime(v);
const ymdToDate = (ymd) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)));
const dateToYmd = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
// A day's weekday and its next day, kept: every reader of a calendar walks the same few hundred days millions of times.
const DAYS_KEPT = 50000;
const dows = new Map();
const nextDays = new Map();
const kept = (cache, key, make) => {
  let v = cache.get(key);
  if (v === undefined) {
    if (cache.size >= DAYS_KEPT) cache.clear();
    v = make(key);
    cache.set(key, v);
  }
  return v;
};
const dowOf = (ymd) => kept(dows, ymd, (d) => DOW[ymdToDate(d).getUTCDay()]);
const shift = (ymd, n) => {
  const d = ymdToDate(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return dateToYmd(d);
};
const addDays = (ymd, n) => (n === 1 ? kept(nextDays, ymd, (d) => shift(d, 1)) : shift(ymd, n));
const isYmd = (v) => /^\d{8}$/.test(String(v || ""));
// A parent_station of blanks is none: some valid feeds write a space for an empty field.
const parentOf = (raw) => String(raw ?? "").trim() || null;
const writesDirection = (v) => v !== null && v !== undefined && v !== "";
const safeAll = (db, sql) => {
  try {
    return db.prepare(sql).all();
  } catch {
    return [];
  }
};
// A table's rows in their own order, none when the feed has no such table, a page at a time: a table of millions of
// rows is never held whole beside the model, the heap is looked at as it is read, and no statement stays open where
// the build pauses (readCalls).
function* eachRow(db, table, columns, fn) {
  let page;
  try {
    page = db.prepare(`SELECT rowid AS _row, ${columns} FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ${SLICE.page}`);
  } catch {
    return;
  }
  for (let after = Number.MIN_SAFE_INTEGER; ; ) {
    const rows = page.all(after);
    for (const row of rows) fn(row);
    if (rows.length < SLICE.page) return;
    after = rows[rows.length - 1]._row;
    room.check();
    yield;
  }
}

/**
 * A feed without direction_id puts every trip of a line in direction 0. For a line whose trips all lack it, the
 * trips running the line's usual sequence backwards (its places read against the sequence most trips run) are its
 * direction 1; a line that writes it for some trips means what it wrote for the others. A trip may bring its
 * sequence's `key`, the same for the same stops (a line's trips read apart share one per sequence).
 */
const inferDirections = (trips, stops) => {
  const byRoute = new Map();
  const written = new Set();
  for (const t of trips.values()) {
    if (!t.direction_inferred) {
      written.add(t.route_id);
      continue;
    }
    if (!byRoute.has(t.route_id)) byRoute.set(t.route_id, []);
    byRoute.get(t.route_id).push(t);
  }
  const placeOf = (sid) => stops.get(sid)?.parent || sid;
  for (const [routeId, list] of byRoute) {
    if (written.has(routeId)) {
      for (const t of list) delete t.direction_inferred;
      continue;
    }
    const keys = list.map((t) => t.key ?? t.stops.join(">"));
    const counts = new Map();
    for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
    const mainKey = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const index = new Map();
    list[keys.indexOf(mainKey)].stops.map(placeOf).forEach((p, i) => index.has(p) || index.set(p, i));
    const orientation = new Map();
    for (const [n, t] of list.entries()) {
      const key = keys[n];
      if (!orientation.has(key)) {
        const idx = t.stops.map((s) => index.get(placeOf(s))).filter((i) => i !== undefined);
        let forward = 0;
        let backward = 0;
        for (let i = 1; i < idx.length; i++) {
          if (idx[i] > idx[i - 1]) forward += 1;
          else if (idx[i] < idx[i - 1]) backward += 1;
        }
        orientation.set(key, backward > forward ? "1" : "0");
      }
      t.direction_id = orientation.get(key);
    }
  }
};

// A build may pause after this many stop_times read, rows of another table, or trips finished: a few tens of
// milliseconds of work each.
const SLICE = { rows: 20000, page: 5000, trips: 5000 };
const CALL_COLUMNS = "trip_id, stop_id, stop_sequence, arrival_time, departure_time, shape_dist_traveled, timepoint, pickup_type, drop_off_type";

// A pickup or drop-off type as GTFS writes it ("2"), whatever a feed wrote (2, "2.0", empty = regular).
const accessCode = (x) => {
  if (x === "0" || x === null || x === undefined || x === "") return "0";
  return /^\d+(?:\.0+)?$/.test(String(x)) ? String(parseInt(x, 10)) : String(x);
};

/** The calls of `rows` (stop_times as arrays in CALL_COLUMNS' order, each trip's in sequence) onto their trips. */
const addCalls = (rows, trips, stops) => {
  let tripId = null;
  let t = null;
  for (const r of rows) {
    if (r[0] !== tripId) {
      tripId = r[0];
      t = trips.get(tripId);
    }
    if (!t) continue;
    // The stop's own id string, shared by every call at it: read as it comes, each row would hold a copy.
    const stop = stops.get(r[1]);
    t.stops.push(stop ? stop.id : r[1]);
    t.arr.push(timeToSec(r[3]));
    t.dep.push(timeToSec(r[4]));
    t.dist.push(r[5] === null || r[5] === "" ? null : Number(r[5]));
    t.timepoint.push(r[6] ?? null);
    // Non-regular calls (on demand, no pickup, no drop-off), kept sparse as [index, pickup_type, drop_off_type].
    const pk = accessCode(r[7]);
    const dk = accessCode(r[8]);
    if (pk !== "0" || dk !== "0") (t.flex || (t.flex = [])).push([t.stops.length - 1, pk, dk]);
  }
};

/**
 * The stop_times of every trip but the `shared` ones, read in key order by slices of SLICE.rows: no statement stays
 * open between two slices, so the session's own writes are never refused while a build is paused.
 */
function* readCalls(db, trips, stops, shared) {
  if (shared.size) {
    const ids = [...trips.keys()].filter((id) => !shared.has(id));
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      addCalls(db.prepare(`SELECT ${CALL_COLUMNS} FROM stop_times WHERE trip_id IN (${chunk.map(() => "?").join(", ")}) ORDER BY trip_id, stop_sequence`).raw().all(...chunk), trips, stops);
      yield;
    }
    return;
  }
  const size = SLICE.rows;
  let rows = db.prepare(`SELECT ${CALL_COLUMNS} FROM stop_times ORDER BY trip_id, stop_sequence LIMIT ${size}`).raw().all();
  const after = db.prepare(`SELECT ${CALL_COLUMNS} FROM stop_times WHERE (trip_id, stop_sequence) > (?, ?) ORDER BY trip_id, stop_sequence LIMIT ${size}`).raw();
  for (;;) {
    addCalls(rows, trips, stops);
    if (rows.length < size) return;
    const last = rows[rows.length - 1];
    yield;
    rows = after.all(last[0], last[2]);
  }
}

/** A trip's times once its calls are read: GTFS allows empty times between timepoints. */
const finishTrip = (t) => {
  const n = t.stops.length;
  for (let i = 0; i < n; i++) {
    if (t.arr[i] == null && t.dep[i] != null) t.arr[i] = t.dep[i];
    if (t.dep[i] == null && t.arr[i] != null) t.dep[i] = t.arr[i];
  }
  fillUntimed(t.arr, t.dep, t.dist);
  t.first = t.dep.find((x) => x != null) ?? null;
  // When the vehicle is there: the arrival at the first stop (a layover published as a dwell at
  // the origin starts before `first`), as the canonical validator reads a vehicle block.
  t.start = t.arr[0] ?? t.dep[0] ?? t.first;
  t.lastArr = t.arr.findLast((x) => x != null) ?? null;
};

/**
 * The sets of services running together on each weekday with their dates, and the timetable's own period: from the
 * first to the last date running OWN_PERIOD_SHARE of the fullest date's departures (`runsByService`: a trip run on a
 * headway counted for the departures it stands for). A calendar often runs past its timetable, a few services kept
 * for months before or after the others: those thin stretches lie outside the period. Read as steps, a date each.
 */
function* weekdaySetsSteps(serviceIds, tripsByService, range, runsOn, runsByService = tripsByService) {
  const signatures = { sun: new Map(), mon: new Map(), tue: new Map(), wed: new Map(), thu: new Map(), fri: new Map(), sat: new Map() };
  if (!range) return { signatures, period: null };
  const running = [];
  const sorted = [...serviceIds].sort();
  let fullest = 0;
  let d = range.start;
  for (let i = 0; i < MAX_DAYS && d <= range.end; i++, d = addDays(d, 1)) {
    if (i) yield;
    const active = sorted.filter((id) => runsOn(id, d));
    const trips = active.reduce((n, id) => n + (tripsByService.get(id) || 0), 0);
    if (!trips) continue;
    const runs = active.reduce((n, id) => n + (runsByService.get(id) || 0), 0);
    running.push([d, runs]);
    if (runs > fullest) fullest = runs;
    const sig = active.join(",");
    const m = signatures[dowOf(d)];
    if (!m.has(sig)) m.set(sig, { dates: [], trips });
    m.get(sig).dates.push(d);
  }
  let from = null;
  let to = null;
  for (const [date, runs] of running) {
    if (runs < fullest * OWN_PERIOD_SHARE) continue;
    if (!from) from = date;
    to = date;
  }
  return { signatures, period: from ? { from, to } : null };
}
const weekdaySets = (...read) => drain(weekdaySetsSteps(...read));

/** The middle date of the commonest of `sets`, the busiest of two as common. */
const middleOfCommonest = (sets) => {
  let best = null;
  for (const v of sets) if (!best || v.dates.length > best.dates.length || (v.dates.length === best.dates.length && v.trips > best.trips)) best = v;
  return best ? best.dates[Math.floor(best.dates.length / 2)] : null;
};

/**
 * A date standing for each weekday: the middle date of the most common set of services running on that weekday
 * (holidays and one-off exceptions are outliers), the busiest of two as common. With `period`, among the sets that
 * run inside it only: the weekday of the timetable's own period, which a calendar's thin stretch does not outnumber;
 * a weekday the period never holds keeps its commonest set.
 */
const representativeDates = (serviceIds, tripsByService, range, runsOn, { sets = null, period = null } = {}) => {
  const representative = {};
  const { signatures } = sets || weekdaySets(serviceIds, tripsByService, range, runsOn);
  for (const [dow, m] of Object.entries(signatures)) {
    const all = [...m.values()];
    const own = period ? all.filter((v) => v.dates.some((date) => date >= period.from && date <= period.to)) : all;
    const date = middleOfCommonest(own.length ? own : all);
    if (date) representative[dow] = date;
  }
  return representative;
};

/**
 * The model's build as steps: each `yield` is a place where it may pause (the reads of stop_times by slices, the
 * passes over the trips by batches) and let the event loop run. Its last value is the model.
 */
function* buildSteps(db, { weekend = ["sat", "sun"], base = null, changedTrips = null } = {}) {
  // Before a row is read: a network's trips alone can weigh hundreds of megabytes. A model built from another is
  // admitted for the trips it will read itself.
  const whole = room.expectedWeight(db);
  room.admit(base && changedTrips ? room.weightOfPart(whole, base.trips.size, Math.max(0, base.trips.size - changedTrips.size)) : whole);
  const shapeCache = new Map();
  let lastShape = null; // { id, pts }: the last shape read, kept or not
  const routes = new Map();
  yield* eachRow(db, "routes", "*", (r) => {
    // An empty route_type is no mode (the import loads it empty for the person to fill in): never read as a bus.
    const type = parseInt(r.route_type, 10);
    const mode = modeOfRouteType(r.route_type) ?? "unknown";
    routes.set(r.route_id, { id: r.route_id, short_name: r.route_short_name || "", long_name: r.route_long_name || "", type: Number.isFinite(type) ? type : null, mode, color: r.route_color || "", text_color: r.route_text_color || "", agency_id: r.agency_id || null, sort: r.route_sort_order });
  });
  const stops = new Map();
  yield* eachRow(db, "stops", "stop_id, stop_name, stop_lat, stop_lon, location_type, parent_station, wheelchair_boarding, stop_code", (s) => {
    stops.set(s.stop_id, { id: s.stop_id, name: s.stop_name || s.stop_id, lat: Number.isFinite(Number(s.stop_lat)) && s.stop_lat !== null && s.stop_lat !== "" ? Number(s.stop_lat) : null, lon: Number.isFinite(Number(s.stop_lon)) && s.stop_lon !== null && s.stop_lon !== "" ? Number(s.stop_lon) : null, location_type: String(s.location_type ?? "0") || "0", parent: parentOf(s.parent_station), wheelchair: s.wheelchair_boarding ?? null, code: s.stop_code || null });
  });

  // Services: weekly pattern + exceptions.
  const services = new Map();
  const svc = (id) => {
    if (!services.has(id)) services.set(id, { id, days: new Set(), start: null, end: null, added: new Set(), removed: new Set() });
    return services.get(id);
  };
  yield* eachRow(db, "calendar", "*", (c) => {
    const s = svc(c.service_id);
    for (const [k, col] of Object.entries(DAY_COLS)) if (String(c[col]) === "1") s.days.add(k);
    s.start = isYmd(c.start_date) ? String(c.start_date) : null;
    s.end = isYmd(c.end_date) ? String(c.end_date) : null;
  });
  yield* eachRow(db, "calendar_dates", "service_id, date, exception_type", (d) => {
    if (!isYmd(d.date)) return;
    const s = svc(d.service_id);
    if (String(d.exception_type) === "1") s.added.add(String(d.date));
    else if (String(d.exception_type) === "2") s.removed.add(String(d.date));
  });
  const runsOn = (s, ymd) => {
    if (!s) return false;
    if (s.removed.has(ymd)) return false;
    if (s.added.has(ymd)) return true;
    return Boolean(s.start && s.end && ymd >= s.start && ymd <= s.end && s.days.has(dowOf(ymd)));
  };

  // Trips with their real stop sequences and times.
  const trips = new Map();
  yield* eachRow(db, "trips", "trip_id, route_id, service_id, direction_id, trip_headsign, block_id, shape_id, wheelchair_accessible", (t) => {
    const dirMissing = !writesDirection(t.direction_id);
    trips.set(t.trip_id, { id: t.trip_id, route_id: t.route_id, service_id: t.service_id, direction_id: dirMissing ? "0" : String(t.direction_id), ...(dirMissing ? { direction_inferred: true } : {}), headsign: t.trip_headsign || "", block_id: t.block_id || null, shape_id: t.shape_id || null, wheelchair: t.wheelchair_accessible ?? null, stops: [], arr: [], dep: [], dist: [], timepoint: [], flex: null });
  });
  // Incremental: a model of the same feed after a few writes (`base`, and the
  // trips whose stop_times were written since) shares the stop sequences and
  // times of every other trip, read-only, instead of reading them again.
  const shared = new Set();
  if (base && changedTrips) {
    for (const t of trips.values()) {
      const b = base.trips.get(t.id);
      if (!b || changedTrips.has(t.id)) continue;
      Object.assign(t, { stops: b.stops, arr: b.arr, dep: b.dep, dist: b.dist, timepoint: b.timepoint, flex: b.flex, first: b.first, start: b.start, lastArr: b.lastArr });
      shared.add(t.id);
    }
    room.check();
  }
  yield;
  yield* readCalls(db, trips, stops, shared);
  let batch = 0;
  for (const t of trips.values()) {
    if (shared.has(t.id)) continue;
    finishTrip(t);
    if (++batch % SLICE.trips === 0) yield;
  }
  yield;

  inferDirections(trips, stops);
  yield;

  // frequencies.txt: a template trip standing for many departures.
  const frequencies = new Map();
  yield* eachRow(db, "frequencies", "trip_id, start_time, end_time, headway_secs, exact_times", (f) => {
    const start = timeToSec(f.start_time);
    const end = timeToSec(f.end_time);
    const hw = parseInt(f.headway_secs, 10);
    if (start == null || end == null || !(hw > 0)) return;
    if (!frequencies.has(f.trip_id)) frequencies.set(f.trip_id, []);
    frequencies.get(f.trip_id).push({ start, end, headway: hw, exact: String(f.exact_times) === "1" });
  });

  // Patterns: distinct stop sequences per route and direction.
  const patterns = new Map();
  for (const t of trips.values()) {
    const b = shared.has(t.id) ? base.trips.get(t.id) : null;
    const key = b && b.route_id === t.route_id && b.direction_id === t.direction_id ? b.pattern : `${t.route_id}|${t.direction_id}|${t.stops.join(">")}`;
    if (!patterns.has(key)) patterns.set(key, { key, route_id: t.route_id, direction_id: t.direction_id, stops: t.stops, trips: [], shapes: new Set() });
    const p = patterns.get(key);
    // The pattern's own key string, one for all its trips.
    t.pattern = p.key;
    p.trips.push(t.id);
    if (t.shape_id) p.shapes.add(t.shape_id);
    if (++batch % SLICE.trips === 0) yield;
  }
  yield;
  for (const r of routes.values()) r.patterns = [];
  for (const p of patterns.values()) routes.get(p.route_id)?.patterns.push(p);
  for (const r of routes.values()) r.patterns.sort((a, b) => b.trips.length - a.trips.length);

  // Validity range: the union of the calendar ranges and exception dates of
  // the services trips run on (a leftover calendar without trips does not
  // widen it); all services when no trip names any.
  const used = new Set();
  for (const t of trips.values()) used.add(t.service_id);
  let range = null;
  const reach = (d) => {
    if (!range) range = { start: d, end: d };
    else if (d < range.start) range.start = d;
    else if (d > range.end) range.end = d;
  };
  for (const s of services.values()) {
    if (used.size && !used.has(s.id)) continue;
    if (s.start) reach(s.start);
    if (s.end) reach(s.end);
    for (const d of s.added) reach(d);
  }
  const feedInfo = safeAll(db, "SELECT * FROM feed_info")[0] || null;
  yield;

  const tripsByService = new Map();
  const runsByService = new Map();
  for (const t of trips.values()) {
    tripsByService.set(t.service_id, (tripsByService.get(t.service_id) || 0) + 1);
    const windows = frequencies.get(t.id);
    runsByService.set(t.service_id, (runsByService.get(t.service_id) || 0) + (windows ? runsOf(windows) : 1));
  }
  const serviceRuns = (id, d) => runsOn(services.get(id), d);
  const sets = yield* weekdaySetsSteps([...services.keys()], tripsByService, range, serviceRuns, runsByService);
  const representative = representativeDates([...services.keys()], tripsByService, range, serviceRuns, { sets });
  const ownRepresentative = representativeDates([...services.keys()], tripsByService, range, serviceRuns, { sets, period: sets.period });

  return {
    routes,
    stops,
    trips,
    patterns,
    services,
    frequencies,
    // What one trip may be laid out as (utils/headways).
    mostStarts: mostStarts([...frequencies].filter(([id]) => trips.has(id)).map(([id, windows]) => [windows, KEPT_A_START + trips.get(id).stops.length]), ROOM.network),
    range,
    feedInfo,
    weekend,
    representative,
    // The same inside the timetable's own period (weekdaySets): what a reading of the network as it runs counts on,
    // where the commonest date of the whole calendar stands in a thin stretch. The engine's calendar reasoning keeps
    // `representative`: a brief often bears on the stretch a feed keeps after most of its lines end.
    ownPeriod: sets.period,
    ownRepresentative,
    runsOn: (serviceId, ymd) => runsOn(services.get(serviceId), ymd),
    counts: { routes: routes.size, stops: stops.size, trips: trips.size, patterns: patterns.size, services: services.size },
    // A shape's [lat, lon] points, read on demand and kept: the model holds no shape until one is asked for. A reader
    // that passes once over every shape asks not to keep them (`keep: false`): a large network's weigh tens of MB. The
    // last one read stays, for whoever asks two things of each shape as it passes.
    shapeOf: (shapeId, { keep = true } = {}) => {
      if (!shapeId) return null;
      if (shapeCache.has(shapeId)) return shapeCache.get(shapeId);
      if (lastShape?.id !== shapeId) {
        // What a model's readers put on it after its build passes the same gate as the build.
        room.check();
        let pts = null;
        try {
          pts = db.prepare("SELECT shape_pt_lat AS lat, shape_pt_lon AS lon FROM shapes WHERE shape_id = ? ORDER BY CAST(shape_pt_sequence AS INTEGER)").all(String(shapeId)).filter((r) => r.lat !== null && r.lat !== "" && r.lon !== null && r.lon !== "").map((r) => [Number(r.lat), Number(r.lon)]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
        } catch (err) {
          // No shapes.txt is a network without shapes; a database closed meanwhile (its network was replaced) is none.
          if (!db.open) throw err;
          pts = null;
        }
        lastShape = { id: shapeId, pts: pts && pts.length ? pts : null };
      }
      if (keep) shapeCache.set(shapeId, lastShape.pts);
      return lastShape.pts;
    },
    // The hours a trip without a time may be asked for: [from, to] in seconds over its calls, null where it writes none.
    windowOf: (tripId) => {
      let rows = [];
      try {
        rows = db.prepare("SELECT start_pickup_drop_off_window, end_pickup_drop_off_window FROM stop_times WHERE trip_id = ?").raw().all(String(tripId));
      } catch (err) {
        if (!db.open) throw err;
      }
      const [from, to] = [0, 1].map((k) => rows.map((row) => timeToSec(row[k])).filter((s) => s != null));
      return from.length && to.length ? [Math.min(...from), Math.max(...to)] : null;
    },
    // Rows of any edited table, read on demand through checked identifiers and bound values.
    tableRows: rowReader(db),
  };
}

const buildFeedModel = (db, options) => {
  const steps = buildSteps(db, options);
  let step = steps.next();
  while (!step.done) {
    room.check();
    step = steps.next();
  }
  return step.value;
};

/** Dates standing for a day word ("weekday", "saturday", "weekend", "daily", "mon", a YYYYMMDD date). */
const serviceDates = (model, dayWord) => {
  const w = String(dayWord || "weekday").toLowerCase();
  if (isYmd(w)) return [w];
  const weekend = model.weekend || ["sat", "sun"];
  let dows;
  if (["weekday", "weekdays", "workday", "workdays", "semaine"].includes(w)) dows = DOW.filter((d) => !weekend.includes(d));
  else if (w === "weekend") dows = weekend;
  else if (w === "daily") dows = [...DOW];
  else if (w === "saturday" || w === "samedi") dows = ["sat"];
  else if (w === "sunday" || w === "dimanche") dows = ["sun"];
  else if (DOW.includes(w.slice(0, 3))) dows = [w.slice(0, 3)];
  else dows = [];
  return dows.map((d) => model.representative[d]).filter(Boolean);
};

/** Departure times (seconds) of a trip on its own clock, expanded by frequencies.txt. */
const tripStarts = (model, trip) => {
  const f = model.frequencies.get(trip.id);
  if (!f || !f.length) return trip.first == null ? [] : [0];
  const first = trip.first || 0;
  return startsByWindow(f, model.mostStarts).flatMap((starts) => starts.map((t) => t - first));
};

/** How many departures a trip stands for, counted whole. */
const tripRuns = (model, trip) => {
  const f = model.frequencies.get(trip.id);
  return f && f.length ? runsOf(f) : trip.first == null ? 0 : 1;
};

/**
 * A measure computed once per model (a model never changes once built); the result is
 * shared, so callers only read it.
 */
const memo = (model, key, fn) => {
  if (!model._memo) Object.defineProperty(model, "_memo", { value: new Map(), enumerable: false });
  if (!model._memo.has(key)) {
    room.check();
    model._memo.set(key, fn());
  }
  return model._memo.get(key);
};

/** memo for work written as steps (slices.js): the steps run only when the value is not kept yet. */
function* memoSteps(model, key, steps) {
  if (model._memo?.has(key)) return model._memo.get(key);
  room.check();
  const value = yield* steps();
  if (!model._memo) Object.defineProperty(model, "_memo", { value: new Map(), enumerable: false });
  model._memo.set(key, value);
  return value;
}

/**
 * memoSteps for what is read of any date a person picks: the last `most` of a `family` asked are kept, the one asked
 * longest ago leaving.
 */
function* memoLatestSteps(model, family, key, most, steps) {
  const latest = memo(model, family, () => new Map());
  let value = latest.get(key);
  if (!latest.delete(key)) {
    room.check();
    value = yield* steps();
  }
  latest.set(key, value);
  while (latest.size > most) latest.delete(latest.keys().next().value);
  return value;
}

/** The trips of a route, indexed once per model: big feeds have tens of thousands of trips. */
const tripsOfRoute = (model, routeId) => {
  if (!model._tripsByRoute) {
    const idx = new Map();
    for (const t of model.trips.values()) {
      if (!idx.has(t.route_id)) idx.set(t.route_id, []);
      idx.get(t.route_id).push(t);
    }
    Object.defineProperty(model, "_tripsByRoute", { value: idx, enumerable: false });
  }
  return model._tripsByRoute.get(routeId) || [];
};

/** The stop a direction's headway is measured at; null without a main pattern. */
const referenceStop = (route, list, dir) => {
  const main = route.patterns.find((p) => p.direction_id === dir);
  if (!main) return null;
  // A headway is read at the terminus most of the direction's trips leave from ("every 15 min from 7 to 8" is
  // clock time there, where operators publish their peaks); short workings from down the line do not move it.
  // Only a direction leaving from several origins in comparable shares (branches) is read at the trunk.
  const origin = main.stops[0];
  const fromOrigin = list.filter((t) => t.stops[0] === origin).length;
  if (fromOrigin * 3 >= list.length * 2) return origin;
  const count = new Map();
  for (const t of list) for (const s of new Set(t.stops)) count.set(s, (count.get(s) || 0) + 1);
  let best = -1;
  let refStop = null;
  for (const s of main.stops) if ((count.get(s) || 0) > best) {
    best = count.get(s) || 0;
    refStop = s;
  }
  return refStop;
};

/**
 * Departures of a route on a date, per direction. `at`: "first" (at each trip's first stop)
 * or "reference" (at the trunk stop most trips of the direction serve, where a headway is measured).
 */
// `routeId`: one route, or the routes of one line as a passenger reads it (several ids of one public name).
const departures = (model, routeId, date, { at = "first" } = {}) => {
  const out = new Map();
  const ids = Array.isArray(routeId) ? routeId : [routeId];
  const routes = ids.map((id) => model.routes.get(id)).filter(Boolean);
  if (!routes.length) return out;
  const route = routes.length === 1 ? routes[0] : { ...routes[0], patterns: routes.flatMap((r) => r.patterns) };
  const byDir = new Map();
  for (const t of ids.flatMap((id) => tripsOfRoute(model, id))) {
    if (!model.runsOn(t.service_id, date) || t.first == null) continue;
    if (!byDir.has(t.direction_id)) byDir.set(t.direction_id, []);
    byDir.get(t.direction_id).push(t);
  }
  // The trunk stop of each direction whose trips do not all start there (a clause names where it measures).
  const trunk = new Map();
  Object.defineProperty(out, "trunk", { value: trunk, enumerable: false });
  for (const [dir, list] of byDir) {
    const refStop = at === "reference" ? referenceStop(route, list, dir) : null;
    if (refStop && list.some((t) => t.stops[0] !== refStop)) trunk.set(dir, refStop);
    const times = [];
    for (const t of list) {
      let base = t.first;
      if (refStop) {
        const i = t.stops.indexOf(refStop);
        if (i < 0) continue;
        base = t.dep[i];
      }
      for (const off of tripStarts(model, t)) times.push(base + off);
    }
    out.set(dir, times.sort((a, b) => a - b));
  }
  return out;
};

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
/** The median of `value` over the runs of `trips`, a headway trip counting for each of its own. */
const medianByRuns = (model, trips, value) => {
  const rows = trips.map((t) => [value(t), tripRuns(model, t)]).filter(([x, runs]) => Number.isFinite(x) && runs > 0).sort((a, b) => a[0] - b[0]);
  let left = Math.floor(rows.reduce((sum, [, runs]) => sum + runs, 0) / 2);
  for (const [x, runs] of rows) if ((left -= runs) < 0) return x;
  return null;
};

const PERIODS = { early: [0, 7 * 3600], am_peak: [7 * 3600, 9 * 3600], midday: [9 * 3600, 16 * 3600], pm_peak: [16 * 3600, 19 * 3600], evening: [19 * 3600, 36 * 3600] };

/** The headway that best describes a window: the median gap, or null with < 2 departures. */
const headwayIn = (times, from, to) => {
  const inWin = times.filter((t) => t >= from && t < to);
  if (inWin.length < 2) return null;
  const gaps = [];
  for (let i = 1; i < inWin.length; i++) gaps.push(inWin[i] - inWin[i - 1]);
  return Math.round(median(gaps) / 60);
};

/**
 * What a route offers on a date: trips per direction, first/last departure,
 * headway per period (at the trunk), median running time per direction,
 * and the vehicles in service at peak (overlapping trips, or blocks).
 */
const routeStats = (model, routeId, date) => {
  const first = departures(model, routeId, date, { at: "first" });
  const ref = departures(model, routeId, date, { at: "reference" });
  const dirs = {};
  const intervals = [];
  const blocks = new Set();
  const ofRoute = tripsOfRoute(model, routeId);
  for (const t of ofRoute) {
    if (!model.runsOn(t.service_id, date) || t.first == null) continue;
    for (const off of tripStarts(model, t)) intervals.push([t.first + off, (t.lastArr ?? t.first) + off]);
    if (t.block_id) blocks.add(t.block_id);
  }
  for (const [dir, times] of first) {
    const trunk = ref.get(dir) || times;
    const running = medianByRuns(model, ofRoute.filter((t) => t.direction_id === dir && model.runsOn(t.service_id, date)), (t) => (t.first == null || t.lastArr == null ? null : t.lastArr - t.first));
    dirs[dir] = {
      trips: times.length,
      first: times.length ? secToTime(times[0]) : null,
      last: times.length ? secToTime(times[times.length - 1]) : null,
      headways: Object.fromEntries(Object.entries(PERIODS).map(([k, [a, b]]) => [k, headwayIn(trunk, a, b)])),
      running_min: running == null ? null : Math.round(running / 60),
    };
  }
  // Peak vehicles: overlapping trips (+ a layover), or the blocks when given.
  const ev = [];
  for (const [a, b] of intervals) ev.push([a, 1], [b + 6 * 60, -1]);
  ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let cur = 0;
  let peak = 0;
  for (const [, d] of ev) {
    cur += d;
    if (cur > peak) peak = cur;
  }
  return { route_id: routeId, date, directions: dirs, trips: intervals.length, vehicles_peak: blocks.size && blocks.size < peak ? blocks.size : peak };
};

module.exports = { buildFeedModel, buildSteps, representativeDates, weekdaySets, inferDirections, parentOf, writesDirection, serviceDates, departures, referenceStop, routeStats, tripsOfRoute, memo, memoSteps, memoLatestSteps, headwayIn, tripStarts, tripRuns, medianByRuns, PERIODS, _internals: { timeToSec, secToTime, dowOf, addDays, ymdToDate, dateToYmd, median, SLICE } };
