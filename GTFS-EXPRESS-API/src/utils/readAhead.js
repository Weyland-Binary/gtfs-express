/**
 * What the page « Demande » asks for before its reader needs it says so in a header, which the rate limiters and the
 * performance log read before any body is: it is nobody's request yet.
 */

"use strict";

const { routedPath } = require("../services/paidAccess");

// Its workbook is no reading: somebody waits for it.
const READINGS = /^\/gtfs\/documents\/demand\/(?!xlsx$)/;

const isReadAhead = (req) => req.method === "POST" && req.get("X-Read-Ahead") === "1" && READINGS.test(routedPath(String(req.originalUrl || "").split("?")[0]));

module.exports = { isReadAhead };
