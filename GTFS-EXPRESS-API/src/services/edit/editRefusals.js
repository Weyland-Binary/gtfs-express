/**
 * What the hand editor answers when it refuses an edit: a small set of typed refusals, one code a kind of cause,
 * each carrying the field, the value and the rule so that the web says it in the person's language
 * (refusal.<CODE>.* texts). The message is the rule in English, for a log and for the folded detail.
 */

"use strict";

const { refusal } = require("../refusal");
const writeGate = require("../db/writeGate");

/** A value as a text of a sentence: what was sent, a JSON for what is no text. */
const shown = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch (_) {
    return String(value);
  }
};

/** A field the row requires is absent or emptied. */
const fieldRequired = (field, rule = null) => refusal(400, "FIELD_REQUIRED", rule || `${field} is required.`, { field, ...(rule ? { rule } : {}) });

/** A value out of its list or its format: `rule` says what the field takes. */
const fieldInvalid = (field, value, rule) => refusal(400, "FIELD_INVALID", rule || `${field} does not take this value.`, { field, value: shown(value), ...(rule ? { rule } : {}) });

/** A field names a row that does not exist (404 where the row named is the request's own subject). */
const referenceNotFound = (field, value, { status = 400, table = null } = {}) => {
  const message = `${field} not found: ${shown(value)}`;
  const details = { field, value: shown(value), ...(table ? { table } : {}) };
  return status === 404 ? refusal(404, "REFERENCE_NOT_FOUND", message, details) : refusal(400, "REFERENCE_NOT_FOUND", message, details);
};

/** A key another row already holds. */
const keyTaken = (field, value, rule = null) => refusal(409, "KEY_TAKEN", rule || `${field} already exists: ${shown(value)}`, { field, value: shown(value) });

/** The row a request names is not there (any more). */
const rowNotFound = (table, id) => refusal(404, "ROW_NOT_FOUND", `${table}: no row ${shown(id)}`, { table, id: shown(id) });

/** Two times that do not follow each other: `field` (its `value`) may not come before `after` (its `after_value`). */
const timesOutOfOrder = (field, value, after, afterValue, rule) =>
  refusal(400, "TIMES_OUT_OF_ORDER", rule || `${field} (${shown(value)}) is before ${after} (${shown(afterValue)})`, { field, value: shown(value), after, after_value: shown(afterValue) });

/**
 * The network as it stands forbids the edit. `reason` is a stable word; the reasons that change what the person can
 * do have texts of their own on the web (refusal.EDIT_NOT_ALLOWED.<reason>.*).
 */
const editNotAllowed = (reason, message, details = {}, status = 409) =>
  status === 400 ? refusal(400, "EDIT_NOT_ALLOWED", message, { reason, ...details }) : refusal(409, "EDIT_NOT_ALLOWED", message, { reason, ...details });

/** The refusal of the first of `issues` (refusals), the others listed with it. */
const firstOf = (issues) => {
  if (!issues || issues.length === 0) return null;
  const [first, ...others] = issues;
  if (others.length === 0) return first;
  const brief = (e) => ({ code: e.code, message: e.message, ...(e.details || {}) });
  return Object.assign(first, { details: { ...(first.details || {}), issues: issues.map(brief) } });
};

let gtfsColumns = null;
/** Every column of the GTFS files the editor writes, read once from the import's table map. */
const columnsOfGtfs = () => {
  if (!gtfsColumns) gtfsColumns = new Set(Object.values(require("../db/feedImport").TABLE_MAP).flatMap((t) => t.columns || []));
  return gtfsColumns;
};

/**
 * Before any edit handler: a field of a GTFS file (or one of the editor's own `_` parameters) holds a text, a number
 * or nothing. A boolean, a list or an object would reach SQLite, which cannot bind it or binds a list as several
 * values, and answer a raw 500.
 */
const scalarFieldsGuard = (req, res, next) => {
  const body = req.body;
  if (!["POST", "PATCH", "PUT"].includes(req.method) || !body || typeof body !== "object" || Array.isArray(body)) return next();
  for (const [field, value] of Object.entries(body)) {
    if (!(field.startsWith("_") || columnsOfGtfs().has(field))) continue;
    if (value === null || value === undefined || typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) continue;
    return next(fieldInvalid(field, value, `${field} holds a text, a number or nothing.`));
  }
  return next();
};

/**
 * What an edit handler's catch forwards to the error middleware: a refusal as it is, a value SQLite cannot bind or a
 * constraint it enforced as the typed refusal of its cause, a lock another process holds on the network as
 * NETWORK_BUSY, anything else as the failure it is.
 */
const editError = (err) => {
  if (!err || (Number(err.status) >= 400 && typeof err.code === "string" && /^[A-Z][A-Z0-9_]+$/.test(err.code) && !err.code.startsWith("SQLITE_") && err.code !== "INVALID_VALUE_TYPE")) return err;
  if (writeGate.isBusy(err)) return writeGate.busy();
  if (err.code === "INVALID_VALUE_TYPE") return fieldInvalid(err.column || "", err.value, err.message);
  if ((err instanceof TypeError && /can only bind/.test(err.message)) || (err instanceof RangeError && /parameter/.test(err.message)))
    return fieldInvalid("", null, "A field holds a value that cannot be stored: strings, numbers and null only.");
  if (typeof err.code === "string" && err.code.startsWith("SQLITE_CONSTRAINT")) {
    const column = (/constraint failed: \w+\.(\w+)/.exec(err.message || "") || [])[1] || "";
    if (err.code === "SQLITE_CONSTRAINT_PRIMARYKEY" || err.code === "SQLITE_CONSTRAINT_UNIQUE") return keyTaken(column, "", `A row already holds this key (${column || "key"}).`);
    if (err.code === "SQLITE_CONSTRAINT_NOTNULL") return fieldRequired(column);
    if (err.code === "SQLITE_CONSTRAINT_FOREIGNKEY") return refusal(400, "REFERENCE_NOT_FOUND", "A field names a row that does not exist.", { field: "", value: "" });
    return fieldInvalid(column, null, "The value breaks a rule of its table.");
  }
  return err;
};

module.exports = { shown, fieldRequired, fieldInvalid, referenceNotFound, keyTaken, rowNotFound, timesOutOfOrder, editNotAllowed, firstOf, editError, scalarFieldsGuard };
