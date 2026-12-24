/**
 * Long reads written once as generators, run either whole (drain) or in slices that hand the event loop back between
 * them (slices): a reader that can wait never holds the server for others. A step yields where it may pause; what it
 * yields is ignored, but for `{ progress }`, the share of the work done, which the slices report.
 */

"use strict";

const SLICE_MS = 25;

/** Runs the steps to their end at once and answers their value. */
const drain = (steps) => {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
};

// One pause ends per turn of the event loop, in the order asked: several runs under way take their slices in turn,
// and the requests of everyone else are read between any two of them. Pauses ending together would run a slice of each
// run back to back, a request waiting for them all. A pause counts the turns it owes and never waits on another's end.
let waiting = 0;
const later = () =>
  new Promise((resolve) => {
    let ahead = waiting;
    waiting += 1;
    const turn = () => {
      if (ahead > 0) {
        ahead -= 1;
        setImmediate(turn);
        return;
      }
      waiting -= 1;
      resolve();
    };
    setImmediate(turn);
  });

/**
 * Runs the steps a slice of about `sliceMs` at a time and answers their value. `onProgress(share)` hears each progress
 * yielded; `stopped()`, asked between the slices, ends the run with the error it answers.
 */
const slices = async (steps, { sliceMs = SLICE_MS, onProgress = null, stopped = null } = {}) => {
  for (;;) {
    const started = performance.now();
    let step;
    do {
      step = steps.next();
      if (!step.done && step.value && typeof step.value.progress === "number" && onProgress) onProgress(step.value.progress);
    } while (!step.done && performance.now() - started < sliceMs);
    if (step.done) return step.value;
    await later();
    const reason = stopped ? stopped() : null;
    if (reason) {
      steps.return();
      throw reason;
    }
  }
};

module.exports = { drain, slices, breathe: later, SLICE_MS };
