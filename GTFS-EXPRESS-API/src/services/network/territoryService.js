/**
 * territoryService — a place and its public calendars, from public keyless sources:
 *
 *   resolvePlace(query, fetchImpl)                         Nominatim (OpenStreetMap): centre, box, country
 *   fetchHolidays(countryCode, years, fetchImpl)           Nager.Date: the country's public holidays
 *   fetchSchoolHolidays(countryCode, from, to, fetchImpl)  OpenHolidays: school holidays, by region
 */

"use strict";

const config = require("../../config");

// These sources answer in a moment, and a person waits for them: a search, the base of a period.
const PLACE_TIMEOUT_MS = 6000;
const CALENDAR_TIMEOUT_MS = 8000;
// A town, not a region: the box the catalogue search reads is capped.
const MAX_BBOX_SIDE_KM = 30;
const USER_AGENT = "gtfs-express/1.0 (contact via app)";

const num = (v) => {
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
const ymd = (iso) => String(iso || "").slice(0, 10).replace(/-/g, "");

/** The body is read inside the timed scope: headers can arrive and the body never end. */
const getJson = async (fetchImpl, url, init, ms) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal, headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
};

const resolvePlace = async (query, fetchImpl) => {
  const u = new URL(config.NOMINATIM_URL);
  u.pathname = `${u.pathname.replace(/\/$/, "")}/search`;
  u.searchParams.set("q", query);
  u.searchParams.set("format", "jsonv2");
  u.searchParams.set("limit", "1");
  u.searchParams.set("addressdetails", "1");
  u.searchParams.set("extratags", "1");
  const rows = await getJson(fetchImpl, u.toString(), {}, PLACE_TIMEOUT_MS);
  const r = Array.isArray(rows) ? rows[0] : null;
  if (!r) return null;
  const bb = (r.boundingbox || []).map(Number);
  const lat = num(r.lat);
  const lon = num(r.lon);
  if (lat == null || lon == null) return null;
  let bbox = bb.length === 4 && bb.every(Number.isFinite) ? [bb[0], bb[2], bb[1], bb[3]] : null; // [S, W, N, E]
  const half = MAX_BBOX_SIDE_KM / 2;
  const dLat = half / 111;
  const dLon = half / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  if (!bbox || bbox[2] - bbox[0] > 2 * dLat || bbox[3] - bbox[1] > 2 * dLon) {
    bbox = [Math.max(bbox ? bbox[0] : -90, lat - dLat), Math.max(bbox ? bbox[1] : -180, lon - dLon), Math.min(bbox ? bbox[2] : 90, lat + dLat), Math.min(bbox ? bbox[3] : 180, lon + dLon)];
  }
  return {
    query,
    name: r.name || r.display_name?.split(",")[0] || query,
    display_name: r.display_name || query,
    country_code: (r.address?.country_code || "").toUpperCase() || null,
    country: r.address?.country || null,
    lat,
    lon,
    bbox,
    osm_type: r.osm_type || null,
    osm_id: r.osm_id || null,
    insee: r.extratags?.["ref:INSEE"] || null, // the official code of a French commune, département or région
    type: r.type || null,
    wikidata: r.extratags?.wikidata || null,
    population_osm: num(r.extratags?.population),
  };
};

// Both calendar services want the ISO code in capitals: a session's country is kept lowercase (sessionCountry), and
// openholidays answers « fr » with an empty list — every school period then unknown.
const isoUpper = (code) => String(code || "").trim().toUpperCase();

/** `local`: the holidays of some regions only come too, with the regions they hold in. */
const fetchHolidays = async (countryCode, years, fetchImpl, { local = false } = {}) => {
  countryCode = isoUpper(countryCode);
  const out = [];
  for (const y of years) {
    const rows = await getJson(fetchImpl, `${config.NAGER_URL}/api/v3/PublicHolidays/${y}/${countryCode}`, {}, CALENDAR_TIMEOUT_MS);
    for (const h of Array.isArray(rows) ? rows : []) {
      // A regional holiday is not for a whole-country calendar, nor a day that is no day off (a school's, an observance).
      const partial = h.global === false || (Array.isArray(h.types) && h.types.length > 0 && !h.types.some((x) => x === "Public" || x === "Bank"));
      if (h.global === false && !local) continue;
      out.push({ date: ymd(h.date), name: h.localName || h.name, en: h.name, ...(local && partial ? { regions: Array.isArray(h.counties) ? h.counties : [] } : {}) });
    }
  }
  return out;
};

const fetchSchoolHolidays = async (countryCode, from, to, fetchImpl) => {
  countryCode = isoUpper(countryCode);
  const u = new URL(`${config.OPENHOLIDAYS_URL}/SchoolHolidays`);
  u.searchParams.set("countryIsoCode", countryCode);
  u.searchParams.set("validFrom", from);
  u.searchParams.set("validTo", to);
  const rows = await getJson(fetchImpl, u.toString(), {}, CALENDAR_TIMEOUT_MS);
  const out = [];
  for (const h of Array.isArray(rows) ? rows : []) {
    const name = Array.isArray(h.name) ? h.name.find((n) => n.language === countryCode)?.text || h.name[0]?.text : String(h.name || "");
    // Every region is kept: a France-wide period lists 15 (the zones come last), a Swiss one up to 26 cantons. A country
    // may split its calendar by groups instead (Belgium's communities, the Dutch regions): they are its zones.
    const codes = (list) => (Array.isArray(list) ? list : []).map((s) => s.shortName || s.code).filter(Boolean);
    const groups = codes(h.groups);
    const regions = [...groups, ...codes(h.subdivisions)].slice(0, 60);
    out.push({ start: ymd(h.startDate), end: ymd(h.endDate), name, regions, ...(groups.length ? { groups } : {}), nationwide: h.nationwide === true || !regions.length });
  }
  return out;
};

/** The names of a country's school zones, in a language of its own or English: Map(code → name); none rather than a part of them. */
const fetchZoneNames = async (countryCode, language, fetchImpl) => {
  const out = new Map();
  const read = (list) => {
    for (const s of Array.isArray(list) ? list : []) {
      const name = Array.isArray(s.name) ? s.name.find((n) => n.language === language)?.text || s.name[0]?.text : null;
      if (name) out.set(s.shortName || s.code, name);
      read(s.children);
    }
  };
  const listOf = (path) => {
    const u = new URL(`${config.OPENHOLIDAYS_URL}/${path}`);
    u.searchParams.set("countryIsoCode", isoUpper(countryCode));
    u.searchParams.set("languageIsoCode", language);
    return getJson(fetchImpl, u.toString(), {}, CALENDAR_TIMEOUT_MS);
  };
  (await Promise.all(["Subdivisions", "Groups"].map(listOf))).forEach(read);
  return out;
};

module.exports = { _internals: { resolvePlace, fetchHolidays, fetchSchoolHolidays, fetchZoneNames } };
