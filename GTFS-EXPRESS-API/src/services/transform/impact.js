/**
 * What a change costs to run and who it affects, before → after, in the figures an operating
 * contract amendment or an equity review asks for.
 *
 * Kilometres and hours are exact over the counted year (the BEFORE feed's first 365 days): every
 * trip × the dates its service really runs × its departures when frequency-based, never a
 * weekday × 365 guess; budget_max (feedView.feedOperations) counts the same figures.
 * A brief applied to a period (`period`) is counted on that period alone, which both feeds hold (draftBase):
 * volumes, vehicles, spans, stops and flags all stand on the same dates, so a period carried over without a
 * change moves none of them.
 *
 * THE FLEET, one definition for every vehicle count the product shows: the vehicles needed on the
 * representative weekday with the most runs. A feed whose blocks cover that day is counted as its
 * operator runs it (fleetPractice.fleetOn: each line's practised layover, the lines that share
 * vehicles together); any other is estimated (fleetEstimate: a layover of 2 minutes, a vehicle
 * taking another line only where it stands, inside its family). The feed after a change is counted
 * as the feed before, so that a difference is the change's. The fewest vehicles with interlining
 * is a secondary figure, always named fleet_min_interlined.
 *
 * The flags follow the usual "major service change" definitions (US Title VI policies, French
 * DSP amendments): a line added or removed, its revenue hours or kilometres changed by 25 % or
 * more, its weekday span by 4 hours or more; stops that lose all service, a day type, or frequent
 * service (every 15 min or better, 07:00–19:00, on the representative weekday).
 */

"use strict";

const { routeStats, memo, memoSteps, _internals: fm } = require("./feedModel");
const { drain } = require("./slices");
const { parseFeedTime } = require("../../utils/time");
const { _internals: fv } = require("./feedView");
const S = require("./scope");
const { fleetOn, fleetOnSteps } = require("./fleetPractice");

const MAJOR_PCT = 25;
const MAJOR_SPAN_H = 4;
const FREQUENT_MAX_GAP_S = 15 * 60;
const FREQUENT_FROM = 7 * 3600;
const FREQUENT_TO = 19 * 3600;
const DAY_TYPES = [
  ["weekday", ["tue", "mon", "wed", "thu", "fri"]],
  ["saturday", ["sat"]],
  ["sunday", ["sun"]],
];

// Plus 0: a sum that comes back a hair under rounds to 0, never to -0.
const round = (x, n = 0) => Math.round(x * 10 ** n) / 10 ** n + 0;
const pair = (a, b, n = 0) => ({ before: round(a, n), after: round(b, n), delta: round(b - a, n), pct: a ? round(((b - a) / a) * 100, 1) : b ? null : 0 });
const repDate = (model, dows) => dows.map((d) => model.representative[d]).find(Boolean) || null;

const FLEET_DEFINITION = "vehicles needed on the busiest weekday, estimated since the feed publishes no vehicle blocks: a layover of 2 minutes, a vehicle taking another line only where it stands";
const FLEET_DEFINITION_BLOCKS = "vehicles needed on the busiest weekday, counted with the layovers and the shared lines the feed's own blocks show";
const definitionOf = (basis) => (basis === "blocks" ? FLEET_DEFINITION_BLOCKS : FLEET_DEFINITION);

/**
 * The day THE fleet is measured on: the representative weekday with the most runs (frequency departures counted),
 * read inside the timetable's own period, so that a calendar kept running past its timetable does not have the
 * network's vehicles counted on the few services of that stretch.
 */
const fleetDate = (model) =>
  memo(model, "fleetDate", () => {
    const weekend = model.weekend || ["sat", "sun"];
    const days = model.ownRepresentative || model.representative;
    let best = null;
    for (const dow of ["tue", "wed", "thu", "mon", "fri", "sat", "sun"].filter((d) => !weekend.includes(d))) {
      const d = days?.[dow];
      if (!d) continue;
      let n = 0;
      for (const t of model.trips.values()) {
        if (!model.runsOn(t.service_id, d) || t.first == null) continue;
        const f = model.frequencies.get(t.id);
        n += f && f.length ? f.reduce((k, w) => k + Math.max(0, Math.ceil((w.end - w.start) / w.headway)), 0) : 1;
      }
      if (!best || n > best.n) best = { date: d, n };
    }
    return best?.date || null;
  });

/**
 * THE fleet of a feed (see the header): { vehicles, date, by_route, deadhead_km, definition, basis, operator } and,
 * with `interlined`, fleet_min_interlined. `like` is the feed a changed one comes from, whose practice counts it;
 * `operator` what the feed's own blocks show that day, when every run sits in one. `on` counts it on that date
 * instead of the model's own.
 */
const peakFleet = (model, { interlined = false, like = model, on = null } = {}) => {
  const date = on || fleetDate(model);
  if (!date) return { vehicles: 0, date: null, by_route: {}, deadhead_km: 0, definition: FLEET_DEFINITION, basis: "default", operator: null, ...(interlined ? { fleet_min_interlined: 0 } : {}) };
  const own = fleetOn(model, date, { like });
  return {
    vehicles: own.vehicles,
    date,
    by_route: own.by_route,
    deadhead_km: own.deadhead_km,
    definition: definitionOf(own.basis),
    basis: own.basis,
    operator: own.operator,
    shared: own.shared,
    ...(own.apart != null ? { apart: own.apart } : {}),
    ...(interlined ? { fleet_min_interlined: Math.min(own.vehicles, fleetOn(model, date, { like, interlined: true }).vehicles) } : {}),
  };
};

/**
 * THE fleet is counted on each side's representative weekday, which a change of a few weeks moves away from the days it
 * runs. The day of the window its changed trips run on most (THE fleet's own day when it is one of them), with both
 * sides' fleet that same day; null when that says nothing THE fleet does not.
 */
const changedDayFleet = (before, after, from, to, fleetDay, fleetDelta) => drain(changedDayFleetSteps(before, after, from, to, fleetDay, fleetDelta));

/** A run as riders and vehicles know it, whatever its trip's id: its line, its stops and its times. */
const runKeyOf = (model, t) => {
  let h = 5381;
  for (let i = 0; i < t.stops.length; i++) {
    h = (Math.imul(h, 33) ^ (t.arr[i] ?? -1)) >>> 0;
    h = (Math.imul(h, 33) ^ (t.dep[i] ?? -1)) >>> 0;
  }
  const f = model.frequencies.get(t.id);
  return `${t.route_id}|${t.pattern}|${h.toString(36)}|${f ? f.map((w) => `${w.start}-${w.end}/${w.headway}`).join(",") : ""}`;
};

/**
 * The runs one side has and the other has not on each date from `from` to `to`, read by their content: { date →
 * Map(route → count) }, the dates alike left out. A period's trips bear ids of their own, so ids compare nothing there.
 */
const changedRuns = (before, after, from, to) => {
  const keysOf = (model) =>
    memo(model, "runKeysByService", () => {
      const by = new Map();
      for (const t of model.trips.values()) {
        if (t.first == null) continue;
        if (!by.has(t.service_id)) by.set(t.service_id, []);
        by.get(t.service_id).push([runKeyOf(model, t), t.route_id]);
      }
      return by;
    });
  const kb = keysOf(before);
  const ka = keysOf(after);
  const known = new Map();
  const out = new Map();
  for (let d = from, i = 0; d <= to && i < EXTENSION_SCAN_DAYS; d = fm.addDays(d, 1), i += 1) {
    const b = [...kb.keys()].filter((sid) => before.runsOn(sid, d));
    const a = [...ka.keys()].filter((sid) => after.runsOn(sid, d));
    const pairKey = `${b.join("\u0001")}\u0002${a.join("\u0001")}`;
    if (!known.has(pairKey)) {
      const left = new Map();
      for (const sid of b) for (const [k, route] of kb.get(sid)) left.set(k, { route, n: (left.get(k)?.n || 0) + 1 });
      for (const sid of a) for (const [k, route] of ka.get(sid)) left.set(k, { route, n: (left.get(k)?.n || 0) - 1 });
      const routes = new Map();
      for (const { route, n } of left.values()) if (n) routes.set(route, (routes.get(route) || 0) + Math.abs(n));
      known.set(pairKey, routes);
    }
    if (known.get(pairKey).size) out.set(d, known.get(pairKey));
  }
  return out;
};

function* changedDayFleetSteps(before, after, from, to, fleetDay, fleetDelta, byContent = false) {
  const runs = new Map();
  const tally = (dates, n) => {
    for (const d of dates) if (d >= from && d <= to) runs.set(d, (runs.get(d) || 0) + n);
  };
  const sameTrip = (a, b) => a.route_id === b.route_id && a.service_id === b.service_id && a.first === b.first && a.lastArr === b.lastArr;
  // Counted by service, so that a change of many trips reads each calendar once.
  const changed = (model, other) => {
    const n = new Map();
    for (const t of model.trips.values()) {
      const o = other.trips.get(t.id);
      if (!o || !sameTrip(t, o)) n.set(t.service_id, (n.get(t.service_id) || 0) + 1);
    }
    return n;
  };
  if (byContent) for (const [d, routes] of changedRuns(before, after, from, to)) runs.set(d, [...routes.values()].reduce((n, x) => n + x, 0));
  else {
    for (const [sid, n] of changed(after, before)) tally(S.activeDates(after, sid), n);
    for (const [sid, n] of changed(before, after)) tally(S.activeDates(before, sid), n);
  }
  // A calendar changed under unchanged trips: the dates one side runs and the other does not.
  const tripsOf = (model) => {
    const n = new Map();
    for (const t of model.trips.values()) n.set(t.service_id, (n.get(t.service_id) || 0) + 1);
    return n;
  };
  const nb = byContent ? new Map() : tripsOf(before);
  const na = byContent ? nb : tripsOf(after);
  for (const sid of nb.keys()) {
    if (!na.has(sid)) continue;
    const db = S.activeDates(before, sid);
    const da = S.activeDates(after, sid);
    if (db.length === da.length && db.every((d, i) => d === da[i])) continue;
    const sa = new Set(da);
    const sb = new Set(db);
    tally([...db.filter((d) => !sa.has(d)), ...da.filter((d) => !sb.has(d))], Math.max(nb.get(sid), na.get(sid)));
  }
  let date = null;
  for (const [d, n] of runs) if (!date || n > runs.get(date) || (n === runs.get(date) && d < date)) date = d;
  if (!date) return null;
  if (runs.get(fleetDay) === runs.get(date)) date = fleetDay;
  const out = { date, ...pair((yield* fleetOnSteps(before, date)).vehicles, (yield* fleetOnSteps(after, date, { like: before })).vehicles) };
  return out.delta === fleetDelta ? null : out;
}

/**
 * The change's own day for the offer: both sides' fleet that day, and the lines whose vehicles move on it. Null when
 * THE fleet already says it.
 */
const fleetOnChange = (before, after, window, options = {}) => drain(fleetOnChangeSteps(before, after, window, options));

/** fleetOnChange as steps (slices.js). `sameDates`: both sides run on the same dates (a period), compared by content. */
function* fleetOnChangeSteps(before, after, window, { sameDates = false } = {}) {
  if (!window) return null;
  const shared = sameDates ? fleetDate(before) || fleetDate(after) : null;
  // Each side's fleet day counted in steps first, so that peakFleet reads its parts kept.
  for (const [model, like] of [[before, before], [after, before]]) {
    const day = shared || fleetDate(model);
    if (day) yield* fleetOnSteps(model, day, { like });
  }
  const fleetB = peakFleet(before, { on: shared });
  const fleetA = peakFleet(after, { like: before, on: shared });
  const day = yield* changedDayFleetSteps(before, after, window.from, window.to, fleetB.date, fleetA.vehicles - fleetB.vehicles, sameDates);
  if (!day) return null;
  const b = (yield* fleetOnSteps(before, day.date)).by_route || {};
  const a = (yield* fleetOnSteps(after, day.date, { like: before })).by_route || {};
  const lines = {};
  for (const id of new Set([...Object.keys(b), ...Object.keys(a)])) {
    const x = Math.ceil(b[id] || 0);
    const y = Math.ceil(a[id] || 0);
    if (x !== y) lines[id] = { before: x, after: y };
  }
  return { ...day, lines };
}

/** The year of service counted: from the BEFORE feed's first day, 365 days or to the last day of either side. */
const yearWindow = (before, after = null) => {
  const from = before?.range?.start || after?.range?.start || null;
  if (!from) return null;
  const endYear = fm.addDays(from, 364);
  const lastDay = [before?.range?.end, after?.range?.end].filter(Boolean).sort().pop();
  return { from, to: lastDay && lastDay < endYear ? lastDay : endYear };
};

// A change that carries the offer over to new dates (the next weeks or the next year, after the feed before's last
// day) is counted on those dates, and the feed before on the same days 52 weeks earlier (the same weekdays, the same
// season), within its validity: counted on the feed before's year, the dates the change adds would read nothing.
const YEAR_BACK_DAYS = -364;
const EXTENSION_SCAN_DAYS = 800;
/** The first date after `after` the model runs any service on, or null. */
const firstRunAfter = (model, after, until) => {
  const ids = [...model.services.keys()];
  for (let d = fm.addDays(after, 1), i = 0; d <= until && i < EXTENSION_SCAN_DAYS; d = fm.addDays(d, 1), i += 1) if (ids.some((id) => model.runsOn(id, d))) return d;
  return null;
};
/** The windows both sides are counted on: the feed before's year for both, or the dates the feed after adds when it runs past the feed before's validity. */
const windowsOf = (before, after, w) => {
  const end = after?.range?.end;
  const last = before?.range?.end;
  if (!end || !last || end <= last || end <= w.to) return { before: w, after: w };
  const start = firstRunAfter(after, last, end);
  if (!start) return { before: w, after: w };
  const endYear = fm.addDays(start, 364);
  const aw = { from: start, to: end < endYear ? end : endYear };
  const back = { from: fm.addDays(aw.from, YEAR_BACK_DAYS), to: fm.addDays(aw.to, YEAR_BACK_DAYS) };
  const bFrom = before?.range?.start && back.from < before.range.start ? before.range.start : back.from;
  const bTo = before?.range?.end && back.to > before.range.end ? before.range.end : back.to;
  if (bFrom > bTo) return { before: w, after: aw };
  return { before: { from: bFrom, to: bTo }, after: aw };
};

/** Kilometres and hours of a feed over a window (routes summed in id order: the same total everywhere). */
const volumeTotals = (model, from, to) => {
  const v = volumes(model, from, to);
  let km = 0;
  let hours = 0;
  for (const id of [...v.keys()].sort()) {
    km += v.get(id).km;
    hours += v.get(id).hours;
  }
  return { km, hours };
};

/** Per route: km and hours over the window, from each trip × its running dates. */
const volumes = (model, from, to) => drain(volumesSteps(model, from, to));
/** volumes as steps (slices.js). */
const volumesSteps = (model, from, to) => memoSteps(model, `volumes|${from}|${to}`, () => computeVolumes(model, from, to));
const TRIPS_A_STEP = 150;
function* computeVolumes(model, from, to) {
  const daysOf = new Map();
  let k = 0;
  for (const sid of model.services.keys()) {
    daysOf.set(sid, S.activeDates(model, sid).filter((d) => d >= from && d <= to).length);
    if (++k % 200 === 0) yield;
  }
  const out = new Map();
  for (const t of model.trips.values()) {
    if (++k % TRIPS_A_STEP === 0) yield;
    const days = daysOf.get(t.service_id) || 0;
    if (!days || t.first == null) continue;
    const starts = (model.frequencies.get(t.id) || []).reduce((n, f) => n + Math.max(0, Math.ceil((f.end - f.start) / f.headway)), 0) || 1;
    if (!out.has(t.route_id)) out.set(t.route_id, { km: 0, hours: 0, runs: 0, accessible: 0, inaccessible: 0 });
    const v = out.get(t.route_id);
    v.km += fv.tripKm(model, t) * starts * days;
    v.hours += (((t.lastArr ?? t.first) - t.first) / 3600) * starts * days;
    // The runs a wheelchair can board, as trips.wheelchair_accessible says (1 yes, 2 no, else not said).
    v.runs += starts * days;
    const access = String(t.wheelchair ?? "");
    if (access === "1") v.accessible += starts * days;
    else if (access === "2") v.inaccessible += starts * days;
  }
  return out;
}

/** Stops served on a date, and those with frequent service (max gap ≤ 15 min 07–19). */
const stopService = (model, date) => memo(model, `stopService|${date}`, () => computeStopService(model, date));
const computeStopService = (model, date) => {
  const times = new Map();
  if (!date) return { served: new Set(), frequent: new Set() };
  for (const t of model.trips.values()) {
    if (!model.runsOn(t.service_id, date) || t.first == null) continue;
    const offsets = model.frequencies.has(t.id) ? model.frequencies.get(t.id).flatMap((f) => {
      const o = [];
      for (let x = f.start; x < f.end; x += f.headway) o.push(x - t.first);
      return o;
    }) : [0];
    t.stops.forEach((sid, k) => {
      const dep = t.dep[k] ?? t.arr[k];
      if (dep == null) return;
      if (!times.has(sid)) times.set(sid, []);
      for (const off of offsets) times.get(sid).push(dep + off);
    });
  }
  const frequent = new Set();
  for (const [sid, list] of times) {
    const w = list.filter((x) => x >= FREQUENT_FROM - FREQUENT_MAX_GAP_S && x <= FREQUENT_TO + FREQUENT_MAX_GAP_S).sort((a, b) => a - b);
    if (!w.length || w[0] > FREQUENT_FROM || w[w.length - 1] < FREQUENT_TO) continue;
    let ok = true;
    for (let i = 1; i < w.length && ok; i++) if (w[i] - w[i - 1] > FREQUENT_MAX_GAP_S) ok = false;
    if (ok) frequent.add(sid);
  }
  return { served: new Set(times.keys()), frequent };
};

const spanHours = (s) => {
  let first = null;
  let last = null;
  for (const d of Object.values(s?.directions || {})) {
    const a = d.first ? parseFeedTime(d.first) : null;
    const b = d.last ? parseFeedTime(d.last) : null;
    if (a != null && (first == null || a < first)) first = a;
    if (b != null && (last == null || b > last)) last = b;
  }
  return first != null && last != null ? (last - first) / 3600 : null;
};

/**
 * impactOf as steps (slices.js): the volumes and the vehicles of both sides, most of its work, are counted first and
 * kept with the models, where impactOf reads them.
 */
function* impactSteps(before, after, options = {}) {
  const { period = null } = options;
  const w = period || yearWindow(before, after);
  if (!w) return null;
  const windows = period ? { before: w, after: w } : windowsOf(before, after, w);
  for (const [model, like, { from, to }] of [[before, before, windows.before], [after, before, windows.after]]) {
    yield* volumesSteps(model, from, to);
    const day = period ? fleetDate(before) || fleetDate(after) : fleetDate(model);
    yield;
    if (day) for (const interlined of [false, true]) yield* fleetOnSteps(model, day, interlined ? { like, interlined } : { like });
    for (const [, dows] of DAY_TYPES) {
      stopService(model, repDate(model, dows));
      yield;
    }
  }
  return impactOf(before, after, options);
}

/**
 * Over a year of service, each side's day types and vehicles read on its own usual days; or, with `period` ({ from, to,
 * source? }, the dates both feeds hold alone), over those dates, both sides read on one same day of each kind: in a few
 * weeks a change of some of them would move one side's usual day to another kind of week. The answer's `window` then says
 * the dates the period comes from, and `window_after` its own, when they are others.
 */
const impactOf = (before, after, { costPerKm = 4.2, costPerHour = 0, currency = "EUR", period = null } = {}) => {
  const w = period ? { from: period.from, to: period.to } : yearWindow(before, after);
  if (!w) return null;
  const windows = period ? { before: w, after: w } : windowsOf(before, after, w);
  const { from, to } = windows.before;
  const aw = windows.after;
  const ownYears = aw.from !== from || aw.to !== to;
  const vb = volumes(before, from, to);
  const va = volumes(after, aw.from, aw.to);
  // A kind of day only the change runs is read on the change's.
  const dateB = (dows) => repDate(before, dows) || (period ? repDate(after, dows) : null);
  const dateA = (dows) => (period ? dateB(dows) : repDate(after, dows) || dateB(dows));
  const wdB = dateB(DAY_TYPES[0][1]);
  const wdA = dateA(DAY_TYPES[0][1]);
  // Vehicles: THE fleet (see the header) on each side, and the interlined minimum.
  const on = period ? fleetDate(before) || fleetDate(after) : null;
  const fleetB = peakFleet(before, { interlined: true, on });
  const fleetA = peakFleet(after, { interlined: true, like: before, on });
  const flags = [];
  const routes = [];
  const tot = { trips: [0, 0] };
  for (const id of new Set([...before.routes.keys(), ...after.routes.keys()])) {
    const rb = before.routes.get(id);
    const ra = after.routes.get(id);
    const label = (ra || rb).short_name || id;
    const sb = rb && wdB ? routeStats(before, id, wdB) : null;
    const sa = ra && wdA ? routeStats(after, id, wdA) : null;
    const kb = vb.get(id) || { km: 0, hours: 0 };
    const ka = va.get(id) || { km: 0, hours: 0 };
    const fb = Math.ceil(fleetB.by_route[id] || 0);
    const fa = Math.ceil(fleetA.by_route[id] || 0);
    tot.trips[0] += sb?.trips || 0;
    tot.trips[1] += sa?.trips || 0;
    const r = { id, label, status: !rb ? "added" : !ra ? "removed" : "kept", km: pair(kb.km, ka.km), hours: pair(kb.hours, ka.hours, 1), fleet: pair(fb, fa), span_weekday: pair(spanHours(sb) || 0, spanHours(sa) || 0, 1), flags: [] };
    const hadService = kb.km > 0;
    const hasService = ka.km > 0;
    if (!rb || (!hadService && hasService)) r.flags.push("route_added");
    else if (!ra || (hadService && !hasService)) r.flags.push("route_removed");
    else {
      if (r.hours.pct != null && Math.abs(r.hours.pct) >= MAJOR_PCT) r.flags.push("revenue_hours_25");
      if (r.km.pct != null && Math.abs(r.km.pct) >= MAJOR_PCT) r.flags.push("route_km_25");
      if (Math.abs(r.span_weekday.delta) >= MAJOR_SPAN_H) r.flags.push("span_4h");
    }
    for (const code of r.flags) flags.push({ code, route: id, label });
    if (r.status !== "kept" || r.km.delta || r.hours.delta || r.fleet.delta || r.span_weekday.delta) routes.push(r);
  }
  // Stops: all service, per day type, frequent service.
  const servedAll = (model) => new Set([...model.patterns.values()].flatMap((p) => p.stops));
  const allB = servedAll(before);
  const allA = servedAll(after);
  const name = (id) => after.stops.get(id)?.name || before.stops.get(id)?.name || id;
  const lost = [...allB].filter((s) => !allA.has(s)).map((id) => ({ id, name: name(id) }));
  const gained = [...allA].filter((s) => !allB.has(s)).map((id) => ({ id, name: name(id) }));
  const lostDays = [];
  let frequent = { before: 0, after: 0 };
  const lostFrequent = [];
  for (const [day, dows] of DAY_TYPES) {
    const db = dateB(dows);
    if (!db) continue;
    const x = stopService(before, db);
    const y = stopService(after, dateA(dows));
    for (const s of x.served) if (!y.served.has(s) && allA.has(s)) lostDays.push({ id: s, name: name(s), day });
    if (day === "weekday") {
      frequent = { before: x.frequent.size, after: y.frequent.size };
      for (const s of x.frequent) if (!y.frequent.has(s)) lostFrequent.push({ id: s, name: name(s) });
    }
  }
  for (const s of lost) flags.push({ code: "stop_unserved", stop: s.id, name: s.name });
  const tb = volumeTotals(before, from, to);
  const ta = volumeTotals(after, aw.from, aw.to);
  const interlined = pair(fleetB.fleet_min_interlined, fleetA.fleet_min_interlined);
  // Each side on its own year: THE fleet on each side's own day is the comparison, no day of the one year the other runs.
  const onChange = ownYears ? null : changedDayFleet(before, after, from, to, fleetB.date, fleetA.vehicles - fleetB.vehicles);
  const days = (x) => require("./calendars").rangeDates(x.from, x.to).length;
  const moved = period?.source && (period.source.from !== from || period.source.to !== to);
  return {
    window: moved ? { from: period.source.from, to: period.source.to, days: days({ from, to }) } : { from, to, days: days({ from, to }) },
    ...(moved ? { window_after: { from, to, days: days({ from, to }) } } : {}),
    ...(ownYears ? { window_after: { from: aw.from, to: aw.to, days: days(aw) } } : {}),
    currency,
    assumptions: { cost_per_km: costPerKm, cost_per_hour: costPerHour, fleet: fleetB.definition },
    fleet_dates: { before: fleetB.date, after: fleetA.date },
    fleet_basis: fleetB.basis,
    ...(fleetB.operator ? { fleet_operator: { date: fleetB.date, vehicles: fleetB.operator.vehicles, blocks: fleetB.operator.blocks } } : {}),
    totals: {
      km: pair(tb.km, ta.km),
      hours: pair(tb.hours, ta.hours),
      // Costed on the kilometres and hours shown: a cost is the product anyone makes of them, the offer's own.
      cost: pair(round(tb.km) * costPerKm + round(tb.hours) * costPerHour, round(ta.km) * costPerKm + round(ta.hours) * costPerHour),
      fleet: pair(fleetB.vehicles, fleetA.vehicles),
      ...(onChange ? { fleet_on_change: onChange } : {}),
      fleet_min_interlined: interlined,
      fleet_interlined: interlined, // deprecated name of fleet_min_interlined
      trips_weekday: pair(tot.trips[0], tot.trips[1]),
      frequent_stops: pair(frequent.before, frequent.after),
    },
    routes: routes.sort((a, b) => Math.abs(b.km.delta) - Math.abs(a.km.delta)),
    stops: { lost, gained, lost_days: lostDays.slice(0, 200), lost_frequent: lostFrequent.slice(0, 200) },
    flags,
  };
};

module.exports = { impactOf, impactSteps, peakFleet, fleetDate, fleetOnChange, fleetOnChangeSteps, changedRuns, yearWindow, volumeTotals, FLEET_DEFINITION, _internals: { volumes, volumesSteps, stopService, spanHours, MAJOR_PCT, MAJOR_SPAN_H } };
