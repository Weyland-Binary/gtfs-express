/**
 * The validator's speed findings read by pair of stops. It reports one finding a trip and a pair, so a line of a
 * hundred trips a day says a hundred times what is one fact of the network: two stops, a distance, a time.
 */

import { gtfsTimeToSeconds, isGtfsTime } from "../../utils/gtfsTime";

export const FAST_TRAVEL_RULES = new Set(["fast_travel_between_consecutive_stops", "fast_travel_between_far_stops"]);

const secondsOf = (time) => {
  const text = String(time ?? "").trim();
  return isGtfsTime(text) ? gtfsTimeToSeconds(text) : null;
};

/**
 * The findings by pair of stops, the pair most trips cross first:
 * [{ key, from, to, trips, lines, km, seconds: [shortest, longest] | null, first }], `first` a finding of the pair.
 */
export const pairsOf = (occurrences) => {
  const pairs = new Map();
  for (const row of occurrences || []) {
    const c = row && row.context;
    if (!c || c.stopId1 === undefined || c.stopId2 === undefined) continue;
    const key = `${c.stopId1}\u0000${c.stopId2}`;
    if (!pairs.has(key)) pairs.set(key, { key, from: String(c.stopName1 || c.stopId1), to: String(c.stopName2 || c.stopId2), trips: 0, lines: new Set(), km: Number(c.distanceKm), seconds: null, first: row });
    const pair = pairs.get(key);
    pair.trips += 1;
    if (c.routeId !== undefined && c.routeId !== "") pair.lines.add(String(c.routeId));
    const [left, arrived] = [secondsOf(c.departureTime1), secondsOf(c.arrivalTime2)];
    if (left !== null && arrived !== null && arrived >= left) {
      const took = arrived - left;
      pair.seconds = pair.seconds ? [Math.min(pair.seconds[0], took), Math.max(pair.seconds[1], took)] : [took, took];
    }
  }
  return [...pairs.values()].map((pair) => ({ ...pair, lines: [...pair.lines] })).sort((a, b) => b.trips - a.trips || a.from.localeCompare(b.from));
};

// Neighbouring stops a trip links in a few seconds: whatever their exact place, no vehicle does it, so the times say it.
const NEIGHBOURS_KM = 2;
const FEW_SECONDS = 10;
/** True when every pair is of neighbouring stops linked within seconds: the speed comes from the times written. */
export const timesAtFault = (pairs) => pairs.length > 0 && pairs.every((p) => p.seconds && p.seconds[1] <= FEW_SECONDS && Number.isFinite(p.km) && p.km < NEIGHBOURS_KM);
