/**
 * A draft's marks as the reader's screens read them (GET /transform/draft/marks): on « Après » what the draft brings
 * (a call retimed or added, a trip added), on « Avant » what it takes away (a call retimed or removed, a trip removed).
 * `line` is one line's marks: { trips: { id: { status } }, calls: { after: { trip: { seq: { k, was } } }, before: {
 * trip: { seq: { k, now } } } } }.
 */

const SIDE_TRIP = { after: "added", before: "removed" };

/** The trip as a column of its own on this side: "added", "removed", or null. */
export const tripMarkOf = (line, side, tripId) => {
  const status = line?.trips?.[tripId]?.status;
  return status && status === SIDE_TRIP[side] ? status : null;
};

/** The call's mark on this side: { k: "added" | "removed" | "changed", was | now } or null. */
export const callMarkOf = (line, side, tripId, stopSequence) => {
  const byTrip = line?.calls?.[side]?.[tripId];
  if (!byTrip) return null;
  return byTrip[String(stopSequence)] || null;
};

/** The other side's value of a changed call, as the cell names it: { field, value } of the time first. */
export const otherTimeOf = (mark) => {
  const values = mark?.was || mark?.now;
  if (!values) return null;
  for (const field of ["departure_time", "arrival_time"]) if (field in values) return { field, value: values[field] };
  const [field] = Object.keys(values);
  return field ? { field, value: values[field] } : null;
};

/**
 * What this side shows changed among `tripIds` (the trips of the line on the day shown), in the grid's order:
 * { cells: n changed, calls: n added or removed, trips: n added or removed, list: [{ tripId, seq | null }] }.
 */
export const shownChangesOf = (line, side, tripIds, sequencesOf) => {
  const out = { cells: 0, calls: 0, trips: 0, list: [] };
  if (!line) return out;
  for (const tripId of tripIds) {
    if (tripMarkOf(line, side, tripId)) {
      out.trips += 1;
      out.list.push({ tripId, seq: null });
      continue;
    }
    const byTrip = line.calls?.[side]?.[tripId];
    if (!byTrip) continue;
    for (const seq of sequencesOf(tripId)) {
      const mark = byTrip[String(seq)];
      if (!mark) continue;
      if (mark.k === "changed") out.cells += 1;
      else out.calls += 1;
      out.list.push({ tripId, seq: String(seq) });
    }
  }
  return out;
};

const samePath = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) < 1e-7 && Math.abs(p[1] - b[i][1]) < 1e-7);

/**
 * What the line map draws of a draft (`marks`: the grid's `changeMarks` with `stops` and `otherShapes`): the other
 * side's paths that differ from the shown ones, and the stops the line comes to serve (« Après »), stops serving
 * (a ring on « Avant », a ghost at its place on « Après ») or that move. Null when there is nothing to draw.
 */
export const changeOverlayOf = (marks, shownShapes, shownStops) => {
  if (!marks?.line) return null;
  const side = marks.side;
  const ghosts = Object.entries(marks.otherShapes || {})
    .filter(([id, points]) => points.length > 1 && !samePath(shownShapes?.[id], points))
    .map(([id, points]) => ({ id, points }));
  const byId = new Map((shownStops || []).map((s) => [String(s.stop_id), s]));
  const served = marks.line.stops || {};
  const stops = [];
  if (side === "after") {
    for (const s of served.added || []) if (byId.has(String(s.id))) stops.push({ ...s, kind: "added" });
    for (const s of served.removed || []) stops.push({ ...s, kind: "gone" });
  } else {
    for (const s of served.removed || []) if (byId.has(String(s.id))) stops.push({ ...s, kind: "removed" });
  }
  for (const [id, mark] of Object.entries(marks.stops || {})) {
    const row = byId.get(String(id));
    if (!row || !(mark.fields?.stop_lat || mark.fields?.stop_lon)) continue;
    const pair = (f) => mark.fields[f] || [row[f], row[f]];
    const before = [pair("stop_lat")[0], pair("stop_lon")[0]];
    const now = [pair("stop_lat")[1], pair("stop_lon")[1]];
    stops.push({ id, name: row.stop_name, kind: "moved", at: side === "after" ? now : before, other: side === "after" ? before : now });
  }
  return ghosts.length || stops.length ? { side, ghosts, stops } : null;
};

// What a timetable cell shows of a call, as the server's marks compare it.
const SHOWN = ["arrival_time", "departure_time", "pickup_type", "drop_off_type", "start_pickup_drop_off_window", "end_pickup_drop_off_window"];
const blankish = (v) => v === null || v === undefined || v === "";
const sameShown = (a, b) => (blankish(a) && blankish(b)) || String(a ?? "") === String(b ?? "");
const callsByTrip = (rows) => {
  const m = new Map();
  for (const st of rows || []) {
    const id = String(st.trip_id);
    if (!m.has(id)) m.set(id, []);
    m.get(id).push(st);
  }
  for (const list of m.values()) list.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
  return m;
};
// A stop called twice is matched by its occurrence, as the server sets calls side by side.
const occurrences = (calls) => {
  const seen = new Map();
  return calls.map((c) => {
    const n = (seen.get(c.stop_id) || 0) + 1;
    seen.set(c.stop_id, n);
    return `${c.stop_id}\u0001${n}`;
  });
};
const sameTrip = (a, b) => a.length === b.length && a.every((p, i) => String(p.stop_id) === String(b[i].stop_id) && String(p.stop_sequence) === String(b[i].stop_sequence) && SHOWN.every((f) => sameShown(p[f], b[i][f])));

/**
 * What a retouche changed in the line shown on « Après », read from the grid's two readings around it (`before`,
 * `now`) and carried onto the marks shown then (`line`), so that a call keeps the working copy's value as its old one
 * and a value put back is no change: { trip: { status: "added" } | { calls: { seq: mark } } } for the trips that moved.
 */
export const shownEditsOf = (before, now, line) => {
  const was = callsByTrip(before);
  const out = new Map();
  for (const [trip, calls] of callsByTrip(now)) {
    const prev = was.get(trip);
    if (!prev || tripMarkOf(line, "after", trip) === "added") {
      if (!prev || !sameTrip(prev, calls)) out.set(trip, { status: "added" });
      continue;
    }
    if (sameTrip(prev, calls)) continue;
    const prevAt = new Map(occurrences(prev).map((k, i) => [k, prev[i]]));
    const marks = {};
    occurrences(calls).forEach((k, i) => {
      const c = calls[i];
      const p = prevAt.get(k);
      const shown = callMarkOf(line, "after", trip, p?.stop_sequence);
      if (!p || shown?.k === "added") {
        marks[String(c.stop_sequence)] = { k: "added" };
        return;
      }
      const original = Object.fromEntries(SHOWN.map((f) => [f, shown?.was && f in shown.was ? shown.was[f] : p[f]]));
      const moved = SHOWN.filter((f) => !sameShown(original[f], c[f]));
      if (moved.length) marks[String(c.stop_sequence)] = { k: "changed", was: Object.fromEntries(moved.map((f) => [f, original[f] ?? null])) };
    });
    out.set(trip, { calls: marks });
  }
  return out;
};

/** `line` with the retouches the grid read after the server's answer (`edits`: trip → { version, … }) laid over it. */
export const withShownEdits = (line, edits, version) => {
  const live = [...(edits || [])].filter(([, e]) => e.version > version);
  if (!line || !live.length) return line;
  const trips = { ...(line.trips || {}) };
  const after = { ...(line.calls?.after || {}) };
  for (const [trip, e] of live) {
    if (e.status === "added") {
      trips[trip] = { ...(trips[trip] || {}), status: "added" };
      delete after[trip];
    } else after[trip] = e.calls;
  }
  return { ...line, trips, calls: { ...(line.calls || {}), after } };
};
