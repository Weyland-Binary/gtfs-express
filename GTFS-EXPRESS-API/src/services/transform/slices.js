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

const later = () => new Promise((resolve) => setImmediate(resolve));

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
