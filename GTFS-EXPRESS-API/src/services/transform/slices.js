/**
 * Long reads written once as generators, run either whole (drain) or in slices that hand the event loop back between
 * them (slices): a reader that can wait never holds the server for others. A step yields where it may pause; what it
 * yields is ignored, but for `{ progress }`, the share of the work done, which the slices report, and for a promise,
 * which they wait for: the step is given back what it answers, and one that fails ends the run on its error.
 */

"use strict";

const SLICE_MS = 25;

/** Runs the steps to their end at once and answers their value. Nothing can be waited for here. */
const drain = (steps) => {
  let step = steps.next();
  while (!step.done) {
    if (step.value instanceof Promise) {
      steps.return();
      throw new TypeError("a step that waits is run by slices, not drained");
    }
    step = steps.next();
  }
  return step.value;
};

/** The steps of a part of a longer read, the progress they yield mapped into [from, to] of the whole. */
function* part(steps, from, to) {
  try {
    let step = steps.next();
    while (!step.done) {
      const told = step.value;
      step = steps.next(yield typeof told?.progress === "number" ? { progress: from + (to - from) * told.progress } : told);
    }
    return step.value;
  } finally {
    steps.return();
  }
}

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

// The works somebody waits for, a network being opened among them: whatever is read ahead of any need gives way to
// them.
let waitedFor = 0;
/** What `work()` answers, somebody waiting for it meanwhile. */
const waited = async (work) => {
  waitedFor += 1;
  try {
    return await work();
  } finally {
    waitedFor -= 1;
  }
};
/** Whether somebody waits for such a work now. */
const isWaitedFor = () => waitedFor > 0;

// A run that gives way asks this often whether it may go on.
const HELD_MS = 20;

/** Waits while `behind()` answers true, and `stopped()` has no reason for it to end: held, it can still leave. */
const giveWay = async (behind, stopped = null) => {
  while (behind && behind() && !(stopped && stopped())) await new Promise((resolve) => setTimeout(resolve, HELD_MS));
};

/**
 * Runs the steps a slice of about `sliceMs` at a time and answers their value. `onProgress(share)` hears each progress
 * yielded; `stopped()`, asked between the slices, ends the run with the error it answers, `behind()` holds it for as
 * long as it answers true, and `between(ms)`, told how long the last slice took, is waited for: one that fails ends it.
 * Somebody waits for a run, unless it is given `behind`: whether it is to give way is then its caller's to say.
 */
const slices = (steps, how = {}) => (how.behind ? sliced(steps, how) : waited(() => sliced(steps, how)));

const sliced = async (steps, { sliceMs = SLICE_MS, onProgress = null, stopped = null, behind = null, between = null }) => {
  let given;
  for (;;) {
    const started = performance.now();
    let step;
    do {
      step = steps.next(given);
      given = undefined;
      if (!step.done && step.value && typeof step.value.progress === "number" && onProgress) onProgress(step.value.progress);
    } while (!step.done && !(step.value instanceof Promise) && performance.now() - started < sliceMs);
    if (step.done) return step.value;
    const took = performance.now() - started;
    try {
      if (step.value instanceof Promise) given = await step.value;
      // Even for what was already there: a request is read between any two slices.
      await later();
      await giveWay(behind, stopped);
      const reason = stopped ? stopped() : null;
      if (reason) throw reason;
      if (between) await between(took);
    } catch (err) {
      steps.return();
      throw err;
    }
  }
};

module.exports = { drain, slices, part, breathe: later, giveWay, waited, isWaitedFor, SLICE_MS, HELD_MS };
