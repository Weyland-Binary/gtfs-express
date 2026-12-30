const { validateSessionId } = require("./sessionManager");
const { refuseInvalidSession, refuseSessionNotFound } = require("./sessionManager");
const { serviceRunsOn, anyServiceRunsOn } = require("./calendarService");
const { readDbFor } = require("./transform/previewLens");
const { directionFilterOf } = require("./lineDirections");
const { parseTime, formatTime, fillUntimed } = require("../utils/time");
const { mostStarts, startsByWindow, ROOM } = require("../utils/headways");

// A stop time in seconds; null when empty or unreadable (GTFS allows empty times between timepoints).
const secOf = (t) => {
  const v = t ? parseTime(t, { lenient: true }) : null;
  return Number.isFinite(v) ? v : null;
};

// A list as one bound JSON array: SQLite refuses more than 32 766 parameters, and a feed sizes a line's trips.
const IN_LIST = "IN (SELECT value FROM json_each(?))";

/**
 * Expands frequencies.txt into stop times: each template trip's own calls, by stop_sequence (a loop's return call
 * kept), its untimed calls interpolated (fillUntimed), repeated from each window's start every headway.
 */
const generateConsolidatedFrequencyStopTimes = (
  freqTripIds,
  frequencies,
  baseStopTimes,
) => {
  if (freqTripIds.length === 0) {
    return { generated: [], frequencyInfo: null };
  }
  const callsOf = new Map();
  for (const st of baseStopTimes) {
    if (!callsOf.has(st.trip_id)) callsOf.set(st.trip_id, []);
    callsOf.get(st.trip_id).push(st);
  }
  const windowsOf = new Map();
  for (const f of frequencies) {
    const start = secOf(f.start_time);
    const end = secOf(f.end_time);
    const headway = parseInt(f.headway_secs, 10);
    if (start == null || end == null || !(headway > 0)) continue;
    if (!windowsOf.has(f.trip_id)) windowsOf.set(f.trip_id, []);
    windowsOf.get(f.trip_id).push({ start, end, headway, row: f });
  }
  const most = mostStarts([...windowsOf].map(([id, windows]) => [windows, callsOf.get(id)?.length || 0]), ROOM.page);
  const generated = [];
  const frequencyInfo = [];
  let counter = 0;
  for (const tripId of freqTripIds) {
    const calls = (callsOf.get(tripId) || [])
      .slice()
      .sort((a, b) => parseInt(a.stop_sequence, 10) - parseInt(b.stop_sequence, 10));
    const windows = windowsOf.get(tripId);
    if (!calls.length || !windows) continue;
    const arr = calls.map((st) => secOf(st.arrival_time) ?? secOf(st.departure_time));
    const dep = calls.map((st) => secOf(st.departure_time) ?? secOf(st.arrival_time));
    const dist = calls.map((st) => (st.shape_dist_traveled === null || st.shape_dist_traveled === undefined || st.shape_dist_traveled === "" ? null : Number(st.shape_dist_traveled)));
    fillUntimed(arr, dep, dist);
    const first = dep.find((x) => x != null);
    if (first == null) continue;
    const starts = startsByWindow(windows, most);
    windows.forEach(({ headway, row }, n) => {
      const headwayMins = headway / 60;
      frequencyInfo.push({
        start_time: row.start_time,
        end_time: row.end_time,
        headway_secs: headway,
        headway_mins: headwayMins,
        exact_times: parseInt(row.exact_times || "0", 10),
      });
      for (const at of starts[n]) {
        counter++;
        const generatedTripId = `freq_${counter}`;
        // A call still untimed (before the first or after the last timed call) stays empty, as in the template.
        const timeOf = (v) => (v == null ? "" : formatTime(at + v - first, { round: false, clamp: false }));
        calls.forEach((st, i) => {
          generated.push({
            trip_id: generatedTripId,
            // The generated id names no trip of the feed: the one this column repeats, for whoever opens it.
            template_trip_id: tripId,
            arrival_time: timeOf(arr[i]),
            departure_time: timeOf(dep[i]),
            stop_id: st.stop_id,
            stop_sequence: parseInt(st.stop_sequence, 10),
            pickup_type: st.pickup_type,
            drop_off_type: st.drop_off_type,
            start_pickup_drop_off_window: st.start_pickup_drop_off_window,
            end_pickup_drop_off_window: st.end_pickup_drop_off_window,
            is_frequency_based: true,
            headway_mins: headwayMins,
          });
        });
      }
    });
  }
  return {
    generated,
    frequencyInfo: frequencyInfo.length > 0 ? frequencyInfo : null,
  };
};

const getStopsAndTimes = async (req, res) => {
  try {
    const { route_id, direction_id, date } = req.params;
    const sessionId = req.headers["x-session-id"];
    if (!sessionId || !validateSessionId(sessionId)) {
      return refuseInvalidSession(res);
    }
    const db = readDbFor(req, res, sessionId);
    if (db === false) return;
    if (!db) {
      return refuseSessionNotFound(res);
    }

    // First, as a long line is read in slices between which the data may move.
    const inDirection = await directionFilterOf(db, route_id, direction_id);
    // By service, then as loaded: the order in which the frequency departures are numbered (freq_<n>).
    const runs = serviceRunsOn(date, "t.service_id", db);
    const allRouteTripsOnDate = db
      .prepare(
        `SELECT t.* FROM trips t
          WHERE t.route_id = @route_id
            AND ${runs.sql}
          ORDER BY t.service_id, t.rowid`,
      )
      .all({ route_id, ...runs.params });

    if (!allRouteTripsOnDate.length && !anyServiceRunsOn(db, date)) {
      return res.status(404).send("No service for this date.");
    }

    const tripsForRoute = allRouteTripsOnDate.filter(inDirection);

    const tripIds = tripsForRoute.map((trip) => trip.trip_id);

    let frequencies = [];
    if (tripIds.length > 0) {
      frequencies = db
        .prepare(`SELECT * FROM frequencies WHERE trip_id ${IN_LIST} ORDER BY rowid`)
        .all(JSON.stringify(tripIds));
    }
    const frequencyTripIds = new Set(frequencies.map((f) => f.trip_id));

    const normalTripIds = tripIds.filter((id) => !frequencyTripIds.has(id));
    const freqTripIds = tripIds.filter((id) => frequencyTripIds.has(id));

    let normalStopTimes = [];
    if (normalTripIds.length > 0) {
      const rows = db
        .prepare(
          `SELECT trip_id, arrival_time, departure_time, stop_id, stop_sequence,
                  pickup_type, drop_off_type,
                  start_pickup_drop_off_window, end_pickup_drop_off_window
             FROM stop_times
            WHERE trip_id ${IN_LIST}
            ORDER BY trip_id, stop_sequence`,
        )
        .all(JSON.stringify(normalTripIds));
      normalStopTimes = rows.map((stopTime) => ({
        trip_id: stopTime.trip_id,
        arrival_time: stopTime.arrival_time,
        departure_time: stopTime.departure_time,
        stop_id: stopTime.stop_id,
        stop_sequence: parseInt(stopTime.stop_sequence, 10),
        pickup_type: stopTime.pickup_type,
        drop_off_type: stopTime.drop_off_type,
        start_pickup_drop_off_window: stopTime.start_pickup_drop_off_window,
        end_pickup_drop_off_window: stopTime.end_pickup_drop_off_window,
        is_frequency_based: false,
      }));
    }

    let freqBaseStopTimes = [];
    if (freqTripIds.length > 0) {
      freqBaseStopTimes = db
        .prepare(
          `SELECT trip_id, arrival_time, departure_time, stop_id, stop_sequence,
                  shape_dist_traveled, pickup_type, drop_off_type,
                  start_pickup_drop_off_window, end_pickup_drop_off_window
             FROM stop_times
            WHERE trip_id ${IN_LIST}
            ORDER BY trip_id, stop_sequence`,
        )
        .all(JSON.stringify(freqTripIds));
    }

    const { generated: frequencyStopTimes, frequencyInfo } =
      generateConsolidatedFrequencyStopTimes(
        freqTripIds,
        frequencies,
        freqBaseStopTimes,
      );

    const allStopTimes = [...normalStopTimes, ...frequencyStopTimes];
    allStopTimes.sort((a, b) => a.stop_sequence - b.stop_sequence);

    // One linear pass: a lookup from inside the sort comparator is quadratic on a large route.
    const firstSeqByStopId = new Map();
    for (const st of allStopTimes) {
      if (!firstSeqByStopId.has(st.stop_id)) {
        firstSeqByStopId.set(st.stop_id, st.stop_sequence);
      }
    }
    const stopIds = Array.from(firstSeqByStopId.keys());
    let stopsForRoute = [];
    if (stopIds.length > 0) {
      stopsForRoute = db
        .prepare(`SELECT * FROM stops WHERE stop_id ${IN_LIST} ORDER BY stop_id`)
        .all(JSON.stringify(stopIds));
    }

    stopsForRoute.sort(
      (a, b) =>
        (firstSeqByStopId.get(a.stop_id) ?? 0) -
        (firstSeqByStopId.get(b.stop_id) ?? 0),
    );

    const hasFrequencies = frequencyStopTimes.length > 0;
    const hasNormalTimes = normalStopTimes.length > 0;

    const uniqueFrequencyInfo = new Map();
    for (const info of frequencyInfo || []) {
      const key = `${info.start_time}-${info.end_time}-${info.headway_secs}`;
      if (!uniqueFrequencyInfo.has(key)) uniqueFrequencyInfo.set(key, info);
    }

    res.json({
      stops: stopsForRoute,
      stop_times: allStopTimes,
      has_frequencies: hasFrequencies,
      has_normal_times: hasNormalTimes,
      frequency_info: [...uniqueFrequencyInfo.values()],
      frequency_trip_count: freqTripIds.length,
      normal_trip_count: normalTripIds.length,
      wheelchair_accessible_trips: tripsForRoute.filter(
        (t) => t.wheelchair_accessible === "1",
      ).length,
      total_trips: tripsForRoute.length,
    });
  } catch (err) {
    console.error("getStopsAndTimes error:", err.message);
    res.status(500).json({ error: "Error fetching schedules." });
  }
};

module.exports = {
  generateConsolidatedFrequencyStopTimes,
  getStopsAndTimes,
};
