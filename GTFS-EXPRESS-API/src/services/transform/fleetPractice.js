// Part of the hosted edition of GTFS Express (https://gtfsexpress.com), not of this source: see services/hostedEdition.js.
// The community edition estimates a feed's vehicles without reading its blocks.
const rest = require("../hostedEdition").absent("transform/fleetPractice");
const { fleetWithoutBlocks, fleetWithoutBlocksSteps } = require("./fleetEstimate");

const standard = {
  fleetOn: (model, date, { like = model, routes = null, interlined = false } = {}) => fleetWithoutBlocks(model, date, { like, routes, interlined }),
  fleetOnSteps: (model, date, { like = model, routes = null, interlined = false } = {}) => fleetWithoutBlocksSteps(model, date, { like, routes, interlined }),
  practiceOn: () => null,
  practiceFor: () => null,
};

module.exports = new Proxy(standard, { get: (target, prop) => (prop in target ? target[prop] : rest[prop]) });
