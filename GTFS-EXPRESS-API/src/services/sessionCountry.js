/**
 * A session's country, school region and published areas, when known. Every validation of the session passes the
 * country to the canonical validator (`-c`), which applies that country's rules (phone numbers, for one).
 */

"use strict";

const fs = require("fs");
const path = require("path");
const { GTFS_UPLOAD_DIR } = require("./sessionManager");
const { writeJsonAtomic, readJsonIfThere } = require("../utils/jsonFile");

const CC_RE = /^[a-z]{2}$/;

const normalizeCountryCode = (raw) => {
  const cc = String(raw || "").trim().toLowerCase();
  return CC_RE.test(cc) ? cc : null;
};

/** Lowercase ISO 3166-1 alpha-2, or null. */
const sessionCountryCode = (sessionId) => {
  if (!sessionId) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(GTFS_UPLOAD_DIR, sessionId, "_session_meta.json"), "utf8"));
    return normalizeCountryCode(meta.country_code);
  } catch {
    return null;
  }
};

// The place the catalogue was searched for (a région, a zone letter): without it, a regional country's school
// periods are asked of the person.
const sessionSchoolRegion = (sessionId) => {
  if (!sessionId) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(GTFS_UPLOAD_DIR, sessionId, "_session_meta.json"), "utf8"));
    const r = typeof meta.school_region === "string" ? meta.school_region.trim() : "";
    return r ? r.slice(0, 80) : null;
  } catch {
    return null;
  }
};

const AREA_TYPES = new Set(["commune", "epci", "departement", "region", "pays"]);
const MAX_AREAS = 60;

/** The areas a publisher says its feed covers, as a session keeps them: [{ type, code, name }], or null when none. */
const cleanPublishedAreas = (raw) => {
  const out = [];
  for (const a of Array.isArray(raw) ? raw : []) {
    const type = String(a?.type || "").trim().toLowerCase();
    const code = String(a?.code || "").trim().toUpperCase();
    if (!AREA_TYPES.has(type) || !/^[0-9A-Z]{1,12}$/.test(code)) continue;
    out.push({ type, code, name: String(a?.name || "").trim().slice(0, 120) });
    if (out.length >= MAX_AREAS) break;
  }
  return out.length ? out : null;
};

/** The areas the session's feed was published for, when it was opened from the catalogue; null otherwise. */
const sessionPublishedAreas = (sessionId) => {
  if (!sessionId) return null;
  try {
    return cleanPublishedAreas(JSON.parse(fs.readFileSync(path.join(GTFS_UPLOAD_DIR, sessionId, "_session_meta.json"), "utf8")).published_areas);
  } catch {
    return null;
  }
};

/** Keeps the school region the person gives for a session's network, so that it is asked once. */
const keepSchoolRegion = (sessionId, region) => {
  const folder = path.join(GTFS_UPLOAD_DIR, sessionId);
  const own = String(region || "").trim().slice(0, 80);
  if (!own || !fs.existsSync(folder)) return;
  const file = path.join(folder, "_session_meta.json");
  const meta = readJsonIfThere(file) || {};
  if (meta.school_region !== own) writeJsonAtomic(file, { ...meta, school_region: own });
};

/**
 * The country of a feed whose session does not know it (a file a person dropped), from its agency's time zone when
 * that zone belongs to one country only; any other answers null, never a guess.
 */
const TZ_COUNTRY = {
  "Europe/Paris": "fr",
  "America/Guadeloupe": "fr",
  "America/Martinique": "fr",
  "America/Cayenne": "fr",
  "Indian/Reunion": "fr",
  "Indian/Mayotte": "fr",
  "Europe/Brussels": "be",
  "Europe/Luxembourg": "lu",
  "Europe/Zurich": "ch",
  "Europe/Monaco": "mc",
  "Europe/Andorra": "ad",
};
const countryOfFeed = (db) => {
  try {
    const rows = db.prepare("SELECT DISTINCT agency_timezone AS tz FROM agency WHERE agency_timezone IS NOT NULL AND agency_timezone <> ''").all();
    const found = [...new Set(rows.map((r) => TZ_COUNTRY[String(r.tz).trim()]).filter(Boolean))];
    return found.length === 1 ? found[0] : null;
  } catch {
    return null; // no agency table
  }
};

// Every time zone's countries, as the platform's own data lists them, a former code read as the country it became.
let byZone = null;
const countriesByZone = () => {
  if (byZone) return byZone;
  byZone = new Map();
  for (let a = 65; a < 91; a++) {
    for (let b = 65; b < 91; b++) {
      let zones = [];
      let region = null;
      try {
        const locale = new Intl.Locale(`und-${String.fromCharCode(a, b)}`);
        zones = (typeof locale.getTimeZones === "function" ? locale.getTimeZones() : locale.timeZones) || [];
        region = locale.region.toLowerCase();
      } catch {
        continue; // no such region
      }
      for (const zone of zones) byZone.set(zone, (byZone.get(zone) || new Set()).add(region));
    }
  }
  return byZone;
};

// The zones of the database that are an offset, not a place: the platform reads them as one of the places that use it.
const NO_PLACE = /^(?:Etc\/.*|GMT.*|UTC|UCT|Zulu|Universal|Greenwich|[CEMW]ET|[EMH]ST|[A-Z]{3}\d[A-Z]{3})$/;

/** The country a feed runs in by its agencies' time zones, wherever they lie: the one they all belong to, else null. */
const countryOfZones = (db) => {
  try {
    const found = new Set();
    for (const { tz } of db.prepare("SELECT DISTINCT agency_timezone AS tz FROM agency WHERE agency_timezone IS NOT NULL AND agency_timezone <> ''").all()) {
      const zone = String(tz).trim();
      if (NO_PLACE.test(zone)) return null;
      let name = zone;
      try {
        name = new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
      } catch {
        return null; // no time zone of the database
      }
      const countries = TZ_COUNTRY[zone] ? new Set([TZ_COUNTRY[zone]]) : countriesByZone().get(name);
      if (!countries || countries.size !== 1) return null;
      found.add([...countries][0]);
    }
    return found.size === 1 ? [...found][0] : null;
  } catch {
    return null; // no agency table
  }
};

/** The session's country, else its feed's own. */
const countryCodeOf = (sessionId, db) => sessionCountryCode(sessionId) || (db ? countryOfZones(db) : null);

module.exports = { sessionCountryCode, normalizeCountryCode, sessionSchoolRegion, keepSchoolRegion, cleanPublishedAreas, sessionPublishedAreas, countryOfFeed, countryCodeOf, TZ_COUNTRY };
