/**
 * The public transit feeds of France from its National Access
 * Point, transport.data.gouv.fr: every published GTFS with the area it
 * officially covers (commune, EPCI, département, région, the whole
 * country), its validity and content, and — from the access point's own
 * stop index — whether it really serves the place. A network known by its
 * brand is found by name (findPanFeedsByName), the brand named exactly first.
 *
 * The place is matched to its commune (the official code its geocoder gives,
 * else its point), EPCI, département and région through geo.api.gouv.fr: the
 * same official codes the access point uses for the areas its datasets cover.
 * A place named after a département or a région widens "the place" to it.
 *
 * Tiers, most relevant first:
 *   local         a commune or EPCI of the place (the urban network, its
 *                 demand-responsive and school services)
 *   departmental  the département (interurban and school networks)
 *   regional      the région (regional trains and coaches)
 *   nearby        another commune or EPCI of the département, or a network
 *                 of another area whose stops really serve the place (lines
 *                 coming in from outside)
 *   national      the whole country, kept only when it has stops at the
 *                 place (SNCF, long-distance coaches)
 * Within a tier: current timetables before future, unknown and expired
 * ones; commercial before school-only; the ones serving the place most,
 * then the largest. Each GTFS resource of a dataset is a feed (a dataset
 * may publish several perimeters, or a lighter variant for real time).
 *
 * The access point's list and the geography's are kept at hand (keptList): the
 * search of a town asks the access point for the stops around it, nothing else.
 *
 * Throws when the access point or the place's commune cannot be read: the caller
 * falls back to the Mobility Database. The stop index is optional (without
 * it, national feeds are kept unverified).
 */

"use strict";

const config = require("../../config");
const { keptList } = require("./keptList");
const { track } = require("../../utils/pendingWork");

const TTL_MS = 6 * 60 * 60 * 1000;
const GEO_TTL_MS = 24 * 60 * 60 * 1000;
const LIST_TIMEOUT_MS = 60000;
const TIMEOUT_MS = 15000;
const STOPS_TIMEOUT_MS = 6000; // answered in two seconds at most when it answers, and a search can do without
const SECOND_ASK_MS = 800;
const MAX_FEEDS = 24;
const STOP_BOX_DEG = 0.04; // ≈ 4.5 km each side of the centre
const NEARBY_MIN_STOPS = 10; // a network of another area kept when it really serves the place

const TIERS = ["local", "departmental", "regional", "nearby", "national"];
const STATUS_RANK = { current: 0, future: 1, unknown: 2, expired: 3 };

const FAILURE_TTL_MS = 5 * 60 * 1000; // a failed answer is not asked again for five minutes

// Keys come from the places people search (stops:lat,lon, geo:lat,lon): the least recently used go past MAX_ENTRIES.
// A key already asked for shares its answer in flight, so a burst of searches makes one request upstream.
const MAX_ENTRIES = 500;
const _cache = new Map(); // key → { at, value } | { at, error }, oldest use first
const _inFlight = new Map(); // key → promise
const remember = (key, entry) => {
  _cache.delete(key);
  _cache.set(key, entry);
  while (_cache.size > MAX_ENTRIES) _cache.delete(_cache.keys().next().value);
};
const cached = async (key, ttl, fn) => {
  const hit = _cache.get(key);
  if (hit && hit.error && Date.now() - hit.at < FAILURE_TTL_MS) throw hit.error;
  if (hit && !hit.error && Date.now() - hit.at < ttl) {
    remember(key, hit);
    return hit.value;
  }
  if (_inFlight.has(key)) return _inFlight.get(key);
  const asked = (async () => {
    try {
      const value = await fn();
      remember(key, { at: Date.now(), value });
      return value;
    } catch (error) {
      remember(key, { at: Date.now(), error });
      throw error;
    } finally {
      _inFlight.delete(key);
    }
  })();
  _inFlight.set(key, asked);
  return asked;
};

const unavailable = (message) => Object.assign(new Error(message), { status: 502, code: "PAN_UNAVAILABLE" });

// A connection the access point closed under the client ("terminated", a socket reset): a pooled keep-alive socket
// the server had already dropped, seen on the 2.5 MB dataset list of a long-running API while a fresh process gets
// it. One new attempt, never more; a timeout or an HTTP error is an answer and is not retried.
const droppedConnection = (err) => {
  const code = err?.cause?.code || err?.code || "";
  return err?.name !== "AbortError" && (err?.message === "terminated" || err?.message === "fetch failed" || ["UND_ERR_SOCKET", "ECONNRESET", "UND_ERR_CLOSED", "EPIPE"].includes(code));
};

const askOnce = async (fetchImpl, url, ms, as) => {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetchImpl(url, { signal: ctl.signal, headers: { Accept: "application/json", "User-Agent": "gtfs-express/1.0" } });
    if (!res || !res.ok) throw unavailable(`${new URL(url).host}: HTTP ${res ? res.status : "no response"}`);
    return await res[as]();
  } finally {
    clearTimeout(timer);
  }
};

const ask = async (fetchImpl, url, ms, as) => {
  try {
    return await askOnce(fetchImpl, url, ms, as);
  } catch (err) {
    if (!droppedConnection(err)) throw err;
    return askOnce(fetchImpl, url, ms, as);
  }
};
const getJson = (fetchImpl, url, ms = TIMEOUT_MS) => ask(fetchImpl, url, ms, "json");
const getText = (fetchImpl, url, ms = TIMEOUT_MS) => ask(fetchImpl, url, ms, "text");

/**
 * What `call` answers, asked a second time when it is slow to: the first answer stands. The geography's service leaves
 * about one call in ten without an answer for ten seconds, and answers the same one asked again.
 */
const askTwice = (call) =>
  new Promise((resolve, reject) => {
    let waiting = 0;
    const once = () => {
      waiting += 1;
      call()
        .then(resolve, (err) => {
          waiting -= 1;
          if (!waiting) reject(err);
        })
        .finally(() => clearTimeout(again));
    };
    const again = setTimeout(once, SECOND_ASK_MS);
    once();
  });

const fold = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const ymd = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso || "")) ? String(iso).slice(0, 10).replace(/-/g, "") : null);
// A resource title that is only a URL or a file name says nothing.
const blankTitle = (t) => !t || /^https?:\/\//i.test(t) || /\.zip$/i.test(t);
// The département of a commune's INSEE code (overseas: three digits).
const deptOfCommune = (insee) => (/^97/.test(String(insee)) ? String(insee).slice(0, 3) : String(insee).slice(0, 2));

// ── The access point ────────────────────────────────────────────────────────

/** What the access point's analysis of a GTFS resource says of its validity, size and content; null before it has one. */
const analysisOf = (r) => {
  const m = r.metadata;
  if (!m) return null;
  const s = m.stats || {};
  return {
    start: ymd(m.start_date),
    end: ymd(m.end_date),
    routes: s.routes_count ?? null,
    trips: s.trips_count ?? null,
    stops: s.stops_count ?? m.stops_count ?? null,
    modes: Array.isArray(m.modes) ? m.modes : Array.isArray(r.modes) ? r.modes : [],
    networks: Array.isArray(m.networks) ? m.networks : [],
    has_shapes: typeof m.has_shapes === "boolean" ? m.has_shapes : null,
    features: Array.isArray(r.features) ? r.features : [],
  };
};

/** Every public-transit dataset with at least one available GTFS resource. */
const datasets = keptList({
  name: "access-point",
  ttl: TTL_MS,
  download: (fetchImpl) => getText(fetchImpl, `${config.PAN_URL}/api/datasets`, LIST_TIMEOUT_MS),
  read: (text) => {
    const rows = JSON.parse(text);
    if (!Array.isArray(rows)) throw unavailable("transport.data.gouv.fr: unexpected answer");
    return rows
      .filter((d) => d && d.type === "public-transit")
      .map((d) => ({
        id: String(d.id),
        slug: d.slug || null,
        title: d.title || "",
        page_url: d.page_url || null,
        licence: d.licence || null,
        updated: d.updated || null,
        sub_types: Array.isArray(d.sub_types) ? d.sub_types : [],
        areas: (d.covered_area || []).map((c) => ({ type: c.type, name: c.nom || "", code: String(c.insee ?? "") })),
        owners: (d.legal_owners || []).map((o) => o.name).filter(Boolean),
        publisher: d.publisher?.name || null,
        offers: (d.offers || []).map((o) => o.nom_commercial).filter(Boolean),
        resources: (d.resources || [])
          .filter((r) => String(r.format || "").toUpperCase() === "GTFS" && r.is_available !== false && r.url)
          // A title that is only a URL or a file name says nothing: dropped.
          .map((r) => ({ id: String(r.id), title: blankTitle(r.title) ? "" : r.title, url: r.url, updated: r.updated || null, analysis: analysisOf(r) })),
      }))
      .filter((d) => d.resources.length);
  },
});

/**
 * The areas the access point says a published feed covers, read from the list held; null when there is none or it does
 * not hold this address. Never a call of its own: an open must not wait on it.
 */
const areasOfUrl = (url) => {
  const dataset = datasets.peek()?.find((d) => d.resources.some((r) => r.url === url));
  return dataset && dataset.areas.length ? dataset.areas : null;
};

/** France's access point publishes a neighbour's network too, under its own country (Monaco). */
const countryOfAreas = (areas) => areas.find((a) => a.type === "pays")?.code || "FR";

/** One GTFS resource of a dataset as the search lists it. */
const feedOf = ({ d, r, tier, near = null, today, named = false }) => {
  const m = r.analysis;
  const validity = m && (m.start || m.end) ? { start: m.start, end: m.end } : null;
  const coverage = d.areas.map((a) => a.name).filter(Boolean).join(", ");
  return {
    source: "pan",
    id: `pan-${r.id}`,
    dataset_id: d.id,
    resource_id: r.id,
    provider: d.owners[0] || d.publisher || d.title,
    name: d.title,
    resource_title: r.title,
    offers: d.offers.slice(0, 6),
    coverage,
    municipality: coverage,
    region: "",
    country: countryOfAreas(d.areas),
    url: r.url,
    page_url: d.page_url,
    license: d.licence,
    scope: tier,
    covers_centre: tier === "local" || tier === "departmental" || tier === "regional" || (near || 0) > 0,
    stops_near: near,
    named,
    kinds: d.sub_types,
    validity,
    status: statusOf(validity, today),
    stats: m ? { routes: m.routes, trips: m.trips, stops: m.stops } : null,
    modes: m?.modes || [],
    networks: m?.networks || [],
    has_shapes: m ? m.has_shapes : null,
    features: m?.features || [],
    updated: r.updated || d.updated,
    area_deg2: null,
  };
};
const schoolOnly = (f) => f.kinds.includes("school") && !f.kinds.some((k) => k === "urban" || k === "intercity");

/** GTFS stops the access point indexes around the centre, counted per resource. */
const stopsNear = (fetchImpl, lat, lon) =>
  cached(`stops:${lat.toFixed(3)},${lon.toFixed(3)}`, TTL_MS, async () => {
    const dLat = STOP_BOX_DEG;
    const dLon = STOP_BOX_DEG / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const q = `south=${(lat - dLat).toFixed(5)}&north=${(lat + dLat).toFixed(5)}&west=${(lon - dLon).toFixed(5)}&east=${(lon + dLon).toFixed(5)}`;
    const fc = await getJson(fetchImpl, `${config.PAN_URL}/api/gtfs-stops?${q}`, STOPS_TIMEOUT_MS);
    const byResource = new Map();
    for (const f of fc?.features || []) {
      const rid = String(f?.properties?.resource_id ?? "");
      if (rid) byResource.set(rid, (byResource.get(rid) || 0) + 1);
    }
    return byResource;
  });

// ── The official geography ──────────────────────────────────────────────────

/** A list of the geography, as a map: `entry` gives a row's key and value; `how` asks for it. */
const geographyList = (name, path, entry, how = askTwice) =>
  keptList({ name, ttl: GEO_TTL_MS, download: (fetchImpl) => how(() => getText(fetchImpl, `${config.GEO_API_URL}/${path}`)), read: (text) => new Map(JSON.parse(text).map(entry)) });

const departements = geographyList("departements", "departements?fields=code,nom,codeRegion", (d) => [String(d.code), { name: d.nom || "", region: String(d.codeRegion || "") }]);
const regions = geographyList("regions", "regions?fields=code,nom", (r) => [String(r.code), r.nom || ""]);
const epciDepartements = geographyList("epcis", "epcis?fields=code,codesDepartements", (e) => [String(e.code), (e.codesDepartements || []).map(String)]);

const COMMUNE_FIELDS = "fields=code,nom,codeEpci,codeDepartement,codeRegion";
// Asked once: it is a second of download, and nobody waits for it.
const communes = geographyList(
  "communes",
  `communes?${COMMUNE_FIELDS},population,mairie`,
  ({ mairie, ...c }) => [String(c.code), { ...c, lon: mairie?.coordinates?.[0], lat: mairie?.coordinates?.[1] }],
  (call) => call(),
);
const communeAt = (fetchImpl, lat, lon) =>
  cached(`geo:${lat.toFixed(4)},${lon.toFixed(4)}`, GEO_TTL_MS, async () => {
    const rows = await askTwice(() => getJson(fetchImpl, `${config.GEO_API_URL}/communes?lat=${lat}&lon=${lon}&${COMMUNE_FIELDS}`));
    return (Array.isArray(rows) && rows[0]) || null;
  });

/**
 * The commune of a place, with its EPCI, département and région codes: the one its geocoder names, else the one its
 * point stands in.
 */
const placeCodes = async (fetchImpl, { insee, lat, lon }) => {
  // All the communes in one list: never waited for, a new server's first searches asking for their own alone.
  track(communes.get(fetchImpl).catch(() => {}));
  const c = communes.peek()?.get(insee) || (await communeAt(fetchImpl, lat, lon));
  if (!c) return null;
  return { commune: { code: String(c.code), name: c.nom || "" }, epci: c.codeEpci ? { code: String(c.codeEpci) } : null, departement: c.codeDepartement ? String(c.codeDepartement) : null, region: c.codeRegion ? String(c.codeRegion) : null };
};

/** A place's name whichever way it is typed: « St Malo » is Saint-Malo. */
const nameOf = (s) => fold(s).replace(/\bst(e?)\b/g, "saint$1");
const sameName = (a, b) => nameOf(a) === nameOf(b);
/** The names of the régions published areas stand in: none for a whole country, several for an EPCI astride two. */
const regionsOfAreas = (areas) => {
  const ofDepartement = (code) => departements.peek()?.get(code)?.region;
  const codes = areas.flatMap(({ type, code }) => {
    if (type === "region") return code;
    if (type === "departement") return ofDepartement(code);
    if (type === "commune") return ofDepartement(deptOfCommune(code));
    return type === "epci" ? (epciDepartements.peek()?.get(code) || []).map(ofDepartement) : [];
  });
  return [...new Set(codes)].map((code) => regions.peek()?.get(code)).filter(Boolean);
};

const NAMED_BOX_DEG = 0.1; // what is read around a town hall, about 11 km each side

/**
 * The commune of this very name as the geocoder gives a place, its town hall for centre; among several, the most
 * populated. Null when none has `atLeast` inhabitants, or while the communes are not at hand.
 */
const communeNamed = (name, { atLeast = 0 } = {}) => {
  const wanted = nameOf(name);
  if (!wanted) return null;
  let best = null;
  for (const c of communes.peek()?.values() || []) {
    if (c.lat !== undefined && (c.population || 0) >= Math.max(atLeast, best?.population || 0) && nameOf(c.nom) === wanted) best = c;
  }
  if (!best) return null;
  const { lat, lon } = best;
  const within = [best.nom, departements.peek()?.get(best.codeDepartement)?.name, regions.peek()?.get(best.codeRegion), "France"];
  return {
    name: best.nom,
    display_name: [...new Set(within.filter(Boolean))].join(", "),
    country_code: "FR",
    insee: String(best.code),
    lat,
    lon,
    bbox: [lat - NAMED_BOX_DEG, lon - NAMED_BOX_DEG, lat + NAMED_BOX_DEG, lon + NAMED_BOX_DEG],
  };
};

/** "commune" by default; "departement" or "region" when the place is named after one. */
const placeLevel = (place, codes, deps, regs) => {
  const name = fold(place?.name);
  if (!name) return "commune";
  if (codes.departement && fold(deps.get(codes.departement)?.name) === name) return "departement";
  if (codes.region && fold(regs.get(codes.region)) === name) return "region";
  return "commune";
};

// ── Matching and ranking ────────────────────────────────────────────────────

/** The tier a dataset's covered areas give it for the place, or null. */
const tierByArea = (d, { codes, level, deps, epcis }) => {
  const inPlaceDept = (dept) => (level === "region" ? deps.get(dept)?.region === codes.region : dept === codes.departement);
  let best = null;
  const take = (t) => {
    if (best == null || TIERS.indexOf(t) < TIERS.indexOf(best)) best = t;
  };
  for (const a of d.areas) {
    if (a.type === "commune") {
      if (a.code === codes.commune.code) take("local");
      else if (inPlaceDept(deptOfCommune(a.code))) take(level === "commune" ? "nearby" : "local");
    } else if (a.type === "epci") {
      if (codes.epci && a.code === codes.epci.code) take("local");
      else if ((epcis.get(a.code) || []).some(inPlaceDept)) take(level === "commune" ? "nearby" : "local");
    } else if (a.type === "departement") {
      if (a.code === codes.departement || (level === "region" && inPlaceDept(a.code))) take("departmental");
    } else if (a.type === "region") {
      if (a.code === codes.region) take("regional");
    } else if (a.type === "pays") take("national");
  }
  return best;
};

const statusOf = (v, today) => {
  if (!v || (!v.start && !v.end)) return "unknown";
  if (v.end && v.end < today) return "expired";
  if (v.start && v.start > today) return "future";
  return "current";
};

const todayYmd = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");

/** The feeds of France serving a place (see the header). */
const findPanFeeds = async (place, { fetchImpl, today = todayYmd() } = {}) => {
  const lat = Number(place?.lat);
  const lon = Number(place?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw unavailable("No coordinates for the place.");
  const [published, codes, stops, ...geography] = await Promise.all([
    datasets.get(fetchImpl),
    placeCodes(fetchImpl, { insee: place.insee, lat, lon }),
    stopsNear(fetchImpl, lat, lon).catch(() => null),
    ...[departements, regions, epciDepartements].map((list) => list.get(fetchImpl).catch(() => new Map())),
  ]);
  if (!codes) return { feeds: [], codes: null, level: null };
  const [deps, regs, epcis] = geography;
  const level = placeLevel(place, codes, deps, regs);
  const ctx = { codes, level, deps, epcis };

  // Candidates: by the area they cover, or by their stops at the place.
  const candidates = [];
  const seen = new Set();
  for (const d of published) {
    const near = stops ? Math.max(0, ...d.resources.map((r) => stops.get(r.id) || 0)) : null;
    let tier = tierByArea(d, ctx);
    if (tier === "national" && stops && !near) continue; // the whole country, but no stop here
    // Kept for its stops (another area, or the whole country): only its files that have some here.
    let byStops = tier === "national";
    if (!tier && near >= NEARBY_MIN_STOPS) {
      tier = "nearby";
      byStops = true;
    }
    if (!tier) continue;
    candidates.push({ d, tier, near, byStops });
  }
  // The most relevant first: a resource shared by an aggregate is listed once, under the best of its datasets.
  const provisional = (c) => TIERS.indexOf(c.tier) * 1e6 - (c.near || 0);
  candidates.sort((a, b) => provisional(a) - provisional(b));

  const feeds = [];
  for (const { d, tier, byStops } of candidates) {
    for (const r of d.resources) {
      if (seen.has(r.id)) continue;
      if (byStops && stops && !stops.get(r.id)) continue;
      seen.add(r.id);
      feeds.push(feedOf({ d, r, tier, near: stops ? stops.get(r.id) || 0 : null, today }));
    }
  }
  feeds.sort(
    (a, b) =>
      TIERS.indexOf(a.scope) - TIERS.indexOf(b.scope) ||
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      Number(schoolOnly(a)) - Number(schoolOnly(b)) ||
      (b.stops_near || 0) - (a.stops_near || 0) ||
      (b.stats?.trips || 0) - (a.stats?.trips || 0) ||
      String(b.updated || "").localeCompare(String(a.updated || "")),
  );
  return { feeds: feeds.slice(0, MAX_FEEDS), codes, level };
};

// The tier a dataset found by name says of itself: the widest area it covers.
const ownTier = (d) => {
  const types = new Set(d.areas.map((a) => a.type));
  return types.has("pays") ? "national" : types.has("region") ? "regional" : types.has("departement") ? "departmental" : "local";
};
const MAX_BY_NAME = 12;

const findPanFeedsByName = async (query, { fetchImpl, today = todayYmd() } = {}) => {
  const wanted = fold(query);
  const words = wanted.split(" ").filter((w) => w.length >= 2);
  if (!words.length) return { feeds: [] };
  const hits = [];
  for (const d of await datasets.get(fetchImpl)) {
    const hay = ` ${fold([d.title, d.slug, ...d.offers, ...d.owners, d.publisher].filter(Boolean).join(" "))} `;
    if (!words.every((w) => hay.includes(w))) continue;
    // Named exactly (its commercial name, or a whole word of its title) before a mere mention.
    const named = (names) => names.some((n) => ` ${fold(n)} `.includes(` ${wanted} `));
    hits.push({ d, match: named([...d.offers, d.title]) ? "exact" : named(d.owners) ? "owner" : "partial" });
  }
  hits.sort((a, b) => Number(b.match === "exact") - Number(a.match === "exact") || TIERS.indexOf(ownTier(a.d)) - TIERS.indexOf(ownTier(b.d)));
  const feeds = [];
  const seen = new Set();
  for (const { d, match } of hits.slice(0, MAX_BY_NAME)) {
    for (const r of d.resources) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      feeds.push({ ...feedOf({ d, r, tier: ownTier(d), today, named: true }), name_match: match });
    }
  }
  feeds.sort(
    (a, b) =>
      Number(b.name_match === "exact") - Number(a.name_match === "exact") ||
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      Number(schoolOnly(a)) - Number(schoolOnly(b)) ||
      (b.stats?.trips || 0) - (a.stats?.trips || 0),
  );
  return { feeds: feeds.slice(0, MAX_FEEDS) };
};

const reset = () => {
  _cache.clear();
  _inFlight.clear();
  for (const list of [datasets, departements, regions, epciDepartements, communes]) list.reset();
};

module.exports = { findPanFeeds, findPanFeedsByName, areasOfUrl, countryOfAreas, regionsOfAreas, communeNamed, sameName, _internals: { reset, cacheSize: () => _cache.size, cached, MAX_ENTRIES, getJson, droppedConnection, fold, deptOfCommune, tierByArea, statusOf, placeLevel, TIERS } };
