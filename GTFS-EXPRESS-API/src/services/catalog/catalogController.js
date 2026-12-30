/** The public networks serving a place, and one of them opened as a new session like an upload. */

"use strict";

const territoryService = require("../network/territoryService");
const catalogService = require("./catalogService");
const { areasOfUrl, regionsOfAreas, communeNamed, sameName } = require("./panCatalog");
const { recordEvent, extractReqMeta } = require("../eventLogger");

// The places the search resolved, for the same search made again and for the open that follows it to know the
// network's country; bounded, the oldest dropped first.
const _places = new Map();
const MAX_PLACES = 64;
const keepPlace = (query, resolved) => {
  if (!resolved) return;
  _places.delete(query);
  if (_places.size >= MAX_PLACES) _places.delete(_places.keys().next().value);
  _places.set(query, resolved);
};

/** The French région a place's display name names (one of its comma-separated parts), or null. */
const regionOfPlace = (displayName) => {
  const { FR_REGION_NAMES } = require("../network/schoolCalendar")._internals;
  for (const part of String(displayName || "").split(",")) {
    const letters = part.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z]/g, "");
    if (FR_REGION_NAMES[letters]) return part.trim();
  }
  return null;
};

/**
 * The French région that gives a network its school zone, its school periods then resolved without asking: the one it
 * is published for; the place's when that is one of several, or when the lists say nothing of the feed's areas.
 */
const schoolRegionOf = (publishedAreas, place) => {
  const found = regionOfPlace(place?.display_name);
  const own = publishedAreas ? regionsOfAreas(publishedAreas) : [found];
  return regionOfPlace(own.length === 1 ? own[0] : own.find((name) => sameName(name, found)));
};

// A French town this large is always found by its name, even where the geocoder places that name abroad (Valence).
const TOWN_FROM = 10_000;
// For a minute after it failed, the geocoder is spared those towns: asked on, it refuses for longer.
const SPARED_MS = 60 * 1000;
let failedAt = -Infinity;

/** The place the words name by the geocoder; where it does not answer (`failed`), the commune of that very name, if any. */
const locate = async (query) => {
  const named = Date.now() - failedAt < SPARED_MS ? communeNamed(query, { atLeast: TOWN_FROM }) : null;
  if (named) return { place: named, failed: true };
  try {
    const place = await territoryService._internals.resolvePlace(query, fetch);
    failedAt = -Infinity;
    return { place };
  } catch (failed) {
    console.warn("[catalog] the geocoder did not answer:", failed.message);
    failedAt = Date.now();
    return { place: communeNamed(query), failed };
  }
};

const MAX_LISTED = 30;

/** The networks of the place and, when it is abroad, of the French town of that name: first, unless the place bears it too. */
const networksOf = async (place, query) => {
  const namesake = place.country_code === "FR" ? null : communeNamed(query, { atLeast: TOWN_FROM });
  if (!namesake) return { place, ...(await catalogService.findFeedsDetailed({ place })) };
  const [french, abroad] = await Promise.all([catalogService.findFeedsDetailed({ place: namesake }), catalogService.findFeedsDetailed({ place }).catch(() => ({ feeds: [] }))]);
  const kept = french.feeds.slice(0, MAX_LISTED - abroad.feeds.length);
  return sameName(place.name, query) ? { ...french, place, feeds: [...abroad.feeds, ...kept] } : { ...french, place: namesake, feeds: [...kept, ...abroad.feeds] };
};

const getCatalog = async (req, res) => {
  const place = typeof req.query?.place === "string" ? req.query.place.trim() : "";
  if (place.length < 2) return res.status(400).json({ error: "INVALID_INPUT", message: "place is required." });
  try {
    const query = place.slice(0, 200);
    // The words are a place (a town, an urban area) or a network's own name (its brand): both are asked at once.
    // A place searched before is not asked of the geocoder again.
    const known = _places.get(place);
    const [{ place: resolved, failed }, byName] = await Promise.all([known ? { place: known } : locate(query), catalogService.findFeedsByName(query).catch(() => ({ feeds: [], sources: null }))]);
    if (!resolved) {
      if (!byName.feeds.length) {
        if (failed) throw failed;
        require("../admin/productLedger").searchMiss("finder", query);
        return res.status(404).json({ error: "PLACE_NOT_FOUND", message: `No place and no network found for "${query}".` });
      }
      return res.json({ place: query, feeds: byName.feeds, sources: byName.sources, codes: null, light: true, by_name: true });
    }
    if (!failed) keepPlace(place, resolved);
    const { place: found, feeds, sources, codes } = await networksOf(resolved, query);
    // A network named exactly by the words comes first, as does one whose French authority bears them when the geocoder
    // places them abroad (« Pays Basque »); the place's networks follow, each once.
    const named = byName.feeds.filter((f) => f.name_match === "exact" || (f.name_match === "owner" && resolved.country_code !== "FR"));
    const seen = new Set();
    const merged = [...named, ...feeds].filter((f) => !seen.has(f.id) && seen.add(f.id)).slice(0, MAX_LISTED);
    // A place that exists and publishes no network is a search without a result too.
    if (!merged.length) require("../admin/productLedger").searchMiss("finder", query);
    // Found by its name, the network is what was asked: the words are said back, not a place of the same name elsewhere.
    return res.json({ place: named.length ? query : found.display_name, feeds: merged, sources, codes, light: true, ...(named.length ? { by_name: true } : {}) });
  } catch (err) {
    return res.status(err.status || 502).json(failureOf(err, { error: "CATALOG_FAILED", message: "The catalogue of published networks could not be read: try again in a moment." }));
  }
};

// Our own refusals (a code and a status) keep their words; an upstream's or an untyped error's stay in the log.
const failureOf = (err, fallback) => {
  if (err && err.code && err.status) return { error: err.code, message: err.message, ...(err.details || {}) };
  console.warn(`[catalog] ${fallback.error}:`, err && err.message);
  return fallback;
};

const openCatalogFeed = async (req, res) => {
  const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
  if (!/^https?:\/\/\S+$/i.test(url) || url.length > 2000) return res.status(400).json({ error: "INVALID_INPUT", message: "url (http/https, a GTFS zip) is required." });
  const name = typeof req.body?.name === "string" ? req.body.name.slice(0, 120) : null;
  const place = typeof req.body?.place === "string" ? req.body.place.trim() : "";
  const searched = _places.get(place);
  // The feed's own country before the place's: the networks of one name can be of two countries.
  const countryCode = catalogService.countryOf(url) || searched?.country_code || null;
  // What the access point says the feed covers is kept with the session: the network's territory without a guess.
  const publishedAreas = areasOfUrl(url);
  const town = countryCode !== "FR" ? null : searched?.country_code === "FR" ? searched : communeNamed(place);
  const schoolRegion = schoolRegionOf(publishedAreas, town);
  const started = Date.now();
  // The door's place is held while the feed is downloaded and read, whether its sender waits for the answer or not.
  const leave = req.holdInFlight ? req.holdInFlight() : () => {};
  if (!leave) return res.status(503).json({ error: "SERVER_BUSY", message: "Too many files are being received at once. Try again in a few seconds.", retryAfterSec: 5 });
  try {
    const r = await require("./feedSessionService").openFeedAsSession(url, { name, req, countryCode, schoolRegion, publishedAreas, repairDoor: req.body?.door === "repair" });
    recordEvent("network.catalog_open", { ...extractReqMeta(req), routes: r.counts?.routes ?? null, trips: r.counts?.trips ?? null, durationMs: Date.now() - started });
    return res.status(201).json(r);
  } catch (err) {
    return res.status(err.status || 502).json(failureOf(err, { error: "OPEN_FAILED", message: "The network could not be opened: try again in a moment." }));
  } finally {
    if (leave) leave();
  }
};

const reset = () => {
  _places.clear();
  failedAt = -Infinity;
};

module.exports = { getCatalog, openCatalogFeed, _internals: { reset, SPARED_MS } };
