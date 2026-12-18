/**
 * Vehicle blocks. The fewest vehicles running a day's trips: a vehicle runs j after i when
 * arr(i) + layover(i) + dead running(end of i → start of j) ≤ dep(j), and the minimum is the minimum path cover,
 * n − maximum bipartite matching (Hopcroft–Karp), the matching giving the blocks.
 * After a step re-times trips, their blocks must stay feasible the way the canonical validator reads them: a trip
 * runs from its arrival at its first stop to its departure from its last, and two trips of a block sharing a date
 * may not overlap. A link left broken is never silent: it blocks the step that broke it.
 */

"use strict";

const { haversineMeters } = require("../../utils/geoUtils");
const G = require("./gtfsOps");
const S = require("./scope");
const runtime = require("./runtime");
const { tr } = require("./i18n");
const { tripsOfRoute } = require("./feedModel");
const { formatTime, parseFeedTime } = require("../../utils/time");
const { drain } = require("./slices");

// interline "groups" lets a vehicle change line only inside a group (groupOf: route → group); layoverByRoute (route →
// minutes) is a line's own layover in place of the rule. changeInPlace: a vehicle changes line only where it stands, no
// dead run. throughS: a run leaving the place another ends at within that many seconds is its continuation, whatever
// the layover; throughPairs (keys of throughKey) limits that to the pairs of lines named.
const DEFAULTS = { interline: true, layover: { min_min: 5, pct: 0.12 }, deadheadKmh: 25, maxWaitMin: 240, maxDeadheadKm: 15, detour: 1.3, sameStopM: 200, changeInPlace: false, throughS: null };

const throughKey = (from, to) => `${from}\u0000${to}`;

/** One run per trip, and per departure of a frequency-based trip. */
const runsOn = (model, date, routes) => {
  const out = [];
  const on = new Map();
  for (const t of model.trips.values()) {
    if (routes && !routes.has(t.route_id)) continue;
    if (!on.has(t.service_id)) on.set(t.service_id, model.runsOn(t.service_id, date));
    if (!on.get(t.service_id) || t.first == null || t.lastArr == null) continue;
    const from = t.stops[0];
    const to = t.stops[t.stops.length - 1];
    const f = model.frequencies.get(t.id);
    const lead = (t.start ?? t.first) - t.first; // ≤ 0: the dwell at the origin, when the feed publishes one
    if (f && f.length) {
      for (const w of f) for (let s = w.start; s < w.end; s += w.headway) out.push({ trip: t.id, route: t.route_id, dep: s, start: s + lead, arr: s + (t.lastArr - t.first), from, to });
    } else out.push({ trip: t.id, route: t.route_id, dep: t.first, start: t.first + lead, arr: t.lastArr, from, to });
  }
  return out.sort((a, b) => a.dep - b.dep || a.arr - b.arr);
};

/** Hopcroft–Karp on adjacency lists (left i → right j). */
const maxMatching = (adj, n) => drain(maxMatchingSteps(adj, n));

/** maxMatching as steps: a pause between its phases and every few thousand searches. */
function* maxMatchingSteps(adj, n) {
  const INF = 1e9;
  const matchL = new Int32Array(n).fill(-1);
  const matchR = new Int32Array(n).fill(-1);
  const dist = new Int32Array(n);
  const bfs = function* () {
    const q = [];
    let found = false;
    let edges = 0;
    for (let u = 0; u < n; u++) {
      if (matchL[u] === -1) {
        dist[u] = 0;
        q.push(u);
      } else dist[u] = INF;
    }
    for (let h = 0; h < q.length; h++) {
      const u = q[h];
      edges += adj[u].length;
      if (edges > EDGES_A_STEP) {
        edges = 0;
        yield;
      }
      for (const v of adj[u]) {
        const w = matchR[v];
        if (w === -1) found = true;
        else if (dist[w] === INF) {
          dist[w] = dist[u] + 1;
          q.push(w);
        }
      }
    }
    return found;
  };
  const dfs = (u) => {
    // Iterative DFS with an explicit stack (deep chains on big networks).
    const stack = [[u, 0]];
    const path = [];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const [x, i] = top;
      if (i >= adj[x].length) {
        dist[x] = INF;
        stack.pop();
        path.pop();
        continue;
      }
      top[1] += 1;
      const v = adj[x][i];
      const w = matchR[v];
      if (w === -1) {
        path.push([x, v]);
        for (const [a, b] of path) {
          matchL[a] = b;
          matchR[b] = a;
        }
        return true;
      }
      if (dist[w] === dist[x] + 1) {
        path.push([x, v]);
        stack.push([w, 0]);
      }
    }
    return false;
  };
  // A greedy start (each run takes its first free successor) leaves few augmenting phases.
  for (let u = 0; u < n; u++) {
    for (const v of adj[u]) {
      if (matchR[v] === -1) {
        matchL[u] = v;
        matchR[v] = u;
        break;
      }
    }
  }
  while (yield* bfs()) {
    yield;
    for (let u = 0; u < n; u++) {
      if (matchL[u] === -1) dfs(u);
      if (u % SEARCHES_A_STEP === SEARCHES_A_STEP - 1) yield;
    }
  }
  return matchL;
}

const SEARCHES_A_STEP = 4000;
const EDGES_A_STEP = 400000;

/** The first position of a sorted list holding a value of at least `min`. */
const firstAtLeast = (list, min) => {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < min) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/**
 * The runs a run may be followed by, in the day's order from `from` on: those of its line, of its pool (the lines a
 * vehicle may change between), or with changeInPlace its line's and those of its pool leaving where it ends. The
 * runs the scan of every later run keeps, read from lists by line, pool and terminus: the scan compared every pair.
 */
const candidatesOf = ({ n, deps, lineOf, poolOf, firstEnd, ends, place, zero, changeInPlace, sameStopM }) => {
  const group = (keyOf) => {
    const lists = new Map();
    for (let j = 0; j < n; j++) {
      const k = keyOf(j);
      if (k < 0) continue;
      if (!lists.has(k)) lists.set(k, []);
      lists.get(k).push(j);
    }
    for (const [k, list] of lists) lists.set(k, Int32Array.from(list));
    return lists;
  };
  const none = new Int32Array(0);
  const from = (list, min) => (list ? list.subarray(firstAtLeast(list, min)) : none);
  const byPool = group((j) => poolOf[j]);
  // One pool of every run: the day's order itself.
  if (!changeInPlace && byPool.size === 1 && byPool.values().next().value.length === n) {
    const all = byPool.values().next().value;
    return (i, end, min) => all.subarray(min);
  }
  const byLine = group((j) => lineOf[j]);
  if (!changeInPlace) return (i, end, min) => from(poolOf[i] >= 0 ? byPool.get(poolOf[i]) : byLine.get(lineOf[i]), min);
  // The termini a vehicle stands at with no dead run from `end`: its place, or within sameStopM, read by latitude.
  const byStart = group((j) => firstEnd[j]);
  const starts = [...byStart.keys()];
  const byPlace = new Map();
  for (const e of starts) {
    const p = place(e);
    if (!byPlace.has(p)) byPlace.set(p, []);
    byPlace.get(p).push(e);
  }
  const located = starts.filter((e) => ends[e].stop?.lat != null).sort((x, y) => ends[x].stop.lat - ends[y].stop.lat);
  const lats = Float64Array.from(located, (e) => ends[e].stop.lat);
  // A degree of latitude is at least 110 km: a margin over sameStopM metres.
  const span = (sameStopM / 110000) * 1.01;
  const near = new Map();
  const nearOf = (end) => {
    if (near.has(end)) return near.get(end);
    const found = new Set(byPlace.get(place(end)) || []);
    const lat = ends[end].stop?.lat;
    if (lat != null) for (let k = firstAtLeast(lats, lat - span); k < lats.length && lats[k] <= lat + span; k++) found.add(located[k]);
    const out = [...found].filter((e) => zero(end, e));
    near.set(end, out);
    return out;
  };
  return (i, end, min, last) => {
    const line = lineOf[i];
    const pool = poolOf[i];
    const own = from(byLine.get(line), min);
    if (pool < 0) return own;
    const out = [];
    for (const e of nearOf(end)) {
      const list = from(byStart.get(e), min);
      for (let k = 0; k < list.length && deps[list[k]] <= last; k++) if (lineOf[list[k]] !== line && poolOf[list[k]] === pool) out.push(list[k]);
    }
    if (!out.length) return own;
    for (let k = 0; k < own.length && deps[own[k]] <= last; k++) out.push(own[k]);
    return Int32Array.from(out).sort();
  };
};

/**
 * The lines a vehicle can never pass between are counted apart: the matching of a day is the sum of its parts' own,
 * each part the same as the whole day's matching restricted to it. A part is a line, or the lines a vehicle may change
 * between (a pool; with changeInPlace, the lines of a pool joined where one ends at a place another leaves from). A
 * part is kept by its lines and the services they run that day, so that the days of a period running the same part
 * alike count it once.
 */
// Off only for the test that holds the parts to the whole day's matching.
const split = { on: true };

const partsOf = (model, runs, o) => {
  const groupOf = o.interline === "groups" ? o.groupOf || {} : null;
  if (!split.on || (!groupOf && o.interline !== false)) return [runs];
  const keyOf = (route) => (groupOf && groupOf[route] != null ? `p${groupOf[route]}` : `l${route}`);
  const byKey = new Map();
  for (const r of runs) {
    const k = keyOf(r.route);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(r);
  }
  if (!o.changeInPlace) return [...byKey.values()];
  const parts = [];
  for (const pool of byKey.values()) {
    const lines = new Set(pool.map((r) => r.route));
    if (lines.size === 1) {
      parts.push(pool);
      continue;
    }
    // A run of one line followed by a run of another only where it stands: the lines meeting at a place are joined.
    const parent = new Map([...lines].map((l) => [l, l]));
    const find = (x) => {
      let root = x;
      while (parent.get(root) !== root) root = parent.get(root);
      parent.set(x, root);
      return root;
    };
    const startsAt = new Map();
    for (const r of pool) {
      if (!startsAt.has(r.from)) startsAt.set(r.from, new Set());
      startsAt.get(r.from).add(r.route);
    }
    const starts = [...startsAt.keys()];
    const placeOf = (id) => model.stops.get(id)?.parent || id;
    const byPlace = new Map();
    for (const s of starts) {
      const p = placeOf(s);
      if (!byPlace.has(p)) byPlace.set(p, []);
      byPlace.get(p).push(s);
    }
    const located = starts.filter((s) => model.stops.get(s)?.lat != null).sort((a, b) => model.stops.get(a).lat - model.stops.get(b).lat);
    const lats = Float64Array.from(located, (s) => model.stops.get(s).lat);
    const span = (o.sameStopM / 110000) * 1.01;
    const endsSeen = new Map();
    for (const r of pool) {
      if (!endsSeen.has(r.to)) endsSeen.set(r.to, new Set());
      endsSeen.get(r.to).add(r.route);
    }
    for (const [end, fromLines] of endsSeen) {
      const near = new Set(byPlace.get(placeOf(end)) || []);
      const x = model.stops.get(end);
      if (x?.lat != null) for (let k = firstAtLeast(lats, x.lat - span); k < lats.length && lats[k] <= x.lat + span; k++) near.add(located[k]);
      for (const s of near) {
        const y = model.stops.get(s);
        const zero = s === end || placeOf(s) === placeOf(end) || (x?.lat != null && y?.lat != null && haversineMeters(x.lat, x.lon, y.lat, y.lon) <= o.sameStopM);
        if (!zero) continue;
        const [first] = fromLines;
        for (const l of fromLines) parent.set(find(l), find(first));
        for (const l of startsAt.get(s)) parent.set(find(l), find(first));
      }
    }
    const byRoot = new Map();
    for (const r of pool) {
      const root = find(r.route);
      if (!byRoot.has(root)) byRoot.set(root, []);
      byRoot.get(root).push(r);
    }
    parts.push(...byRoot.values());
  }
  return parts;
};

/** The services each line runs its trips under, sorted. */
const servicesOfLines = (model) =>
  require("./feedModel").memo(model, "blocking.servicesOfLines", () => {
    const out = new Map();
    for (const t of model.trips.values()) {
      if (!out.has(t.route_id)) out.set(t.route_id, new Set());
      out.get(t.route_id).add(t.service_id);
    }
    for (const [route, set] of out) out.set(route, [...set].sort());
    return out;
  });

/** The position of each trip in the feed's order, which breaks the day's ties between runs leaving and arriving together. */
const tripRanks = (model) =>
  require("./feedModel").memo(model, "blocking.tripRanks", () => {
    const out = new Map();
    let k = 0;
    for (const id of model.trips.keys()) out.set(id, k++);
    return out;
  });

// The scan pauses after looking at this many candidates, and the matching between its phases.
const CANDIDATES_A_STEP = 150000;

/** One part's matching: { n, matched, blocks: [{ head: run, trips, links: [metres] }] } (no blocks with countOnly). */
function* solvePart(model, runs, o) {
  const n = runs.length;
  // Termini as integers and their dead-running distances in a matrix, filled on demand.
  const place = (id) => model.stops.get(id)?.parent || id;
  const idOf = new Map();
  const ends = [];
  const intern = (stopId) => {
    if (!idOf.has(stopId)) {
      idOf.set(stopId, ends.length);
      ends.push({ place: place(stopId), stop: model.stops.get(stopId) });
    }
    return idOf.get(stopId);
  };
  const firstEnd = new Int32Array(n);
  const lastEnd = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    firstEnd[i] = intern(runs[i].from);
    lastEnd[i] = intern(runs[i].to);
  }
  const P = ends.length;
  const matrix = P <= 3000 ? new Float64Array(P * P).fill(-1) : null;
  const other = matrix ? null : new Map();
  const distance = (a, b) => {
    if (a === b || ends[a].place === ends[b].place) return 0;
    const x = ends[a].stop;
    const y = ends[b].stop;
    const m = x && y && x.lat != null && y.lat != null ? haversineMeters(x.lat, x.lon, y.lat, y.lon) : Infinity;
    return m <= o.sameStopM ? 0 : m * o.detour;
  };
  const deadheadIdx = (a, b) => {
    const k = a * P + b;
    if (matrix) {
      if (matrix[k] < 0) matrix[k] = distance(a, b);
      return matrix[k];
    }
    if (!other.has(k)) other.set(k, distance(a, b));
    return other.get(k);
  };
  const speed = (o.deadheadKmh * 1000) / 3600;
  const maxWait = o.maxWaitMin * 60;
  const maxDead = o.maxDeadheadKm * 1000;
  const adj = new Array(n);
  const ownLayover = o.layoverByRoute || {};
  const groupOf = o.interline === "groups" ? o.groupOf || {} : null;
  const throughPairs = Array.isArray(o.throughPairs) ? new Set(o.throughPairs) : null;
  const through = (i, j) => !throughPairs || throughPairs.has(throughKey(runs[i].route, runs[j].route));
  // Lines and the groups a vehicle may change line in as integers, the times in typed arrays.
  const deps = new Float64Array(n);
  const starts = new Float64Array(n);
  const lineOf = new Int32Array(n);
  const poolOf = new Int32Array(n).fill(-1);
  const lineIds = new Map();
  const poolIds = new Map();
  for (let i = 0; i < n; i++) {
    const r = runs[i];
    deps[i] = r.dep;
    starts[i] = r.start;
    if (!lineIds.has(r.route)) lineIds.set(r.route, lineIds.size);
    lineOf[i] = lineIds.get(r.route);
    if (!groupOf) poolOf[i] = o.interline !== false ? 0 : -1;
    else if (groupOf[r.route] != null) {
      if (!poolIds.has(groupOf[r.route])) poolIds.set(groupOf[r.route], poolIds.size);
      poolOf[i] = poolIds.get(groupOf[r.route]);
    }
  }
  const later = candidatesOf({ n, deps, lineOf, poolOf, firstEnd, ends, place: (e) => ends[e].place, zero: (a, b) => deadheadIdx(a, b) === 0, changeInPlace: Boolean(o.changeInPlace), sameStopM: o.sameStopM });
  let looked = 0;
  for (let i = 0; i < n; i++) {
    if (looked > CANDIDATES_A_STEP) {
      looked = 0;
      yield;
    }
    const r = runs[i];
    const own = ownLayover[r.route];
    const arr = r.arr;
    const ready = arr + (own != null ? own * 60 : Math.max(o.layover.min_min * 60, o.layover.pct * (arr - r.dep)));
    const from = o.throughS != null ? arr : ready;
    const lo = firstAtLeast(deps, from);
    const line = lineOf[i];
    const pool = poolOf[i];
    const last = arr + maxWait;
    const end = lastEnd[i];
    // In place first, as the day runs; then after a dead run, the shortest first: the matching takes the first
    // augmenting edges it finds, so blocks stay compact.
    const inPlace = [];
    const after = [];
    const dead = [];
    // Only a later run of the day's order: a run that ends as it starts never follows itself.
    const list = later(i, end, Math.max(lo, i + 1), last);
    looked += 1 + list.length;
    for (let k = 0; k < list.length; k++) {
      const j = list[k];
      if (deps[j] > last) break;
      const sameLine = lineOf[j] === line;
      if (!sameLine && (pool < 0 || poolOf[j] !== pool)) continue;
      const d = deadheadIdx(end, firstEnd[j]);
      if (!(d <= maxDead)) continue;
      if (d === 0) {
        if (deps[j] < ready ? deps[j] - arr <= o.throughS && through(i, j) : arr <= starts[j]) inPlace.push(j);
        continue;
      }
      if (deps[j] < ready || (o.changeInPlace && !sameLine)) continue;
      // The layover counts up to j's departure; the vehicle is at j's first stop by j's arrival there.
      if (ready + d / speed <= deps[j] && arr + d / speed <= starts[j]) {
        after.push(j);
        dead.push(d);
      }
    }
    if (!after.length) adj[i] = inPlace;
    else if (after.length === 1 || o.countOnly) adj[i] = inPlace.concat(after);
    else {
      const order = after.map((_, k) => k).sort((x, y) => dead[x] - dead[y] || x - y);
      adj[i] = inPlace.concat(order.map((k) => after[k]));
    }
  }
  const matchL = yield* maxMatchingSteps(adj, n);
  let matched = 0;
  for (let i = 0; i < n; i++) if (matchL[i] !== -1) matched += 1;
  if (o.countOnly) return { n, matched, blocks: null };
  const hasPred = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (matchL[i] !== -1) hasPred[matchL[i]] = 1;
  const blocks = [];
  for (let i = 0; i < n; i++) {
    if (hasPred[i]) continue;
    const trips = [];
    const links = [];
    for (let k = i; k !== -1; k = matchL[k]) {
      trips.push(runs[k].trip);
      if (matchL[k] !== -1) links.push(deadheadIdx(lastEnd[k], firstEnd[matchL[k]]));
    }
    blocks.push({ head: runs[i], trips, links });
  }
  return { n, matched, blocks };
}

/** One run per trip, and per departure of a frequency-based trip, in the day's order. */
const runsOfDay = (model, date) => require("./feedModel").memo(model, `blocking.runs|${date}`, () => runsOn(model, date, null));

const minFleet = (model, date, opts = {}) => drain(minFleetSteps(model, date, opts));

/** minFleet as steps (slices.js), for a reader that lets others be answered while it counts. */
const minFleetSteps = (model, date, opts = {}) => require("./feedModel").memoSteps(model, `minFleet|${date}|${JSON.stringify(opts)}`, () => computeMinFleet(model, date, opts));

function* computeMinFleet(model, date, opts = {}) {
  const o = { ...DEFAULTS, ...opts, layover: { ...DEFAULTS.layover, ...(opts.layover || {}) } };
  const routes = opts.routes ? new Set(opts.routes) : null;
  const day = runsOfDay(model, date);
  const runs = routes ? day.filter((r) => routes.has(r.route)) : day;
  const n = runs.length;
  if (!n) return { vehicles: 0, trips: 0, blocks: [], deadhead_km: 0, by_route: {} };
  const solved = `blocking.part|${JSON.stringify({ ...opts, routes: null })}|`;
  const lineServices = servicesOfLines(model);
  const on = new Map();
  const running = (sid) => {
    if (!on.has(sid)) on.set(sid, model.runsOn(sid, date));
    return on.get(sid);
  };
  let matched = 0;
  const blocks = [];
  for (const part of partsOf(model, runs, o)) {
    const lines = [...new Set(part.map((r) => r.route))].sort();
    const services = lines.map((l) => (lineServices.get(l) || []).filter(running).join(",")).join(";");
    const result = yield* require("./feedModel").memoSteps(model, `${solved}${lines.join(",")}|${services}`, () => solvePart(model, part, o));
    matched += result.matched;
    if (result.blocks) blocks.push(...result.blocks);
    yield;
  }
  if (o.countOnly) return { vehicles: n - matched, trips: n, blocks: null, deadhead_km: null, by_route: null };
  // The blocks in the order the day's runs lead them, as one matching of the whole day lists them.
  const rank = tripRanks(model);
  blocks.sort((a, b) => a.head.dep - b.head.dep || a.head.arr - b.head.arr || rank.get(a.head.trip) - rank.get(b.head.trip));
  let deadM = 0;
  const byRoute = {};
  for (const b of blocks) {
    for (const d of b.links) deadM += d;
    const rs = new Set(b.trips.map((id) => model.trips.get(id)?.route_id));
    for (const r of rs) byRoute[r] = (byRoute[r] || 0) + 1 / rs.size;
  }
  for (const k of Object.keys(byRoute)) byRoute[k] = Math.round(byRoute[k] * 10) / 10;
  return { vehicles: blocks.length, trips: n, blocks: blocks.map((b) => b.trips), deadhead_km: Math.round(deadM / 100) / 10, by_route: byRoute };
}

// ── Re-chaining the blocks of re-timed trips ─────────────────────────────

const POLICIES = ["shift_following", "unlink", "keep_arrival"];
const MAX_ROUNDS = 50;
const BLOCKS_HELP = "When a re-timed trip no longer fits before the next trip of its vehicle block (the canonical validator's block_trips_with_overlapping_stop_times) and the layover cannot absorb it: shift_following (that next trip — and the ones after it, as needed — leave later), unlink (the re-timed trip leaves its block: re-cut the vehicle schedules)";
const BLOCKS_PARAM = { name: "blocks", type: "enum", enum: POLICIES.slice(0, 2), required: false, description: `${BLOCKS_HELP}. Asked when needed; a link the layover absorbs is re-chained without asking.` };
const BLOCKS_PARAM_KEEP = { ...BLOCKS_PARAM, enum: POLICIES, description: `${BLOCKS_HELP}, or keep_arrival (the trips keep their arrival time at the terminus and leave earlier). Asked when needed; a link the layover absorbs is re-chained without asking.` };

/** keep_arrival only where the operator can keep the arrival. */
const resolveBlocks = (p, { lang, keepArrival = false } = {}) => {
  if (p.blocks == null || p.blocks === "") return { value: null };
  const options = keepArrival ? POLICIES : POLICIES.slice(0, 2);
  const v = String(p.blocks).trim().toLowerCase();
  if (options.includes(v)) return { value: v };
  return { value: null, ambiguity: { param: "blocks", code: "blocks_invalid", message: tr(lang, "blocking.invalid", { value: String(p.blocks), options: options.join(", ") }), options } };
};

const sec = parseFeedTime;
const hm = runtime.hm;
// A copy a step made of a trip (<trip>~<hash>: a split, a moved date set) was that trip before the step.
const originalOf = (model, id) => model.trips.get(id) || model.trips.get(String(id).replace(/~[0-9a-f]+(_\d+)?$/, "")) || null;
// As the validator reads a trip: arrival at its first stop, departure there, departure from its last.
const spanIn = (t) => (t && t.start != null ? { start: t.start, dep: t.dep[0] ?? t.first, end: t.dep[t.dep.length - 1] ?? t.lastArr ?? t.start } : null);
const intersects = (p, q) => p.start < q.end && q.start < p.end;
const byLink = (a, b) => a.end - b.end || (a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0);

const spanReader = (db) => {
  const rowsOf = db.prepare("SELECT stop_sequence, arrival_time, departure_time FROM stop_times WHERE trip_id = ? ORDER BY CAST(stop_sequence AS INTEGER)");
  return (id) => {
    const rows = rowsOf.all(id);
    const a = rows[0];
    const z = rows[rows.length - 1];
    const start = a ? sec(a.arrival_time) ?? sec(a.departure_time) : null;
    const dep = a ? sec(a.departure_time) ?? sec(a.arrival_time) : null;
    const end = z ? sec(z.departure_time) ?? sec(z.arrival_time) : null;
    return start == null || dep == null || end == null ? null : { start, dep, end, seq: a.stop_sequence };
  };
};

/** Read from the tables for a service the model does not know (one a step created). */
const serviceSharing = (db, model = null) => {
  const dates = new Map();
  const datesOf = (sid) => {
    if (!dates.has(sid)) dates.set(sid, new Set(model && model.services.has(sid) ? S.activeDates(model, sid) : S.datesInDb(db, sid)));
    return dates.get(sid);
  };
  const memo = new Map();
  return (a, b) => {
    if (a === b) return true;
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (!memo.has(k)) {
      const x = datesOf(a);
      memo.set(k, [...datesOf(b)].some((d) => x.has(d)));
    }
    return memo.get(k);
  };
};

/** Whether a trip overlaps another trip of its block on a common date: the block the canonical validator refuses. */
const overlapReader = (db) => {
  const read = spanReader(db);
  const share = serviceSharing(db);
  const row = db.prepare("SELECT block_id, service_id FROM trips WHERE trip_id = ?");
  const mates = db.prepare("SELECT trip_id, service_id FROM trips WHERE block_id = ? AND trip_id <> ?");
  return (id) => {
    const t = row.get(id);
    if (!t || !t.block_id) return false;
    const s = read(id);
    if (!s) return false;
    return mates.all(t.block_id, id).some((m) => {
      if (!share(t.service_id, m.service_id)) return false;
      const o = read(m.trip_id);
      return Boolean(o && o.start < s.end && s.start < o.end);
    });
  };
};

// The links a step broke, per sandbox database, until the engine takes them at the step's end.
const _broken = new WeakMap();
const noteBroken = (db, links, options) => {
  if (!links.length) return;
  const x = _broken.get(db) || { links: new Map(), options };
  for (const l of links) x.links.set(`${l.from}>${l.to}`, l);
  _broken.set(db, x);
};

/**
 * Links the layover absorbs are re-chained (the next trip's arrival at its origin becomes the previous trip's end),
 * the others shifted or unlinked by `policy`, else noted for the engine (takeBroken). An overlap the feed before the
 * step (`model`) already had is not the step's to settle. Frequency-based trips stand outside blocks here.
 */
const rechainBlocks = (db, model, tripIds, { policy = null, options = POLICIES.slice(0, 2) } = {}) => {
  const out = { rechained: [], broken: [], shifted: [], unlinked: [] };
  const ids = [...new Set(tripIds || [])];
  if (!ids.length) return out;
  const freq = db.prepare("SELECT 1 FROM frequencies WHERE trip_id = ? LIMIT 1");
  const tripRow = db.prepare("SELECT block_id, service_id FROM trips WHERE trip_id = ?");
  const moved = new Set();
  const blockIds = new Set();
  for (const id of ids) {
    const r = tripRow.get(id);
    if (!r || r.block_id == null || r.block_id === "" || freq.get(id)) continue;
    moved.add(id);
    blockIds.add(r.block_id);
  }
  if (!moved.size) return out;
  // One scan per 500 blocks: block_id has no index.
  const trips = new Map(); // id → { id, block, service }
  const list = [...blockIds];
  for (let i = 0; i < list.length; i += 500) {
    const chunk = list.slice(i, i + 500);
    for (const r of db.prepare(`SELECT trip_id, block_id, service_id FROM trips WHERE block_id IN (${chunk.map(() => "?").join(", ")})`).all(...chunk)) {
      if (!freq.get(r.trip_id)) trips.set(r.trip_id, { id: r.trip_id, block: r.block_id, service: r.service_id });
    }
  }
  const byBlock = new Map();
  for (const t of trips.values()) (byBlock.get(t.block) || byBlock.set(t.block, []).get(t.block)).push(t);
  const read = spanReader(db);
  const spans = new Map();
  const spanOf = (id) => {
    if (!spans.has(id)) spans.set(id, read(id));
    return spans.get(id);
  };
  const before = (id) => {
    const t = originalOf(model, id);
    const sp = spanIn(t);
    return sp && t.block_id ? { ...sp, block: t.block_id } : null;
  };
  const share = serviceSharing(db, model);
  // (x, y) with y starting after x; a tie of starts goes by id.
  const links = () => {
    const found = new Map();
    for (const id of moved) {
      const t = trips.get(id);
      const me = t ? spanOf(id) : null;
      if (!me) continue;
      for (const o of byBlock.get(t.block) || []) {
        if (o.id === id) continue;
        const other = spanOf(o.id);
        if (!other || !share(t.service, o.service)) continue;
        const [x, y] = me.start < other.start || (me.start === other.start && id < o.id) ? [t, o] : [o, t];
        const sx = spanOf(x.id);
        const sy = spanOf(y.id);
        if (sy.start >= sx.end) continue;
        const bx = before(x.id);
        const by = before(y.id);
        if (bx && by && bx.block === by.block && intersects(bx, by)) continue;
        found.set(`${x.id}>${y.id}`, { block: t.block, from: x.id, to: y.id, end: sx.end, dep: sy.dep });
      }
    }
    return [...found.values()].sort(byLink);
  };
  const { step } = runtime.timePrecision(model);
  const setArrival = db.prepare("UPDATE stop_times SET arrival_time = ? WHERE trip_id = ? AND stop_sequence = ?");
  const setTimes = db.prepare("UPDATE stop_times SET arrival_time = ?, departure_time = ? WHERE trip_id = ? AND stop_sequence = ?");
  const unblock = db.prepare("UPDATE trips SET block_id = NULL WHERE trip_id = ?");
  const shiftedBy = new Map();
  // The policy first (each round may break the next link down the block), then the layover.
  for (let round = 0; ; round++) {
    const all = links();
    const broken = all.filter((l) => l.end > l.dep);
    if (broken.length && (policy === "shift_following" || policy === "unlink") && round < MAX_ROUNDS) {
      if (policy === "unlink") {
        // The earlier trip leaves its block when the step moved both.
        for (const l of broken) {
          const id = moved.has(l.from) ? l.from : l.to;
          if (!trips.has(id)) continue;
          unblock.run(id);
          out.unlinked.push({ trip: id, block: l.block });
          const mates = byBlock.get(l.block);
          mates.splice(mates.findIndex((x) => x.id === id), 1);
          trips.delete(id);
          moved.delete(id);
        }
      } else {
        // Shifted in whole steps of the feed's precision.
        const by = new Map();
        for (const l of broken) by.set(l.to, Math.max(by.get(l.to) || 0, runtime.ceilTo(l.end - l.dep, step)));
        for (const [id, d] of by) {
          for (const r of G.stopTimesOf(db, id)) setTimes.run(G.shiftTime(r.arrival_time, d), G.shiftTime(r.departure_time, d), id, r.stop_sequence);
          spans.delete(id);
          shiftedBy.set(id, (shiftedBy.get(id) || 0) + d);
          moved.add(id);
        }
      }
      continue;
    }
    const need = new Map();
    for (const l of all) if (l.end <= l.dep) need.set(l.to, Math.max(need.get(l.to) ?? -Infinity, l.end));
    for (const [id, at] of need) {
      setArrival.run(formatTime(at), id, spanOf(id).seq);
      spans.delete(id);
    }
    out.rechained.push(...all.filter((l) => l.end <= l.dep));
    out.broken = broken;
    break;
  }
  out.shifted = [...shiftedBy].map(([trip, by]) => ({ trip, block: trips.get(trip).block, by }));
  noteBroken(db, out.broken, options);
  return out;
};

/** The links the step left broken on `db`, then forgotten. */
const takeBroken = (db) => {
  const x = _broken.get(db);
  _broken.delete(db);
  return x ? { links: [...x.links.values()].sort(byLink), options: x.options } : null;
};

const few = (xs, n, sep = ", ") => (xs.length > n ? `${xs.slice(0, n).join(sep)} … (+${xs.length - n})` : xs.join(sep));
const byKey = (xs, key) => [...new Map(xs.map((x) => [key(x), x])).values()];

/**
 * Asked once every step ran: a later step may have mended the links (replaced the trips, cut the blocks), so each
 * link is read again on `db`.
 */
const brokenQuestion = (db, links, { lang, options = POLICIES.slice(0, 2) } = {}) => {
  const read = spanReader(db);
  const row = db.prepare("SELECT block_id, service_id FROM trips WHERE trip_id = ?");
  const share = serviceSharing(db);
  const still = [];
  for (const l of links) {
    const a = row.get(l.from);
    const b = row.get(l.to);
    if (!a || !b || !a.block_id || a.block_id !== b.block_id || !share(a.service_id, b.service_id)) continue;
    const sa = read(l.from);
    const sb = read(l.to);
    if (!sa || !sb) continue;
    const [x, y, sx, sy] = sa.start <= sb.start ? [l.from, l.to, sa, sb] : [l.to, l.from, sb, sa];
    if (sy.start < sx.end) still.push({ block: a.block_id, from: x, to: y, end: sx.end, dep: sy.dep });
  }
  const mended = links.length - still.length;
  return { question: still.length ? blocksQuestion(still.sort(byLink), { lang, options }) : null, warning: mended ? tr(lang, "blocking.mended", { count: mended }) : null };
};

const blocksQuestion = (broken, { lang, options = POLICIES.slice(0, 2) } = {}) => ({
  param: "blocks",
  code: "blocks_broken",
  message: tr(lang, "blocking.question", {
    count: broken.length,
    links: few(broken.map((l) => tr(lang, "blocking.link", { from: l.from, to: l.to, block: l.block, end: hm(l.end), dep: hm(l.dep) })), 3, tr(lang, "common.semicolon")),
    keep: options.includes("keep_arrival") ? tr(lang, "blocking.keep_arrival") : "",
  }),
  options,
});

/** A link met in two rechainBlocks results counts once; the links left broken are the engine's (takeBroken). */
const chainOutcome = (results, { lang } = {}) => {
  const rs = (results || []).filter(Boolean);
  const rechained = byKey(rs.flatMap((r) => r.rechained), (l) => `${l.from}>${l.to}`);
  const shifted = new Map();
  for (const x of rs.flatMap((r) => r.shifted)) if (!shifted.has(x.trip) || shifted.get(x.trip).by < x.by) shifted.set(x.trip, x);
  const unlinked = byKey(rs.flatMap((r) => r.unlinked), (x) => x.trip).sort((a, b) => (a.trip < b.trip ? -1 : 1));
  const warnings = [];
  const notes = [];
  if (rechained.length) notes.push({ code: "blocks_rechained", links: rechained.length, examples: rechained.slice(0, 5).map((l) => ({ block: l.block, from: l.from, to: l.to, at: hm(l.end) })) });
  if (shifted.size) {
    const xs = [...shifted.values()].sort((a, b) => (a.trip < b.trip ? -1 : 1));
    const max = Math.max(...xs.map((x) => x.by));
    warnings.push(tr(lang, "blocking.shifted", { count: xs.length, max: max % 60 ? `${max} s` : `${max / 60} min`, trips: few(xs.map((x) => x.trip), 6) }));
    notes.push({ code: "blocks_shifted", trips: xs.length, max_s: max, examples: xs.slice(0, 10).map((x) => ({ trip: x.trip, block: x.block, by_s: x.by })) });
  }
  if (unlinked.length) {
    const blocks = [...new Set(unlinked.map((x) => x.block))].sort();
    warnings.push(tr(lang, "blocking.unlinked", { count: unlinked.length, trips: few(unlinked.map((x) => x.trip), 6), blocks: few(blocks, 5) }));
    notes.push({ code: "blocks_unlinked", trips: unlinked.length, blocks: blocks.length, examples: unlinked.slice(0, 10).map((x) => ({ trip: x.trip, block: x.block })) });
  }
  return { warnings, notes };
};

const UNCHAINED = "blocks_unchained";

/**
 * A block is holed when, on a date one of its trips stops running, another still runs; a block whose trips all go
 * that day is gone, not holed. `withdrawn`: trip id → the dates it stops running on.
 */
const holedBlocks = (model, withdrawn) => {
  // A withdrawn date the trip did not run is no loss.
  const lost = new Map();
  for (const [id, dates] of withdrawn) {
    const t = model.trips.get(id);
    if (!t?.block_id) continue;
    const runs = new Set(S.activeDates(model, t.service_id));
    for (const d of dates) {
      if (!runs.has(d)) continue;
      if (!lost.has(t.block_id)) lost.set(t.block_id, new Set());
      lost.get(t.block_id).add(d);
    }
  }
  const out = new Set();
  if (!lost.size) return [];
  for (const t of model.trips.values()) {
    const days = t.block_id && !out.has(t.block_id) ? lost.get(t.block_id) : null;
    if (!days) continue;
    const gone = withdrawn.get(t.id);
    if (S.activeDates(model, t.service_id).some((d) => days.has(d) && !(gone && gone.has(d)))) out.add(t.block_id);
  }
  return [...out].sort();
};

const unchainedText = (lang, { lines, trips, blocks }) => {
  const parts = [...(trips ? [tr(lang, "blocking.unchained_trips", { count: trips })] : []), ...(blocks ? [tr(lang, "blocking.unchained_blocks", { count: blocks })] : [])];
  return parts.length ? tr(lang, "blocking.unchained", { count: lines.length, lines: lines.join(", "), what: parts.join(tr(lang, "common.semicolon")) }) : null;
};

/**
 * A step rebuilding a timetable never re-chains blocks: it says what it leaves to the operator's scheduling tool, its
 * new trips in no block and the blocks its withdrawn trips leave holed.
 */
const unchained = (model, { routeId, label, created, withdrawn, lang }) => {
  // New trips without a block are said where the line's trips run in blocks: elsewhere they are like the feed's own.
  const trips = created && tripsOfRoute(model, routeId).some((t) => t.block_id) ? created : 0;
  const blocks = holedBlocks(model, withdrawn);
  if (!trips && !blocks.length) return { warning: null, note: null };
  return { warning: unchainedText(lang, { lines: [label], trips, blocks: blocks.length }), note: { code: UNCHAINED, line: label, trips, blocks: blocks.length, examples: blocks.slice(0, 10) } };
};

module.exports = { minFleet, minFleetSteps, throughKey, rechainBlocks, takeBroken, brokenQuestion, chainOutcome, blocksQuestion, resolveBlocks, unchained, overlapReader, UNCHAINED, BLOCKS_PARAM, BLOCKS_PARAM_KEEP, POLICIES, _internals: { maxMatching, runsOn, split, holedBlocks, unchainedText, DEFAULTS } };
