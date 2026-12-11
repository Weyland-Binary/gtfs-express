/**
 * GET /inventory/:kind: one page of the network's lines, stops, trips, shapes or agencies, searched, filtered and
 * sorted on the server (services/network/inventory). Free, like the reader.
 */

"use strict";

const { requireSession } = require("../sessionAccess");
const { modelReady } = require("../transform/sessionModel");
const { refusal } = require("../refusal");
const { loadReport } = require("../validationReportStore");
const { KINDS, MAPPED, geometryOf, pageOf, tableReady } = require("./inventory");

const text = (v, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

/** GET /inventory/:kind?q=&sort=&dir=&offset=&limit=&filters=a,b&route=&agency=&whole=1 */
const getInventory = async (req, res, next) => {
  try {
    const kind = String(req.params.kind || "");
    if (!KINDS.includes(kind)) return next(refusal(400, "INVALID_INPUT", `kind must be one of ${KINDS.join(", ")}.`));
    const session = requireSession(req, res);
    if (!session) return;
    const model = await modelReady(session.sessionId, session.db);
    const rows = await tableReady(model, session.db, kind);
    const kept = loadReport(session.sessionId);
    const page = pageOf(model, rows, kind, {
      q: text(req.query.q),
      sort: text(req.query.sort, 40) || "default",
      dir: req.query.dir === "desc" ? "desc" : "asc",
      offset: Math.max(0, parseInt(req.query.offset, 10) || 0),
      limit: parseInt(req.query.limit, 10) || 100,
      filters: text(req.query.filters, 400).split(",").filter(Boolean),
      route: req.query.route ? text(req.query.route) : null,
      agency: req.query.agency != null ? text(req.query.agency) : null,
      service: req.query.service ? text(req.query.service) : null,
      whole: req.query.whole === "1",
      idsOnly: req.query.ids === "1",
      report: kept?.report || null,
      reportStamp: String(kept?.savedAt ?? ""),
    });
    res.json(page);
  } catch (err) {
    next(err);
  }
};

/** GET /inventory/:kind/:id/geometry: what a line, a stop, a trip or a shape looks like on a map. */
const getGeometry = async (req, res, next) => {
  try {
    const kind = String(req.params.kind || "");
    if (!MAPPED.has(kind)) return next(refusal(400, "INVALID_INPUT", `kind must be one of ${[...MAPPED].join(", ")}.`));
    const session = requireSession(req, res);
    if (!session) return;
    const model = await modelReady(session.sessionId, session.db);
    res.json(geometryOf(model, session.db, kind, text(req.params.id, 400)));
  } catch (err) {
    next(err);
  }
};

module.exports = { getInventory, getGeometry };
