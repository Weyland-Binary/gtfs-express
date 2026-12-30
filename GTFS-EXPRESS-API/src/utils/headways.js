/**
 * The departures a headway trip (frequencies.txt) stands for: counted whole, and laid out one by one while there is
 * room, for a file of a few lines can stand for millions of them. Past the room every trip keeps one departure in so
 * many over the whole of its windows: a service read thinner, never one that stops before its evening.
 */

"use strict";

// The calls laid out together: a whole network's, and what a page shows of one line or one stop.
const ROOM = { network: 20_000_000, page: 100_000 };
// The closest departures of one trip read as such, and what they make round the clock.
const CLOSEST_S = 10;
const MOST = 86_400 / CLOSEST_S;

const runsIn = (w) => Math.max(0, Math.ceil((w.end - w.start) / w.headway));

/** The departures of a trip's windows, counted. */
const runsOf = (windows) => windows.reduce((n, w) => n + runsIn(w), 0);

/** The last departure of a window that has one. */
const lastStart = (w) => w.start + (runsIn(w) - 1) * w.headway;

/** The departures each trip may be laid out as, `trips` ([its windows, its calls]) being laid together in `room` calls. */
const mostStarts = (trips, room) => {
  let whole = 0;
  let once = 0;
  for (const [windows, calls] of trips) {
    whole += Math.min(MOST, runsOf(windows)) * calls;
    once += calls;
  }
  return whole <= room ? MOST : Math.max(1, Math.floor(room / once));
};

/** The departures of a trip's windows (seconds), one list a window, `most` in all. */
const startsByWindow = (windows, most = MOST) => {
  const every = Math.max(1, Math.ceil(runsOf(windows) / most));
  let before = 0;
  return windows.map((w) => {
    const runs = runsIn(w);
    const starts = [];
    for (let k = (every - (before % every)) % every; k < runs; k += every) starts.push(w.start + k * w.headway);
    before += runs;
    return starts;
  });
};

module.exports = { mostStarts, runsOf, lastStart, startsByWindow, CLOSEST_S, MOST, ROOM };
