/**
 * Which process the system ends when the container runs out of memory. Left to itself it picks the largest, and the
 * API with its databases mapped weighs more than any child: everyone's server would stop for one network. A child is
 * marked as the one to end instead; whoever started it already answers for a child that is killed.
 */

"use strict";

const fs = require("fs");

// Out of 1 000, a share of the container's memory added to what the process weighs: above anything the API holds.
const FIRST = 1000;
const BEFORE_THE_API = 900;

const files = { write: (file, text) => fs.writeFileSync(file, text) };

/** Marks a child just started and returns it. A process may always raise its own children's mark; elsewhere than on Linux, nothing. */
const expendable = (child, mark = BEFORE_THE_API) => {
  if (child && child.pid && process.platform === "linux") {
    try {
      files.write(`/proc/${child.pid}/oom_score_adj`, String(mark));
    } catch {
      /* already ended, or a system that does not let it */
    }
  }
  return child;
};

module.exports = { expendable, FIRST, BEFORE_THE_API, _internals: { files } };
