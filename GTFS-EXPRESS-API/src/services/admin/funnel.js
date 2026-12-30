// Part of the hosted edition of GTFS Express (https://gtfsexpress.com), not of this source: see services/hostedEdition.js.
// The community edition counts no step of a visit.
module.exports = { record: () => {}, track: (req, res) => res.status(204).end() };
