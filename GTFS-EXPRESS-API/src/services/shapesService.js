const crypto = require("crypto");
const { validateSessionId, validateAgencyIdParam } = require("./sessionManager");
const { refuseInvalidSession, refuseSessionNotFound } = require("./sessionManager");
const { directionFilterOf } = require("./lineDirections");
const { readDbFor } = require("./transform/previewLens");
const { lineOfAgency } = require("../utils/agencyRoutes");
const { simplifyLine } = require("../utils/simplifyLine");
const { bookedOnly, onDemandIndices } = require("../utils/onDemandCalls");
const room = require("./transform/modelRoom");

const SHAPES_PER_READ = 40;
const READ_RETRIES = 2;
// What the overview map itself drops from a long line (ShapesMap): about one metre, lines of more than 200 points.
const MAP_SIMPLIFY_FROM = 200;
const MAP_TOLERANCE_DEG = 0.00001;

// An agency's lines are read where they are needed, never as a bound list: SQLite refuses more than 32 766 parameters.
const AGENCY_ROUTES = "SELECT route_id FROM routes WHERE agency_id = ?";

const requireReadDb = (req, res) => {
  const sessionId = req.headers["x-session-id"];
  if (!sessionId || !validateSessionId(sessionId)) {
    refuseInvalidSession(res);
    return null;
  }
  const db = readDbFor(req, res, sessionId);
  if (db === false) return null;
  if (!db) {
    refuseSessionNotFound(res);
    return null;
  }
  return db;
};

const getShapes = async (req, res) => {
  try {
    const { route_id, direction_id } = req.params;
    const db = requireReadDb(req, res);
    if (!db) return;
    const inDirection = await directionFilterOf(db, route_id, direction_id);

    const trips = db
      .prepare("SELECT trip_id, shape_id, direction_id FROM trips WHERE route_id = ? AND shape_id IS NOT NULL")
      .all(route_id);

    const matchingShapeIds = new Set(trips.filter(inDirection).map((t) => t.shape_id));
    if (matchingShapeIds.size === 0) return res.json([]);

    // One bound JSON array: a line may hold more shapes than SQLite takes parameters (32 766).
    const shapesForRoute = db
      .prepare(
        `SELECT shape_id, shape_pt_lat, shape_pt_lon, shape_pt_sequence, shape_dist_traveled
           FROM shapes
          WHERE shape_id IN (SELECT value FROM json_each(?))
          ORDER BY shape_id, shape_pt_sequence`,
      )
      .all(JSON.stringify([...matchingShapeIds]));

    res.json(shapesForRoute);
  } catch (err) {
    console.error("getShapes error:", err.message);
    res.status(500).json({ error: "Error fetching shapes." });
  }
};

/**
 * Every shape as [lat, lon] points in sequence, the shapes in the order the feed wrote them (an agency's only when
 * `agencyId`), each through `drawn` as soon as it is read: a feed of two million points is never held whole beside
 * the models the process keeps, which leave when the heap runs short (transform/modelRoom). Read by groups with the
 * loop handed back between them, or it holds every other request for seconds. An edit landing between two groups
 * starts the read again, the last try in one go.
 */
const readShapes = async (db, agencyId, drawn) => {
  const { getDataVersion } = require("../middleware/readCache");
  for (let attempt = 0; ; attempt++) {
    const version = getDataVersion(db);
    const ids = agencyId
      ? db.prepare(`SELECT shape_id FROM shapes WHERE shape_id IN (SELECT DISTINCT shape_id FROM trips WHERE route_id IN (${AGENCY_ROUTES}) AND shape_id IS NOT NULL) GROUP BY shape_id ORDER BY MIN(rowid)`).pluck().all(agencyId)
      : db.prepare("SELECT shape_id FROM shapes GROUP BY shape_id ORDER BY MIN(rowid)").pluck().all();
    const byShape = {};
    for (const id of ids) byShape[id] = null;
    const read = db.prepare("SELECT shape_id, shape_pt_lat, shape_pt_lon, shape_pt_sequence FROM shapes WHERE shape_id IN (SELECT value FROM json_each(?))");
    let moved = false;
    for (let i = 0; i < ids.length; i += SHAPES_PER_READ) {
      const group = new Map(ids.slice(i, i + SHAPES_PER_READ).map((id) => [id, []]));
      for (const row of read.iterate(JSON.stringify([...group.keys()]))) {
        group.get(row.shape_id).push({ lat: parseFloat(row.shape_pt_lat), lon: parseFloat(row.shape_pt_lon), sequence: parseInt(row.shape_pt_sequence, 10) });
      }
      for (const [id, points] of group) byShape[id] = drawn(points.sort((x, y) => x.sequence - y.sequence).map((pt) => [pt.lat, pt.lon]));
      room.check();
      if (attempt < READ_RETRIES && i + SHAPES_PER_READ < ids.length) {
        await new Promise((resolve) => setImmediate(resolve));
        if (!db.open) throw new Error("The session closed while its shapes were read.");
        if (getDataVersion(db) !== version) {
          moved = true;
          break;
        }
      }
    }
    if (moved) continue;
    return Object.keys(byShape).map((shape_id) => ({ shape_id, points: byShape[shape_id] }));
  }
};

const getAllShapes = async (req, res) => {
  try {
    const db = requireReadDb(req, res);
    if (!db) return;

    const agencyFilter = req.query.agency_id;

    const agencyCount = db.prepare("SELECT COUNT(*) AS n FROM agency").get().n;
    if (agencyFilter !== undefined) {
      if (!validateAgencyIdParam(agencyFilter)) {
        return res.status(400).json({ error: "Invalid agency_id parameter." });
      }
      if (agencyCount > 1) {
        const exists = db
          .prepare("SELECT 1 FROM agency WHERE agency_id = ?")
          .get(agencyFilter);
        if (!exists) return res.status(400).json({ error: "Unknown agency_id." });
      }
    }

    let filteredShapeIds = null;
    let filteredStopIds = null;
    let filteredRouteIds = null;

    if (agencyFilter && agencyCount > 1) {
      const routes = db
        .prepare("SELECT route_id FROM routes WHERE agency_id = ?")
        .all(agencyFilter);
      filteredRouteIds = new Set(routes.map((r) => r.route_id));

      if (filteredRouteIds.size === 0) {
        return res.json({ shapes: [], stops: [], routeColors: {} });
      }

      const trips = db
        .prepare(
          `SELECT trip_id, shape_id FROM trips WHERE route_id IN (${AGENCY_ROUTES})`,
        )
        .all(agencyFilter);

      const filteredTripIds = new Set();
      filteredShapeIds = new Set();
      for (const t of trips) {
        filteredTripIds.add(t.trip_id);
        if (t.shape_id) filteredShapeIds.add(t.shape_id);
      }

      filteredStopIds = new Set();
      if (filteredTripIds.size > 0) {
        const stopRows = db
          .prepare(
            `SELECT DISTINCT stop_id FROM stop_times WHERE trip_id IN (SELECT trip_id FROM trips WHERE route_id IN (${AGENCY_ROUTES}))`,
          )
          .all(agencyFilter);
        for (const r of stopRows) filteredStopIds.add(r.stop_id);
      }
    }

    // A shape's route is that of the first trip referencing it.
    const shapeToRoute = new Map();
    const stmtAllTripsWithShape = db.prepare(
      "SELECT shape_id, route_id FROM trips WHERE shape_id IS NOT NULL",
    );
    for (const trip of stmtAllTripsWithShape.iterate()) {
      if (!shapeToRoute.has(trip.shape_id)) {
        shapeToRoute.set(trip.shape_id, trip.route_id);
      }
    }

    const simplify = req.query.simplify === "1";
    const drawn = (points) => (simplify && points.length > MAP_SIMPLIFY_FROM ? simplifyLine(points, MAP_TOLERANCE_DEG) : points);
    const shapesForRoute = (await readShapes(db, filteredShapeIds ? agencyFilter : null, drawn)).map(({ shape_id, points }) => ({ shape_id, points, route_id: shapeToRoute.get(shape_id) || null }));

    let stopsForRoute;
    if (filteredStopIds) {
      if (filteredStopIds.size === 0) {
        stopsForRoute = [];
      } else {
        stopsForRoute = db
          .prepare(`SELECT * FROM stops WHERE stop_id IN (SELECT DISTINCT stop_id FROM stop_times WHERE trip_id IN (SELECT trip_id FROM trips WHERE route_id IN (${AGENCY_ROUTES})))`)
          .all(agencyFilter);
      }
    } else {
      stopsForRoute = db.prepare("SELECT * FROM stops").all();
    }

    const routeColors = {};
    let routes;
    if (filteredRouteIds) {
      if (filteredRouteIds.size === 0) {
        routes = [];
      } else {
        routes = db
          .prepare(
            `SELECT route_id, route_short_name, route_long_name, route_color, route_text_color FROM routes WHERE route_id IN (${AGENCY_ROUTES})`,
          )
          .all(agencyFilter);
      }
    } else {
      routes = db
        .prepare("SELECT route_id, route_short_name, route_long_name, route_color, route_text_color FROM routes")
        .all();
    }
    for (const route of routes) {
      if (!routeColors[route.route_id]) {
        routeColors[route.route_id] = {
          route_color: route.route_color || "2781BB",
          // As the feed writes it: GTFS reads none as black, and the reader makes it readable on the line's colour.
          route_text_color: route.route_text_color || null,
          // The line named on the map when a trace is hovered.
          route_short_name: route.route_short_name || route.route_long_name || route.route_id,
        };
      }
    }

    res.json({ shapes: shapesForRoute, stops: stopsForRoute, routeColors });
  } catch (err) {
    if (room.refused(err)) throw err;
    console.error("getAllShapes error:", err.message);
    res.status(500).json({ error: "Error fetching all shapes." });
  }
};

const getShapesForRoute = async (req, res) => {
  try {
    const { route_id } = req.params;
    const db = requireReadDb(req, res);
    if (!db) return;

    const trips = db
      .prepare(
        `SELECT trip_id, shape_id,
                COALESCE(trip_headsign, '') AS trip_headsign,
                direction_id
           FROM trips
          WHERE route_id = ? AND shape_id IS NOT NULL`,
      )
      .all(route_id);

    const shapeTrips = {};
    for (const trip of trips) {
      const shapeId = trip.shape_id;
      if (!shapeTrips[shapeId]) shapeTrips[shapeId] = [];
      shapeTrips[shapeId].push({
        trip_id: trip.trip_id,
        trip_headsign: trip.trip_headsign,
        direction_id:
          trip.direction_id != null ? String(trip.direction_id) : "",
      });
    }

    const shapeIds = Object.keys(shapeTrips);
    if (shapeIds.length === 0) return res.json([]);

    const points = db
      .prepare(
        `SELECT shape_id, shape_pt_lat, shape_pt_lon, shape_pt_sequence
           FROM shapes
          WHERE shape_id IN (SELECT shape_id FROM trips WHERE route_id = ? AND shape_id IS NOT NULL)
          ORDER BY shape_id, shape_pt_sequence`,
      )
      .all(route_id);

    const shapesMap = {};
    for (const pt of points) {
      if (!shapesMap[pt.shape_id]) shapesMap[pt.shape_id] = [];
      shapesMap[pt.shape_id].push({
        lat: parseFloat(pt.shape_pt_lat),
        lon: parseFloat(pt.shape_pt_lon),
        seq: parseInt(pt.shape_pt_sequence, 10),
      });
    }

    // A shape's stops are those of its trip with the most stop_times.
    const longestTripStmt = db.prepare(
      `SELECT st.trip_id, COUNT(*) AS n
         FROM stop_times st
        WHERE st.trip_id IN (SELECT trip_id FROM trips WHERE route_id = ? AND shape_id = ?)
        GROUP BY st.trip_id
        ORDER BY n DESC
        LIMIT 1`,
    );

    const result = Object.keys(shapesMap).map((shape_id) => {
      const sorted = shapesMap[shape_id].sort((a, b) => a.seq - b.seq);
      const tripsForShape = shapeTrips[shape_id] || [];
      const dirs = [...new Set(tripsForShape.map((t) => t.direction_id))];
      const longest = longestTripStmt.get(route_id, shape_id);
      const stops = longest ? orderedStopsForTrip(db, longest.trip_id) : [];
      return {
        shape_id,
        points: sorted.map((p) => [p.lat, p.lon]),
        point_count: sorted.length,
        trip_count: tripsForShape.length,
        directions: dirs,
        trips: tripsForShape.slice(0, 20),
        stops,
      };
    });

    res.json(result);
  } catch (err) {
    console.error("getShapesForRoute error:", err.message);
    res.status(500).json({ error: "Error fetching shapes for route." });
  }
};

const orderedStopsForTrip = (db, tripId) => {
  const rows = db
    .prepare(
      `SELECT s.stop_id, s.stop_name, s.stop_lat, s.stop_lon, st.arrival_time, st.departure_time, st.pickup_type, st.drop_off_type
         FROM stop_times st
         JOIN stops s ON s.stop_id = st.stop_id
        WHERE st.trip_id = ?
        ORDER BY CAST(st.stop_sequence AS INTEGER)`,
    )
    .all(tripId);
  const onDemand = onDemandIndices(rows.length, [rows.flatMap((r, i) => (bookedOnly(r.pickup_type, r.drop_off_type) ? [i] : []))]);
  return rows
    .map((s, i) => ({
      stop_id: s.stop_id,
      stop_name: s.stop_name || "",
      lat: parseFloat(s.stop_lat),
      lon: parseFloat(s.stop_lon),
      // The representative trip's times, so the editor can read a leg's speed.
      arrival_time: s.arrival_time || null,
      departure_time: s.departure_time || null,
      ...(onDemand.has(i) ? { on_demand: true } : {}),
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
};

// A pattern is the ordered list of stops a trip serves; a shape belongs to a
// pattern, not a direction (a short-turn variant needs its own polyline).
const getRoutePatterns = async (req, res) => {
  try {
    const { route_id } = req.params;
    const db = requireReadDb(req, res);
    if (!db) return;

    const trips = db
      .prepare(
        `SELECT trip_id, direction_id, COALESCE(trip_headsign, '') AS trip_headsign, shape_id
           FROM trips WHERE route_id = ?`,
      )
      .all(route_id);
    if (trips.length === 0) return res.json({ route_id, patterns: [] });

    const rows = db
      .prepare(
        `SELECT st.trip_id, st.stop_id, st.pickup_type, st.drop_off_type
           FROM stop_times st
          WHERE st.trip_id IN (SELECT trip_id FROM trips WHERE route_id = ?)
          ORDER BY st.trip_id, CAST(st.stop_sequence AS INTEGER)`,
      )
      .all(route_id);
    const stopsByTrip = new Map();
    const bookedByTrip = new Map();
    for (const r of rows) {
      let arr = stopsByTrip.get(r.trip_id);
      if (!arr) {
        arr = [];
        stopsByTrip.set(r.trip_id, arr);
        bookedByTrip.set(r.trip_id, []);
      }
      if (bookedOnly(r.pickup_type, r.drop_off_type)) bookedByTrip.get(r.trip_id).push(arr.length);
      arr.push(r.stop_id);
    }

    const patterns = new Map();
    for (const trip of trips) {
      const stopIds = stopsByTrip.get(trip.trip_id) || [];
      if (stopIds.length === 0) continue;
      const dirKey = trip.direction_id != null ? String(trip.direction_id) : "";
      const key = `${dirKey}|${stopIds.join("\u0001")}`;
      let p = patterns.get(key);
      if (!p) {
        p = {
          key,
          direction_id: trip.direction_id,
          stop_ids: stopIds,
          trip_ids: [],
          booked: [],
          trip_ids_without_shape: [],
          headsigns: new Map(),
          shapes: new Map(),
          trips_without_shape: 0,
        };
        patterns.set(key, p);
      }
      p.trip_ids.push(trip.trip_id);
      p.booked.push(bookedByTrip.get(trip.trip_id) || []);
      if (trip.trip_headsign) {
        p.headsigns.set(trip.trip_headsign, (p.headsigns.get(trip.trip_headsign) || 0) + 1);
      }
      if (trip.shape_id) {
        p.shapes.set(trip.shape_id, (p.shapes.get(trip.shape_id) || 0) + 1);
      } else {
        p.trips_without_shape += 1;
        p.trip_ids_without_shape.push(trip.trip_id);
      }
    }

    const allStopIds = [...new Set([...patterns.values()].flatMap((p) => p.stop_ids))];
    const stopInfo = new Map();
    const CHUNK = 500;
    for (let i = 0; i < allStopIds.length; i += CHUNK) {
      const chunk = allStopIds.slice(i, i + CHUNK);
      const ph = chunk.map(() => "?").join(",");
      for (const s of db
        .prepare(`SELECT stop_id, stop_name, stop_lat, stop_lon FROM stops WHERE stop_id IN (${ph})`)
        .all(...chunk)) {
        stopInfo.set(s.stop_id, s);
      }
    }

    const dominant = (m) => {
      let best = null;
      let n = 0;
      for (const [h, c] of m) if (c > n) [best, n] = [h, c];
      return best;
    };

    // The trip that stands for a pattern's running times: its first by id, as the shape health reads it.
    const timesStmt = db.prepare("SELECT arrival_time, departure_time FROM stop_times WHERE trip_id = ? ORDER BY CAST(stop_sequence AS INTEGER)");
    const timesOf = (p) => timesStmt.all([...p.trip_ids].sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0))[0]);

    const out = [...patterns.values()]
      .map((p) => ({ p, times: timesOf(p) }))
      .map(({ p, times }) => ({ p, times, onDemand: onDemandIndices(p.stop_ids.length, p.booked) }))
      .map(({ p, times, onDemand }) => ({
        pattern_id: crypto.createHash("sha1").update(p.key).digest("hex").slice(0, 12),
        direction_id: p.direction_id,
        headsign: dominant(p.headsigns),
        stop_count: p.stop_ids.length,
        trip_count: p.trip_ids.length,
        trip_ids: p.trip_ids,
        trip_ids_without_shape: p.trip_ids_without_shape,
        trips_without_shape: p.trips_without_shape,
        shapes: [...p.shapes.entries()]
          .map(([shape_id, trip_count]) => ({ shape_id, trip_count }))
          .sort((a, b) => b.trip_count - a.trip_count),
        stops: p.stop_ids.map((id, i) => {
          const s = stopInfo.get(id);
          return {
            stop_id: id,
            stop_name: s?.stop_name || "",
            lat: s ? parseFloat(s.stop_lat) : NaN,
            lon: s ? parseFloat(s.stop_lon) : NaN,
            arrival_time: times[i]?.arrival_time || null,
            departure_time: times[i]?.departure_time || null,
            // Served only on booking by every trip of the pattern: the shape may leave it aside.
            ...(onDemand.has(i) ? { on_demand: true } : {}),
          };
        }),
      }))
      .sort((a, b) => {
        const da = a.direction_id == null ? "" : String(a.direction_id);
        const db2 = b.direction_id == null ? "" : String(b.direction_id);
        if (da !== db2) return da < db2 ? -1 : 1;
        return b.trip_count - a.trip_count;
      });

    res.json({ route_id, patterns: out });
  } catch (err) {
    console.error("getRoutePatterns error:", err.message);
    res.status(500).json({ error: "Error fetching route patterns." });
  }
};

// "missing" counts a route's trips without shape_id.
const getShapeCoverage = async (req, res) => {
  try {
    const db = requireReadDb(req, res);
    if (!db) return;
    let { agency_id } = req.params;
    if (agency_id === "default_agency_id" || agency_id === "") agency_id = null;

    const rows = db
      .prepare(
        `SELECT r.route_id, r.agency_id,
                COUNT(t.trip_id) AS trips,
                SUM(CASE WHEN t.shape_id IS NULL OR t.shape_id = '' THEN 1 ELSE 0 END) AS missing,
                COUNT(DISTINCT CASE WHEN t.shape_id IS NULL OR t.shape_id = '' THEN NULL ELSE t.shape_id END) AS shapes
           FROM routes r
           LEFT JOIN trips t ON t.route_id = r.route_id
          GROUP BY r.route_id`,
      )
      .all();

    // Same agency semantics as GET /routes/:agency_id.
    const agencyCount = db.prepare("SELECT COUNT(*) AS n FROM agency").get();
    const singleAgency = agencyCount && agencyCount.n === 1;
    const noAgency = (r) => !r.agency_id || String(r.agency_id).trim() === "";
    let filtered;
    if (agency_id) {
      filtered = rows.filter((r) => lineOfAgency(r, agency_id, singleAgency));
    } else {
      filtered = rows.filter(noAgency);
    }

    const routes = {};
    for (const r of filtered) {
      routes[r.route_id] = {
        trips: r.trips || 0,
        missing: r.missing || 0,
        shapes: r.shapes || 0,
      };
    }
    res.json({ routes });
  } catch (err) {
    console.error("getShapeCoverage error:", err.message);
    res.status(500).json({ error: "Error fetching shape coverage." });
  }
};

// Shapes no trip references (the validator's unused_shape).
const UNUSED_SHAPES_LIMIT = 200;

const getUnusedShapes = async (req, res) => {
  try {
    const db = requireReadDb(req, res);
    if (!db) return;
    const ids = db
      .prepare(
        `SELECT s.shape_id, COUNT(*) AS point_count
           FROM shapes s
          WHERE NOT EXISTS (SELECT 1 FROM trips t WHERE t.shape_id = s.shape_id)
          GROUP BY s.shape_id
          ORDER BY s.shape_id
          LIMIT ?`,
      )
      .all(UNUSED_SHAPES_LIMIT + 1);
    const truncated = ids.length > UNUSED_SHAPES_LIMIT;
    const page = ids.slice(0, UNUSED_SHAPES_LIMIT);
    const pointsStmt = db.prepare(
      "SELECT shape_pt_lat, shape_pt_lon FROM shapes WHERE shape_id = ? ORDER BY CAST(shape_pt_sequence AS INTEGER)",
    );
    const shapes = page.map((row) => ({
      shape_id: row.shape_id,
      point_count: row.point_count,
      points: pointsStmt
        .all(row.shape_id)
        .map((p) => [parseFloat(p.shape_pt_lat), parseFloat(p.shape_pt_lon)])
        .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b)),
    }));
    res.json({ shapes, truncated });
  } catch (err) {
    console.error("getUnusedShapes error:", err.message);
    res.status(500).json({ error: "Error fetching unused shapes." });
  }
};

module.exports = {
  getShapes,
  getAllShapes,
  getShapesForRoute,
  getRoutePatterns,
  getShapeCoverage,
  getUnusedShapes,
};
