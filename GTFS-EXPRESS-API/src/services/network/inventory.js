/**
 * The network's inventory: its lines, stops, trips, shapes, services and agencies as rows a reader sorts, filters and
 * pages, each with what the feed says of it and what follows from the rest over the network's whole period (the lines
 * a stop serves, a line's trips, span and days of service, a trip's days), and what the validator's last report cites
 * of it. Built from the session's one model of the feed and kept with it, so a page asked again costs a slice of a
 * sorted list.
 */

"use strict";

const { foldText } = require("../../utils/searchText");
const { haversineMeters } = require("../../utils/geoUtils");
const { _internals: fm } = require("../transform/feedModel");

const KINDS = Object.freeze(["routes", "stops", "trips", "shapes", "services", "agencies"]);
const MAX_LIMIT = 500;
// A whole list asked at once, to be written to a file.
const EXPORT_LIMIT = 100000;
// The sorted orders a model keeps: a reader moves between a few.
const KEPT_ORDERS = 24;
// The days of a validity read for the days of service; past them a feed's period is read no further.
const MAX_DAYS_READ = 1100;
// The shapes' points read between two turns of the event loop: a large shapes.txt never holds the server.
const SHAPE_POINTS_A_SLICE = 50000;

const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

const keptOf = new WeakMap();
const cacheOf = (model) => {
  let c = keptOf.get(model);
  if (!c) {
    c = { tables: new Map(), building: new Map(), orders: new Map(), runDays: null };
    keptOf.set(model, c);
  }
  return c;
};
// A small map that forgets the entry read longest ago.
const remember = (map, key, max, build) => {
  if (map.has(key)) {
    const value = map.get(key);
    map.delete(key);
    map.set(key, value);
    return value;
  }
  const value = build();
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value);
  return value;
};

const safeAll = (db, sql) => {
  try {
    return db.prepare(sql).all();
  } catch {
    return [];
  }
};
const turn = () => new Promise((resolve) => setImmediate(resolve));

/** The departures a trip stands for: one, or each run of its frequency windows. */
const runsOf = (model, t) => {
  const windows = model.frequencies.get(t.id);
  if (!windows || !windows.length) return 1;
  let n = 0;
  for (const w of windows) n += Math.max(1, Math.ceil((w.end - w.start) / w.headway));
  return n;
};

/**
 * The days each service and each line runs over the network's period, read once per model: byService Map(id → { days,
 * first, last }) with the first and last date it runs, byRoute Map(id → days), a line running a date when one of its
 * services does. Each service is read over its own dates, a line's days the union of its services'.
 */
const runDaysOf = (model) => {
  const c = cacheOf(model);
  if (c.runDays) return c.runDays;
  const dates = [];
  const dows = [];
  const range = model.range;
  if (range) {
    let d = range.start;
    for (let i = 0; i < MAX_DAYS_READ && d <= range.end; i++, d = fm.addDays(d, 1)) {
      dates.push(d);
      dows.push(fm.dowOf(d));
    }
  }
  const n = dates.length;
  const index = new Map(dates.map((d, i) => [d, i]));
  const routesOf = new Map();
  for (const t of model.trips.values()) {
    if (!routesOf.has(t.service_id)) routesOf.set(t.service_id, new Set());
    routesOf.get(t.service_id).add(t.route_id);
  }
  const routeBits = new Map();
  const byService = new Map();
  for (const s of model.services.values()) {
    const bits = new Uint8Array(n);
    if (n && s.start && s.end && s.days.size) {
      const lo = s.start <= dates[0] ? 0 : index.get(s.start) ?? n;
      const hi = s.end >= dates[n - 1] ? n - 1 : index.get(s.end) ?? n - 1;
      for (let i = lo; i <= hi; i++) if (s.days.has(dows[i])) bits[i] = 1;
    }
    for (const d of s.added) if (index.has(d)) bits[index.get(d)] = 1;
    for (const d of s.removed) if (index.has(d)) bits[index.get(d)] = 0;
    let days = 0;
    let first = -1;
    let last = -1;
    for (let i = 0; i < n; i++) {
      if (!bits[i]) continue;
      days += 1;
      if (first < 0) first = i;
      last = i;
    }
    byService.set(s.id, { days, first: first < 0 ? null : dates[first], last: last < 0 ? null : dates[last] });
    for (const routeId of routesOf.get(s.id) || []) {
      if (!routeBits.has(routeId)) routeBits.set(routeId, new Uint8Array(n));
      const own = routeBits.get(routeId);
      for (let i = 0; i < n; i++) if (bits[i]) own[i] = 1;
    }
  }
  const byRoute = new Map();
  for (const [routeId, bits] of routeBits) byRoute.set(routeId, bits.reduce((sum, b) => sum + b, 0));
  c.runDays = { byService, byRoute };
  return c.runDays;
};

/** A trip's first and last departure from its first stop: its own time, or its frequency windows' bounds. */
const departuresOf = (model, t) => {
  const windows = model.frequencies.get(t.id);
  if (windows && windows.length) return [Math.min(...windows.map((w) => w.start)), Math.max(...windows.map((w) => w.end))];
  return [t.first, t.first];
};

const byRouteOrder = (model) => {
  const order = [...model.routes.values()].sort((a, b) => {
    const sa = Number(a.sort);
    const sb = Number(b.sort);
    const ha = a.sort !== null && a.sort !== undefined && a.sort !== "" && Number.isFinite(sa);
    const hb = b.sort !== null && b.sort !== undefined && b.sort !== "" && Number.isFinite(sb);
    if (ha && hb && sa !== sb) return sa - sb;
    if (ha !== hb) return ha ? -1 : 1;
    return collator.compare(a.short_name || a.long_name || a.id, b.short_name || b.long_name || b.id);
  });
  return new Map(order.map((r, i) => [r.id, i]));
};
const sortedRoutes = (model, ids) => {
  const rank = byRouteOrder(model);
  return [...ids].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
};
const lineNames = (model, ids) => ids.map((id) => model.routes.get(id)?.short_name || model.routes.get(id)?.long_name || id);

const buildRoutes = (model, db) => {
  const agencies = new Map(safeAll(db, "SELECT agency_id, agency_name FROM agency").map((a) => [a.agency_id ?? "", a.agency_name || ""]));
  const soleAgency = agencies.size === 1 ? [...agencies.values()][0] : null;
  const rank = byRouteOrder(model);
  const days = runDaysOf(model).byRoute;
  const facts = new Map([...model.routes.keys()].map((id) => [id, { trips: 0, unshaped: 0, dirs: new Set(), shapes: new Set(), stops: new Set(), first: null, last: null }]));
  for (const t of model.trips.values()) {
    const f = facts.get(t.route_id);
    if (!f) continue;
    f.trips += 1;
    const [first, last] = departuresOf(model, t);
    if (first != null && (f.first == null || first < f.first)) f.first = first;
    if (last != null && (f.last == null || last > f.last)) f.last = last;
    if (t.shape_id) f.shapes.add(t.shape_id);
    else f.unshaped += 1;
    f.dirs.add(t.direction_id);
  }
  for (const p of model.patterns.values()) {
    const f = facts.get(p.route_id);
    if (f) for (const s of p.stops) f.stops.add(s);
  }
  return [...model.routes.values()].map((r) => {
    const f = facts.get(r.id);
    const agencyName = (r.agency_id != null ? agencies.get(r.agency_id) : null) || soleAgency || "";
    return {
      id: r.id,
      short_name: r.short_name,
      long_name: r.long_name,
      type: r.type,
      color: r.color,
      text_color: r.text_color,
      agency_id: r.agency_id,
      agency_name: agencyName,
      rank: rank.get(r.id),
      directions: f.dirs.size,
      trips: f.trips,
      stops: f.stops.size,
      shapes: f.shapes.size,
      unshaped: f.unshaped,
      first: f.first,
      last: f.last,
      days: days.get(r.id) || 0,
      _q: foldText([r.short_name, r.long_name, r.id, agencyName].join(" ")),
    };
  });
};

const buildStops = (model, db) => {
  const rows = safeAll(db, "SELECT stop_id, stop_name, stop_code, zone_id, location_type, parent_station, wheelchair_boarding, platform_code FROM stops");
  const names = new Map(rows.map((s) => [s.stop_id, s.stop_name || ""]));
  const served = new Map();
  const serve = (stopId, routeId) => {
    if (!served.has(stopId)) served.set(stopId, new Set());
    served.get(stopId).add(routeId);
  };
  const passages = new Map();
  const pass = (stopId, n) => passages.set(stopId, (passages.get(stopId) || 0) + n);
  for (const t of model.trips.values()) {
    const runs = runsOf(model, t);
    // A trip passes a station once, whichever of its platforms it calls at.
    const called = new Set();
    for (const s of t.stops) {
      called.add(s);
      const parent = model.stops.get(s)?.parent;
      if (parent) called.add(parent);
    }
    for (const s of called) pass(s, runs);
  }
  for (const p of model.patterns.values()) {
    for (const s of p.stops) {
      serve(s, p.route_id);
      // A station is served by what its platforms are.
      const parent = model.stops.get(s)?.parent;
      if (parent) serve(parent, p.route_id);
    }
  }
  return rows.map((s) => {
    const lines = sortedRoutes(model, served.get(s.stop_id) || []);
    const parent = String(s.parent_station ?? "").trim() || null;
    return {
      id: s.stop_id,
      name: s.stop_name || "",
      code: s.stop_code || "",
      zone: s.zone_id || "",
      location_type: String(s.location_type ?? "").trim() || "0",
      platform: s.platform_code || "",
      parent_id: parent,
      parent_name: parent ? names.get(parent) || "" : "",
      wheelchair: String(s.wheelchair_boarding ?? "").trim(),
      routes: lines,
      lines: lines.length,
      passages: passages.get(s.stop_id) || 0,
      _q: foldText([s.stop_name, s.stop_code, s.stop_id, s.zone_id, s.platform_code].join(" ")),
    };
  });
};

const buildTrips = (model) => {
  const rank = byRouteOrder(model);
  const days = runDaysOf(model).byService;
  const out = [];
  for (const t of model.trips.values()) {
    const r = model.routes.get(t.route_id);
    const windows = model.frequencies.get(t.id);
    out.push({
      id: t.id,
      route_id: t.route_id,
      route_short_name: r?.short_name || "",
      route_long_name: r?.long_name || "",
      route_color: r?.color || "",
      route_text_color: r?.text_color || "",
      route_rank: rank.get(t.route_id) ?? Number.MAX_SAFE_INTEGER,
      direction_id: t.direction_inferred ? null : t.direction_id,
      headsign: t.headsign,
      service_id: t.service_id,
      first: t.first,
      last: t.lastArr,
      duration: t.first != null && t.lastArr != null ? t.lastArr - t.first : null,
      stops: t.stops.length,
      shape_id: t.shape_id,
      block_id: t.block_id,
      wheelchair: String(t.wheelchair ?? "").trim(),
      runs: windows && windows.length ? runsOf(model, t) : null,
      days: days.get(t.service_id)?.days || 0,
      first_day: days.get(t.service_id)?.first || null,
      _q: foldText([t.id, t.headsign, r?.short_name, r?.long_name, t.service_id, t.block_id].join(" ")),
    });
  }
  return out;
};

/** The shapes read by slices of the primary key's order, a turn of the event loop between two. */
const buildShapes = async (model, db) => {
  const used = new Map();
  for (const t of model.trips.values()) {
    if (!t.shape_id) continue;
    if (!used.has(t.shape_id)) used.set(t.shape_id, { trips: 0, routes: new Set() });
    const u = used.get(t.shape_id);
    u.trips += 1;
    u.routes.add(t.route_id);
  }
  const shapes = new Map();
  const columns = "SELECT shape_id, shape_pt_sequence AS seq, shape_pt_lat AS lat, shape_pt_lon AS lon FROM shapes";
  const order = `ORDER BY shape_id, shape_pt_sequence LIMIT ${SHAPE_POINTS_A_SLICE}`;
  let firstSlice;
  let nextSlice;
  try {
    firstSlice = db.prepare(`${columns} ${order}`);
    nextSlice = db.prepare(`${columns} WHERE (shape_id, shape_pt_sequence) > (?, ?) ${order}`);
  } catch {
    firstSlice = null;
  }
  let current = null;
  let prev = null;
  let slice = firstSlice ? firstSlice.all() : [];
  while (slice.length) {
    for (const p of slice) {
      if (!current || current.id !== p.shape_id) {
        current = { id: p.shape_id, points: 0, meters: 0 };
        shapes.set(p.shape_id, current);
        prev = null;
      }
      current.points += 1;
      const lat = Number(p.lat);
      const lon = Number(p.lon);
      if (p.lat === null || p.lat === "" || p.lon === null || p.lon === "" || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (prev) current.meters += haversineMeters(prev[0], prev[1], lat, lon);
      prev = [lat, lon];
    }
    if (slice.length < SHAPE_POINTS_A_SLICE) break;
    const last = slice[slice.length - 1];
    await turn();
    slice = nextSlice.all(last.shape_id, last.seq);
  }
  return [...shapes.values()].map((s) => {
    const u = used.get(s.id);
    const routes = u ? sortedRoutes(model, u.routes) : [];
    return {
      id: s.id,
      points: s.points,
      length_km: Math.round(s.meters / 10) / 100,
      trips: u ? u.trips : 0,
      routes,
      lines: routes.length,
      _q: foldText([s.id, ...lineNames(model, routes)].join(" ")),
    };
  });
};

const WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const ymdOf = (v) => (/^\d{8}$/.test(String(v ?? "").trim()) ? String(v).trim() : null);

/** Every service the feed names (calendar.txt, calendar_dates.txt, trips.txt): its week, its period, its exceptions. */
const buildServices = (model, db) => {
  const calendar = new Map(safeAll(db, "SELECT * FROM calendar").map((c) => [c.service_id, c]));
  const exceptions = new Map();
  for (const e of safeAll(db, "SELECT service_id, exception_type, COUNT(*) AS n FROM calendar_dates GROUP BY service_id, exception_type")) {
    if (!exceptions.has(e.service_id)) exceptions.set(e.service_id, { added: 0, removed: 0 });
    if (String(e.exception_type) === "1") exceptions.get(e.service_id).added += e.n;
    else if (String(e.exception_type) === "2") exceptions.get(e.service_id).removed += e.n;
  }
  const used = new Map();
  for (const t of model.trips.values()) {
    if (!used.has(t.service_id)) used.set(t.service_id, { trips: 0, routes: new Set() });
    const u = used.get(t.service_id);
    u.trips += 1;
    u.routes.add(t.route_id);
  }
  const days = runDaysOf(model).byService;
  const ids = new Set([...calendar.keys(), ...exceptions.keys(), ...used.keys()]);
  return [...ids].map((id) => {
    const c = calendar.get(id);
    const x = exceptions.get(id) || { added: 0, removed: 0 };
    const u = used.get(id);
    const routes = u ? sortedRoutes(model, u.routes) : [];
    const run = days.get(id) || { days: 0, first: null, last: null };
    return {
      id,
      week: c ? WEEK.map((d) => (String(c[d] ?? "").trim() === "1" ? "1" : "0")).join("") : null,
      start: c ? ymdOf(c.start_date) : null,
      end: c ? ymdOf(c.end_date) : null,
      added: x.added,
      removed: x.removed,
      days: run.days,
      first_day: run.first,
      last_day: run.last,
      trips: u ? u.trips : 0,
      routes,
      lines: routes.length,
      _q: foldText([id, ...lineNames(model, routes)].join(" ")),
    };
  });
};

const buildAgencies = (model, db) => {
  const rows = safeAll(db, "SELECT * FROM agency");
  const sole = rows.length === 1 ? rows[0].agency_id ?? "" : null;
  const count = new Map();
  const keyOf = (agencyId) => (agencyId == null || agencyId === "" ? sole ?? "" : agencyId);
  for (const r of model.routes.values()) {
    const k = keyOf(r.agency_id);
    if (!count.has(k)) count.set(k, { lines: 0, trips: 0 });
    count.get(k).lines += 1;
  }
  for (const t of model.trips.values()) {
    const r = model.routes.get(t.route_id);
    if (!r) continue;
    const c = count.get(keyOf(r.agency_id));
    if (c) c.trips += 1;
  }
  return rows.map((a) => {
    const c = count.get(a.agency_id ?? "") || count.get(keyOf(a.agency_id)) || { lines: 0, trips: 0 };
    return {
      id: a.agency_id ?? "",
      name: a.agency_name || "",
      url: a.agency_url || "",
      phone: a.agency_phone || "",
      email: a.agency_email || "",
      timezone: a.agency_timezone || "",
      lang: a.agency_lang || "",
      lines: c.lines,
      trips: c.trips,
      record: Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v == null ? "" : String(v)])),
      _q: foldText([a.agency_name, a.agency_id, a.agency_url].join(" ")),
    };
  });
};

const BUILDERS = { routes: buildRoutes, stops: buildStops, trips: buildTrips, shapes: buildShapes, services: buildServices, agencies: buildAgencies };

/** A kind's rows, built once per model; the requests that ask while it builds wait for the one build. */
const tableReady = async (model, db, kind) => {
  const c = cacheOf(model);
  if (c.tables.has(kind)) return c.tables.get(kind);
  if (!c.building.has(kind)) {
    const build = Promise.resolve()
      .then(() => BUILDERS[kind](model, db))
      .then((rows) => {
        c.tables.set(kind, rows);
        return rows;
      })
      .finally(() => c.building.delete(kind));
    c.building.set(kind, build);
  }
  return c.building.get(kind);
};

// The report's files, by the kind whose rows they hold: a finding filed under one of them, sampled or not, is the kind's.
const FILE_KINDS = {
  "routes.txt": "routes",
  "stops.txt": "stops",
  "trips.txt": "trips",
  "stop_times.txt": "trips",
  "frequencies.txt": "trips",
  "shapes.txt": "shapes",
  "calendar.txt": "services",
  "calendar_dates.txt": "services",
  "agency.txt": "agencies",
};
// The row a finding cites, by its entity: a stop time or a frequency is its trip's, an exception its service's.
const ENTITY_KINDS = { route: "routes", stop: "stops", trip: "trips", stop_time: "trips", frequency: "trips", shape: "shapes", calendar: "services", calendar_date: "services", agency: "agencies" };
const SEVERITIES = ["error", "warning", "info"];
const findingsKept = new WeakMap();

/**
 * The validator's report read by row: Map(kind → { rows: Map(id → { error, warning, info, rules: Map(code → { severity,
 * n }) }), sampled: Set(rule codes) }), `sampled` the rules of the kind's files the validator cited only part of.
 */
const findingsOf = (report) => {
  if (!report || typeof report !== "object") return null;
  if (findingsKept.has(report)) return findingsKept.get(report);
  const byKind = new Map(KINDS.map((k) => [k, { rows: new Map(), sampled: new Set() }]));
  for (const [file, entries] of Object.entries(report.errors || {})) {
    if (!Array.isArray(entries)) continue;
    for (const e of entries) {
      if (!e || !SEVERITIES.includes(e.severity)) continue;
      if (e.aggregate) {
        const kind = FILE_KINDS[file];
        if (kind) byKind.get(kind).sampled.add(e.ruleCode);
        continue;
      }
      const kind = ENTITY_KINDS[e.entityType];
      if (!kind || e.entityId == null) continue;
      const id = e.entityType === "stop_time" || e.entityType === "frequency" ? e.context?.tripId ?? String(e.entityId).split(":")[0] : e.entityType === "calendar_date" ? e.context?.serviceId ?? String(e.entityId).split(":")[0] : String(e.entityId);
      const rows = byKind.get(kind).rows;
      if (!rows.has(id)) rows.set(id, { error: 0, warning: 0, info: 0, rules: new Map() });
      const f = rows.get(id);
      f[e.severity] += 1;
      const rule = f.rules.get(e.ruleCode) || { severity: e.severity, n: 0 };
      rule.n += 1;
      f.rules.set(e.ruleCode, rule);
    }
  }
  findingsKept.set(report, byKind);
  return byKind;
};

const SEVERITY_RANK = { error: 0, warning: 1, info: 2 };
/** A row's findings as the page says them: the counts by severity and its rules, the gravest first. */
const shownFindings = (f) =>
  f && (f.error || f.warning)
    ? {
        errors: f.error,
        warnings: f.warning,
        rules: [...f.rules]
          .filter(([, r]) => r.severity !== "info")
          .sort((a, b) => SEVERITY_RANK[a[1].severity] - SEVERITY_RANK[b[1].severity] || b[1].n - a[1].n)
          .slice(0, 5)
          .map(([code, r]) => ({ code, severity: r.severity, n: r.n })),
      }
    : null;
// Errors weigh first, then warnings: a sort reads one number.
const findingsWeight = (f) => (f ? f.error * 1e6 + f.warning : 0);

const num = (v) => (v == null || Number.isNaN(v) ? null : v);

// What a row is sorted by, per kind; a getter takes the row and its findings.
const SORTS = {
  routes: {
    default: (r) => r.rank,
    name: (r) => r.short_name || r.long_name,
    long_name: (r) => r.long_name,
    type: (r) => r.type,
    agency: (r) => r.agency_name,
    directions: (r) => r.directions,
    trips: (r) => r.trips,
    first: (r) => num(r.first),
    last: (r) => num(r.last),
    days: (r) => r.days,
    stops: (r) => r.stops,
    shapes: (r) => r.shapes,
    id: (r) => r.id,
  },
  stops: {
    default: (s) => s.name,
    name: (s) => s.name,
    code: (s) => s.code,
    zone: (s) => s.zone,
    location_type: (s) => s.location_type,
    wheelchair: (s) => s.wheelchair,
    lines: (s) => s.lines,
    passages: (s) => s.passages,
    parent: (s) => s.parent_name,
    platform: (s) => s.platform,
    id: (s) => s.id,
  },
  trips: {
    default: (t) => [t.route_rank, t.direction_id ?? "", num(t.first) ?? Number.MAX_SAFE_INTEGER],
    route: (t) => [t.route_rank, num(t.first) ?? Number.MAX_SAFE_INTEGER],
    direction: (t) => t.direction_id,
    headsign: (t) => t.headsign,
    service: (t) => t.service_id,
    days: (t) => t.days,
    first: (t) => num(t.first),
    last: (t) => num(t.last),
    duration: (t) => num(t.duration),
    stops: (t) => t.stops,
    shape: (t) => t.shape_id,
    block: (t) => t.block_id,
    id: (t) => t.id,
  },
  shapes: {
    default: (s) => s.id,
    id: (s) => s.id,
    lines: (s) => s.lines,
    trips: (s) => s.trips,
    points: (s) => s.points,
    length: (s) => s.length_km,
  },
  services: {
    default: (s) => s.id,
    id: (s) => s.id,
    days: (s) => s.days,
    first_day: (s) => s.first_day,
    last_day: (s) => s.last_day,
    start: (s) => s.start,
    end: (s) => s.end,
    exceptions: (s) => s.added + s.removed,
    trips: (s) => s.trips,
    lines: (s) => s.lines,
  },
  agencies: {
    default: (a) => a.name,
    name: (a) => a.name,
    lines: (a) => a.lines,
    trips: (a) => a.trips,
    timezone: (a) => a.timezone,
    id: (a) => a.id,
  },
};
for (const kind of KINDS) SORTS[kind].findings = (r, findings) => findingsWeight(findings?.get(r.id)) || null;

// The quick filters, per kind: each a predicate on a row and its findings.
const cited = (r, findings) => Boolean(findings?.get(r.id)?.error || findings?.get(r.id)?.warning);
const FILTERS = {
  routes: {
    // No trip, or none whose service runs a day of the period.
    never_runs: (r) => r.days === 0,
    unshaped: (r) => r.unshaped > 0,
    with_findings: cited,
  },
  stops: {
    // What the overview counts as stops: where a rider boards.
    boarding: (s) => s.location_type === "0",
    stations: (s) => s.location_type === "1",
    unserved: (s) => s.lines === 0 && (s.location_type === "0" || s.location_type === "1"),
    not_accessible: (s) => s.wheelchair === "2",
    accessibility_unknown: (s) => s.wheelchair === "" || s.wheelchair === "0",
    with_findings: cited,
  },
  trips: {
    never_runs: (t) => t.days === 0,
    unshaped: (t) => !t.shape_id,
    no_headsign: (t) => !t.headsign,
    frequency: (t) => t.runs != null,
    with_findings: cited,
  },
  shapes: {
    unused: (s) => s.trips === 0,
    with_findings: cited,
  },
  services: {
    never_runs: (s) => s.days === 0,
    unused: (s) => s.trips === 0,
    dates_only: (s) => s.week === null,
    with_findings: cited,
  },
  agencies: {
    with_findings: cited,
  },
};

const compareValues = (a, b) => {
  const na = a == null || a === "";
  const nb = b == null || b === "";
  if (na || nb) return na === nb ? 0 : na ? 1 : -1;
  if (Array.isArray(a)) {
    for (let i = 0; i < a.length; i++) {
      const c = compareValues(a[i], b[i]);
      if (c) return c;
    }
    return 0;
  }
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
};

/** The rows' order for a sort, kept with the model (and the report, for its findings): a page asked again is a slice. */
const orderOf = (model, kind, rows, sortKey, dir, findings, stamp) =>
  remember(cacheOf(model).orders, `${kind}|${sortKey}|${dir}|${sortKey === "findings" ? stamp : ""}`, KEPT_ORDERS, () => {
    const get = SORTS[kind][sortKey];
    const keys = rows.map((r) => get(r, findings));
    const idx = rows.map((_, i) => i);
    const sign = dir === "desc" ? -1 : 1;
    idx.sort((i, j) => {
      const a = keys[i];
      const b = keys[j];
      const empty = (v) => v == null || v === "";
      if (empty(a) || empty(b)) return compareValues(a, b);
      return sign * compareValues(a, b) || compareValues(rows[i].id, rows[j].id);
    });
    return idx;
  });

const publicRow = (row, findings) => {
  const out = {};
  for (const k of Object.keys(row)) if (k !== "_q" && k !== "rank" && k !== "route_rank") out[k] = row[k];
  out.findings = shownFindings(findings?.get(row.id));
  return out;
};

/**
 * One page of a kind's inventory from its rows (tableReady): `q` folded and matched against each row's names and ids,
 * `filters` the named quick filters (all must hold), `route` and `agency` narrowing to one line or one agency, sorted
 * by `sort` and `dir`, from `offset`, `limit` rows. `facets` counts each quick filter among the rows the search and the
 * narrowing leave. `report` is the validator's last report of the network, `reportStamp` what tells it from another.
 */
const pageOf = (model, rows, kind, { q = "", sort = "default", dir = "asc", offset = 0, limit = 100, filters = [], route = null, agency = null, service = null, whole = false, idsOnly = false, report = null, reportStamp = "" } = {}) => {
  const byKind = findingsOf(report);
  const findings = byKind ? byKind.get(kind).rows : null;
  const needle = foldText(q).trim();
  const words = needle ? needle.split(/\s+/) : [];
  const narrowed = (r) => {
    if (route) {
      if (kind === "trips" && r.route_id !== route) return false;
      if ((kind === "stops" || kind === "shapes" || kind === "services") && !r.routes.includes(route)) return false;
    }
    if (agency != null && kind === "routes" && (r.agency_id ?? "") !== agency && !(r.agency_id == null && agency === "")) return false;
    if (service && kind === "trips" && r.service_id !== service) return false;
    return words.every((w) => r._q.includes(w));
  };
  const named = FILTERS[kind];
  const active = filters.filter((f) => named[f]);
  const sortKey = SORTS[kind][sort] ? sort : "default";
  const order = orderOf(model, kind, rows, sortKey, sortKey === "default" ? "asc" : dir === "desc" ? "desc" : "asc", findings, reportStamp);
  const facets = Object.fromEntries(Object.keys(named).map((f) => [f, 0]));
  const matched = [];
  for (const i of order) {
    const r = rows[i];
    if (!narrowed(r)) continue;
    for (const f of Object.keys(named)) if (named[f](r, findings)) facets[f] += 1;
    if (active.every((f) => named[f](r, findings))) matched.push(r);
  }
  // Every id the list holds as filtered, for a selection of all of them.
  if (idsOnly) return { kind, total: rows.length, matched: matched.length, ids: matched.slice(0, EXPORT_LIMIT).map((r) => r.id) };
  const from = Math.max(0, Math.min(Number(offset) || 0, matched.length));
  const size = whole ? EXPORT_LIMIT : Math.max(1, Math.min(Number(limit) || 100, MAX_LIMIT));
  return {
    kind,
    total: rows.length,
    matched: matched.length,
    offset: from,
    rows: matched.slice(from, from + size).map((r) => publicRow(r, findings)),
    facets,
    // Whether the report was read, and the rules of this kind it cites only part of (the validator samples them).
    report: byKind ? { read: true, sampled: [...byKind.get(kind).sampled].sort() } : { read: false, sampled: [] },
  };
};

// A line drawn with more points than a map needs keeps one in so many, its ends kept.
const MAX_POINTS_DRAWN = 4000;
const thin = (points) => {
  if (points.length <= MAX_POINTS_DRAWN) return points;
  const step = Math.ceil(points.length / MAX_POINTS_DRAWN);
  const out = points.filter((_, i) => i % step === 0);
  if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
};
const MAPPED = new Set(["routes", "stops", "trips", "shapes"]);

/**
 * What a row of a kind looks like on a map: `lines` (each `points` [lat, lon], `color`, `drawn` false when no shape
 * gives its path and the stops are joined straight), `stops` (id, name, lat, lon, `focus` for the one asked).
 * An id the feed does not hold answers nothing to draw.
 */
const geometryOf = (model, db, kind, id) => {
  const none = { kind, id, lines: [], stops: [] };
  if (!MAPPED.has(kind)) return none;
  let shapeRead;
  try {
    shapeRead = db.prepare("SELECT shape_pt_lat AS lat, shape_pt_lon AS lon FROM shapes WHERE shape_id = ? ORDER BY shape_pt_sequence");
  } catch {
    shapeRead = null;
  }
  const located = (p) => Number.isFinite(p.lat) && Number.isFinite(p.lon);
  const shapeLine = (shapeId) =>
    thin((shapeRead ? shapeRead.all(shapeId) : []).map((p) => ({ lat: Number(p.lat), lon: Number(p.lon) })).filter((p) => p.lat !== 0 || p.lon !== 0).filter(located).map((p) => [p.lat, p.lon]));
  const stopOf = (stopId, focus = false) => {
    const st = model.stops.get(stopId);
    return st && Number.isFinite(st.lat) && Number.isFinite(st.lon) ? { id: st.id, name: st.name, lat: st.lat, lon: st.lon, ...(focus ? { focus: true } : {}) } : null;
  };
  const straight = (stopIds) => stopIds.map((sid) => stopOf(sid)).filter(Boolean).map((p) => [p.lat, p.lon]);
  const colorOf = (routeId) => model.routes.get(routeId)?.color || null;
  const uniqueStops = (ids) => [...new Set(ids)].map((sid) => stopOf(sid)).filter(Boolean);

  if (kind === "stops") {
    const st = model.stops.get(id);
    if (!st) return none;
    const children = [...model.stops.values()].filter((c) => c.parent === id).map((c) => stopOf(c.id)).filter(Boolean);
    const self = stopOf(id, true);
    return { ...none, stops: self ? [self, ...children] : children };
  }
  if (kind === "shapes") {
    const trip = [...model.trips.values()].find((t) => t.shape_id === id);
    const points = shapeLine(id);
    return { ...none, lines: points.length ? [{ points, color: trip ? colorOf(trip.route_id) : null, drawn: true }] : [], stops: trip ? uniqueStops(trip.stops) : [] };
  }
  if (kind === "trips") {
    const t = model.trips.get(id);
    if (!t) return none;
    const points = t.shape_id ? shapeLine(t.shape_id) : [];
    const line = points.length > 1 ? { points, drawn: true } : { points: straight(t.stops), drawn: false };
    return { ...none, lines: line.points.length > 1 ? [{ ...line, color: colorOf(t.route_id) }] : [], stops: uniqueStops(t.stops) };
  }
  // A line: each shape its trips follow once, and a pattern none of whose trips has a shape joined straight.
  if (!model.routes.has(id)) return none;
  const lines = [];
  const shapesDrawn = new Set();
  const stopIds = [];
  for (const p of model.patterns.values()) {
    if (p.route_id !== id) continue;
    stopIds.push(...p.stops);
    const shapes = [...p.shapes].filter(Boolean);
    if (!shapes.length) {
      const points = straight(p.stops);
      if (points.length > 1) lines.push({ points, color: colorOf(id), drawn: false });
      continue;
    }
    for (const shapeId of shapes) {
      if (shapesDrawn.has(shapeId)) continue;
      shapesDrawn.add(shapeId);
      const points = shapeLine(shapeId);
      if (points.length > 1) lines.push({ points, color: colorOf(id), drawn: true });
    }
  }
  return { ...none, lines, stops: uniqueStops(stopIds) };
};

module.exports = { geometryOf, MAPPED, KINDS, MAX_LIMIT, EXPORT_LIMIT, FILTERS, SORTS, pageOf, tableReady, _internals: { runsOf, runDaysOf, findingsOf, SHAPE_POINTS_A_SLICE } };
