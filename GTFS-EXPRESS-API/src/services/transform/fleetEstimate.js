/**
 * A feed's vehicles when it publishes no blocks (trips.block_id): an estimate. A vehicle leaves again two minutes
 * after it arrives, or at once when a run leaves the place it stands at within a minute; it waits as long as the day
 * asks; it takes another line only where it stands, and only a line of its family: its mode, its agency and its kind
 * (regular, school, on demand), read from what the feed carries, never from a name. Each line's own figure is what it
 * needs alone, so the lines add up to more than the network. The rule is calibrated on the public feeds that do
 * publish their blocks (eval/tools/fleet-bench.cjs).
 */

"use strict";

const { memo, _internals: { dowOf, addDays } } = require("./feedModel");
const { minFleet } = require("./blocking");

const ESTIMATE = { layover: { min_min: 2, pct: 0 }, throughS: 60, maxWaitMin: 48 * 60 };

const WINDOW_DAYS = 400;
// A weekday regime runs another offer when its trips differ from the main one's by this share at least.
const OTHER_OFFER = 0.1;
const MIN_REGIME_DATES = 5;
// A line is on demand when this share of its trips has a call to book by phone.
const BOOKED_TRIP_SHARE = 0.5;
const ON_DEMAND_TYPE = "715";
const SCHOOL_TYPE = "712";

/** The dates of the feed's window by the services that run trips on them: key → { services, trips, dates }. */
const regimesOf = (model) =>
  memo(model, "fleetEstimate.regimes", () => {
    const tripsOf = new Map();
    for (const t of model.trips.values()) if (t.first != null) tripsOf.set(t.service_id, (tripsOf.get(t.service_id) || 0) + 1);
    const services = [...tripsOf.keys()].sort();
    const regimes = new Map();
    if (!model.range?.start) return regimes;
    const end = addDays(model.range.start, WINDOW_DAYS - 1);
    const last = model.range.end && model.range.end < end ? model.range.end : end;
    for (let d = model.range.start; d <= last; d = addDays(d, 1)) {
      const on = services.filter((s) => model.runsOn(s, d));
      if (!on.length) continue;
      const key = on.join("|");
      if (!regimes.has(key)) regimes.set(key, { key, services: on, trips: on.reduce((n, s) => n + tripsOf.get(s), 0), dates: [] });
      regimes.get(key).dates.push(d);
    }
    return regimes;
  });

/**
 * The feed's day types, each a regime with the date standing for it: { week, holidays, saturday, sunday }. The week
 * and the holidays are the two regimes most weekdays run when their offers differ, the fuller one the week.
 */
const dayTypesOf = (model) =>
  memo(model, "fleetEstimate.dayTypes", () => {
    const weekend = model.weekend || ["sat", "sun"];
    const regimes = [...regimesOf(model).values()];
    const top = (keep, among = regimes) => {
      let best = null;
      for (const r of among) {
        const dates = r.dates.filter((d) => keep(dowOf(d)));
        if (dates.length && (!best || dates.length > best.days)) best = { ...r, date: dates[Math.floor(dates.length / 2)], days: dates.length };
      }
      return best;
    };
    const isWeekday = (dow) => !weekend.includes(dow);
    const out = { week: top(isWeekday), holidays: null };
    if (out.week) {
      const others = regimes.filter((r) => r.key !== out.week.key && r.dates.filter((d) => isWeekday(dowOf(d))).length >= MIN_REGIME_DATES && Math.abs(r.trips - out.week.trips) >= OTHER_OFFER * out.week.trips);
      out.holidays = top(isWeekday, others);
      if (out.holidays && out.holidays.trips > out.week.trips) [out.week, out.holidays] = [out.holidays, out.week];
    }
    out.saturday = top((dow) => dow === "sat");
    out.sunday = top((dow) => dow === "sun");
    return out;
  });

/**
 * Each line's { kind, mode, agency, family }. On demand: its route_type says so, or most of its trips have a call to
 * book by phone. School: its route_type says so, or it never runs a weekend and is absent from the weekdays of a
 * lighter offer (the holidays). Regular otherwise.
 */
const familiesOf = (model) =>
  memo(model, "fleetEstimate.families", () => {
    const weekend = model.weekend || ["sat", "sun"];
    const lines = new Map();
    for (const t of model.trips.values()) {
      if (t.first == null) continue;
      if (!lines.has(t.route_id)) lines.set(t.route_id, { services: new Set(), trips: 0, booked: 0 });
      const line = lines.get(t.route_id);
      line.services.add(t.service_id);
      line.trips += 1;
      if ((t.flex || []).some(([, pickup, dropOff]) => pickup === "2" || dropOff === "2")) line.booked += 1;
    }
    const { week } = dayTypesOf(model);
    const lighter = [];
    const weekends = [];
    for (const r of regimesOf(model).values()) {
      if (r.dates.some((d) => weekend.includes(dowOf(d)))) weekends.push(r);
      if (week && r.key !== week.key && r.dates.length >= MIN_REGIME_DATES && r.trips <= (1 - OTHER_OFFER) * week.trips && r.dates.some((d) => !weekend.includes(dowOf(d)))) lighter.push(r);
    }
    const runsIn = (line, regimes) => regimes.some((r) => r.services.some((s) => line.services.has(s)));
    const out = {};
    for (const [id, line] of lines) {
      const route = model.routes.get(id) || {};
      const type = String(route.type ?? "");
      let kind = "regular";
      if (type === ON_DEMAND_TYPE || line.booked >= BOOKED_TRIP_SHARE * line.trips) kind = "on_demand";
      else if (type === SCHOOL_TYPE || (lighter.length && !runsIn(line, weekends) && !runsIn(line, lighter))) kind = "school";
      const mode = route.mode || "bus";
      const agency = route.agency_id || "";
      out[id] = { kind, mode, agency, family: `${mode}|${agency}|${kind}` };
    }
    return out;
  });

/**
 * The day's vehicles: { vehicles, apart, by_route, blocks, deadhead_km, trips }. `apart` is the count with each line
 * on its own vehicles, which `by_route` and `blocks` detail. `like`: the feed a changed one comes from, whose
 * families count it, so that both sides of a change share vehicles alike.
 */
const estimateFleet = (model, date, { routes = null, like = model } = {}) => {
  const apart = minFleet(model, date, { interline: false, ...(routes ? { routes } : {}), ...ESTIMATE });
  if (Object.keys(apart.by_route).length < 2) return { ...apart, apart: apart.vehicles };
  const families = like === model ? familiesOf(model) : { ...familiesOf(model), ...familiesOf(like) };
  const groupOf = {};
  for (const id of Object.keys(apart.by_route).sort()) if (families[id]) groupOf[id] = families[id].family;
  const shared = minFleet(model, date, { interline: "groups", groupOf, changeInPlace: true, countOnly: true, ...(routes ? { routes } : {}), ...ESTIMATE });
  return { ...apart, vehicles: shared.vehicles, apart: apart.vehicles };
};

/** fleetPractice.fleetOn's answer for a feed whose blocks say nothing. */
const fleetWithoutBlocks = (model, date, { like = model, routes = null, interlined = false } = {}) => ({
  // Any line after any other is a far larger graph: it keeps the bound on the wait.
  ...(interlined ? minFleet(model, date, { countOnly: true, layover: ESTIMATE.layover, throughS: ESTIMATE.throughS }) : estimateFleet(model, date, { routes, like })),
  shared: {},
  basis: "default",
  operator: null,
});

module.exports = { fleetWithoutBlocks, estimateFleet, familiesOf, dayTypesOf, regimesOf, ESTIMATE };
