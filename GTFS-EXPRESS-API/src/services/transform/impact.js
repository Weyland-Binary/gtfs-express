/**
 * What a change costs to run and who it affects, before → after, in the figures an operating
 * contract amendment or an equity review asks for.
 *
 * Kilometres and hours are exact over the counted year (the BEFORE feed's first 365 days): every
 * trip × the dates its service really runs × its departures when frequency-based, never a
 * weekday × 365 guess; budget_max (feedView.feedOperations) counts the same figures.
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

const { routeStats, memo, _internals: fm } = require("./feedModel");
const { parseFeedTime } = require("../../utils/time");
const { _internals: fv } = require("./feedView");
const S = require("./scope");
const { fleetOn } = require("./fleetPractice");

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

const round = (x, n = 0) => Math.round(x * 10 ** n) / 10 ** n;
const pair = (a, b, n = 0) => ({ before: round(a, n), after: round(b, n), delta: round(b - a, n), pct: a ? round(((b - a) / a) * 100, 1) : b ? null : 0 });
const repDate = (model, dows) => dows.map((d) => model.representative[d]).find(Boolean) || null;

const FLEET_DEFINITION = "vehicles needed on the busiest weekday, estimated since the feed publishes no vehicle blocks: a layover of 2 minutes, a vehicle taking another line only where it stands";
const FLEET_DEFINITION_BLOCKS = "vehicles needed on the busiest weekday, counted with the layovers and the shared lines the feed's own blocks show";
const definitionOf = (basis) => (basis === "blocks" ? FLEET_DEFINITION_BLOCKS : FLEET_DEFINITION);

/** The day THE fleet is measured on: the representative weekday with the most runs (frequency departures counted). */
const fleetDate = (model) =>
  memo(model, "fleetDate", () => {
    const weekend = model.weekend || ["sat", "sun"];
    let best = null;
    for (const dow of ["tue", "wed", "thu", "mon", "fri", "sat", "sun"].filter((d) => !weekend.includes(d))) {
      const d = model.representative?.[dow];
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
 * `operator` what the feed's own blocks show that day, when every run sits in one.
 */
const peakFleet = (model, { interlined = false, like = model } = {}) => {
  const date = fleetDate(model);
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
const changedDayFleet = (before, after, from, to, fleetDay, fleetDelta) => {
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
  for (const [sid, n] of changed(after, before)) tally(S.activeDates(after, sid), n);
  for (const [sid, n] of changed(before, after)) tally(S.activeDates(before, sid), n);
  // A calendar changed under unchanged trips: the dates one side runs and the other does not.
  const tripsOf = (model) => {
    const n = new Map();
    for (const t of model.trips.values()) n.set(t.service_id, (n.get(t.service_id) || 0) + 1);
    return n;
  };
  const nb = tripsOf(before);
  const na = tripsOf(after);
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
  const out = { date, ...pair(fleetOn(before, date).vehicles, fleetOn(after, date, { like: before }).vehicles) };
  return out.delta === fleetDelta ? null : out;
};

/**
 * The change's own day for the offer: both sides' fleet that day, and the lines whose vehicles move on it. Null when
 * THE fleet already says it.
 */
const fleetOnChange = (before, after, window) => {
  if (!window) return null;
  const fleetB = peakFleet(before);
  const fleetA = peakFleet(after, { like: before });
  const day = changedDayFleet(before, after, window.from, window.to, fleetB.date, fleetA.vehicles - fleetB.vehicles);
  if (!day) return null;
  const b = fleetOn(before, day.date).by_route || {};
  const a = fleetOn(after, day.date, { like: before }).by_route || {};
  const lines = {};
  for (const id of new Set([...Object.keys(b), ...Object.keys(a)])) {
    const x = Math.ceil(b[id] || 0);
    const y = Math.ceil(a[id] || 0);
    if (x !== y) lines[id] = { before: x, after: y };
  }
  return { ...day, lines };
};

/** The year of service counted: from the BEFORE feed's first day, 365 days or to the last day of either side. */
const yearWindow = (before, after = null) => {
  const from = before?.range?.start || after?.range?.start || null;
  if (!from) return null;
  const endYear = fm.addDays(from, 364);
  const lastDay = [before?.range?.end, after?.range?.end].filter(Boolean).sort().pop();
  return { from, to: lastDay && lastDay < endYear ? lastDay : endYear };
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
const volumes = (model, from, to) => memo(model, `volumes|${from}|${to}`, () => computeVolumes(model, from, to));
const computeVolumes = (model, from, to) => {
  const daysOf = new Map();
  for (const sid of model.services.keys()) daysOf.set(sid, S.activeDates(model, sid).filter((d) => d >= from && d <= to).length);
  const out = new Map();
  for (const t of model.trips.values()) {
    const days = daysOf.get(t.service_id) || 0;
    if (!days || t.first == null) continue;
    const starts = (model.frequencies.get(t.id) || []).reduce((n, f) => n + Math.max(0, Math.ceil((f.end - f.start) / f.headway)), 0) || 1;
    if (!out.has(t.route_id)) out.set(t.route_id, { km: 0, hours: 0 });
    const v = out.get(t.route_id);
    v.km += fv.tripKm(model, t) * starts * days;
    v.hours += (((t.lastArr ?? t.first) - t.first) / 3600) * starts * days;
  }
  return out;
};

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

const impactOf = (before, after, { costPerKm = 4.2, costPerHour = 0, currency = "EUR" } = {}) => {
  const w = yearWindow(before, after);
  if (!w) return null;
  const { from, to } = w;
  const vb = volumes(before, from, to);
  const va = volumes(after, from, to);
  const wdB = repDate(before, DAY_TYPES[0][1]);
  const wdA = repDate(after, DAY_TYPES[0][1]) || wdB;
  // Vehicles: THE fleet (see the header) on each side, and the interlined minimum.
  const fleetB = peakFleet(before, { interlined: true });
  const fleetA = peakFleet(after, { interlined: true, like: before });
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
    const db = repDate(before, dows);
    if (!db) continue;
    const x = stopService(before, db);
    const y = stopService(after, repDate(after, dows) || db);
    for (const s of x.served) if (!y.served.has(s) && allA.has(s)) lostDays.push({ id: s, name: name(s), day });
    if (day === "weekday") {
      frequent = { before: x.frequent.size, after: y.frequent.size };
      for (const s of x.frequent) if (!y.frequent.has(s)) lostFrequent.push({ id: s, name: name(s) });
    }
  }
  for (const s of lost) flags.push({ code: "stop_unserved", stop: s.id, name: s.name });
  const tb = volumeTotals(before, from, to);
  const ta = volumeTotals(after, from, to);
  const interlined = pair(fleetB.fleet_min_interlined, fleetA.fleet_min_interlined);
  const onChange = changedDayFleet(before, after, from, to, fleetB.date, fleetA.vehicles - fleetB.vehicles);
  return {
    window: { from, to, days: require("./calendars").rangeDates(from, to).length },
    currency,
    assumptions: { cost_per_km: costPerKm, cost_per_hour: costPerHour, fleet: fleetB.definition },
    fleet_dates: { before: fleetB.date, after: fleetA.date },
    fleet_basis: fleetB.basis,
    ...(fleetB.operator ? { fleet_operator: { date: fleetB.date, vehicles: fleetB.operator.vehicles, blocks: fleetB.operator.blocks } } : {}),
    totals: {
      km: pair(tb.km, ta.km),
      hours: pair(tb.hours, ta.hours),
      cost: pair(tb.km * costPerKm + tb.hours * costPerHour, ta.km * costPerKm + ta.hours * costPerHour),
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

module.exports = { impactOf, peakFleet, fleetDate, fleetOnChange, yearWindow, volumeTotals, FLEET_DEFINITION, _internals: { volumes, stopService, spanHours, MAJOR_PCT, MAJOR_SPAN_H } };
