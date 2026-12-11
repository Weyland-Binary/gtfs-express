"use strict";

/**
 * The calls a regular run makes only on booking. Its shape follows the regular run, which may leave such a stop aside
 * (an on-demand detour into a bus station), so the stop's place along the shape is no finding.
 */

// A pickup or drop-off type as GTFS writes it ("2"), whatever a feed wrote (2, "2.0", empty = regular).
const codeOf = (x) => {
  if (x === "0" || x === 0 || x === null || x === undefined || x === "") return "0";
  return /^\d+(?:\.0+)?$/.test(String(x)) ? String(parseInt(x, 10)) : String(x);
};

// Served only when booked with the agency (2), one way or both, never without: a call the driver serves on a sign (3)
// stands on the road the bus runs anyway, and keeps every check.
const bookedOnly = (pickup, dropOff) => {
  const p = codeOf(pickup);
  const d = codeOf(dropOff);
  return (p === "1" || p === "2") && (d === "1" || d === "2") && (p === "2" || d === "2");
};

/**
 * The indices of a pattern's `count` calls booked only on every one of its trips (`tripsBooked`: per trip, the indices
 * of its booked-only calls), when they are fewer than its regular calls. A run mostly on demand keeps every check: its
 * shape is the on-demand line itself, and a wrong one (drawn backwards) must stay said.
 */
const onDemandIndices = (count, tripsBooked) => {
  let common = null;
  for (const booked of tripsBooked) {
    const mine = new Set(booked);
    common = common ? new Set([...common].filter((i) => mine.has(i))) : mine;
    if (!common.size) return new Set();
  }
  if (!common || common.size * 2 >= count) return new Set();
  return common;
};

module.exports = { bookedOnly, onDemandIndices };
