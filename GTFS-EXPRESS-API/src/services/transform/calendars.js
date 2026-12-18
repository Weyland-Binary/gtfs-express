/**
 * Named periods a brief talks about, as sets of service dates: the plan's own `calendars` first (what the person
 * states always wins), then the country's public holidays (Nager.Date) and school holidays by zone (OpenHolidays).
 * A period that cannot be established is an ambiguity: the person gives the dates, nothing is guessed.
 */

"use strict";

const { _internals: fm } = require("./feedModel");
const { tr } = require("./i18n");

const TTL_MS = 24 * 3600 * 1000;
// What a caller's own service answered (an evaluation's frozen calendar, a test's) is never said to another: only the
// public services share what they answered. Emptied together.
let _own = new WeakMap();
const _cache = new (class extends Map {
  clear() {
    super.clear();
    _own = new WeakMap();
  }
})();
const cacheOf = (doFetch) => {
  if (!doFetch || doFetch === globalThis.fetch) return _cache;
  if (!_own.has(doFetch)) _own.set(doFetch, new Map());
  return _own.get(doFetch);
};

/** → YYYYMMDD; null for a day that does not exist. */
const parseDate = (v) => {
  const s = String(v ?? "").trim();
  let y;
  let mo;
  let d;
  let m = /^(\d{4})-?(\d{2})-?(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (m) [y, mo, d] = [m[1], m[2], m[3]];
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) [y, mo, d] = [m[3], m[2].padStart(2, "0"), m[1].padStart(2, "0")];
  else return null;
  const t = new Date(Date.UTC(+y, +mo - 1, +d));
  if (t.getUTCFullYear() !== +y || t.getUTCMonth() !== +mo - 1 || t.getUTCDate() !== +d) return null;
  return `${y}${mo}${d}`;
};

// A runaway guard (a malformed 99991231), never a horizon: a shorter cap would end at the cap the services of a feed
// valid until 2099.
const MAX_RANGE_DAYS = 36600;

const rangeDates = (from, to, max = MAX_RANGE_DAYS) => {
  const out = [];
  if (!from || !to || to < from) return out;
  for (let d = from, i = 0; d <= to && i < max; d = fm.addDays(d, 1), i++) out.push(d);
  return out;
};
// Clipped to the feed's validity [lo, hi] when it overlaps it; as written otherwise (the scope then says its dates
// fall outside the feed).
const withinFeed = (a, b, lo, hi) => (lo && hi && a <= hi && b >= lo ? rangeDates(a < lo ? lo : a, b > hi ? hi : b, MAX_RANGE_DAYS) : rangeDates(a, b, MAX_RANGE_DAYS));

const ALIASES = {
  public_holidays: ["public_holidays", "holidays", "jours_feries", "feries", "bank_holidays", "dimanches_et_feries_only"],
  school_holidays: ["school_holidays", "vacances", "vacances_scolaires", "petites_vacances", "holidays_school"],
  school_days: ["school_days", "school_term", "periode_scolaire", "jours_scolaires", "school_period", "school"],
};
// A period written as its dates (« du 1er septembre au 16 octobre 2026 »). A first date without its year takes the
// second's (the year before when its month comes later). A bound that is no day (« 31/02 ») makes no period: it is
// asked, never shifted.
const MONTHS = { janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const dayOfText = (txt) => {
  const s = String(txt || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return { y: +m[1], mo: +m[2], d: +m[3] };
  m = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?$/.exec(s);
  if (m) return { y: m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null, mo: +m[2], d: +m[1] };
  m = /^(\d{1,2})(?:er|st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?$/.exec(s);
  if (m && MONTHS[m[2]]) return { y: m[3] ? +m[3] : null, mo: MONTHS[m[2]], d: +m[1] };
  return null;
};
const rangeOfText = (raw) => {
  const s = String(raw || "").trim();
  const m = /^(?:du\s+|from\s+)?(.+?)\s*(?:\bau\b|\bto\b|–|—|->|→|\s-\s)\s*(.+)$/i.exec(s);
  if (!m) return null;
  const a = dayOfText(m[1]);
  const b = dayOfText(m[2]);
  if (!a || !b || !b.y) return null;
  if (!a.y) a.y = a.mo > b.mo ? b.y - 1 : b.y;
  const ymd = (x) => parseDate(`${x.y}-${String(x.mo).padStart(2, "0")}-${String(x.d).padStart(2, "0")}`);
  const from = ymd(a);
  const to = ymd(b);
  return from && to && to >= from ? { from, to } : null;
};

const canonical = (name) => {
  const k = String(name || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  for (const [c, list] of Object.entries(ALIASES)) if (list.includes(k)) return c;
  return k;
};

// What is being asked of a service, for whoever asks the same meanwhile.
const _asked = new WeakMap();
const cached = (key, fn, doFetch = null) => {
  const cache = cacheOf(doFetch);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.value);
  if (!_asked.has(cache)) _asked.set(cache, new Map());
  const asking = _asked.get(cache);
  if (!asking.has(key)) {
    const asked = (async () => {
      const value = await fn();
      cache.set(key, { at: Date.now(), value });
      return value;
    })().finally(() => asking.delete(key));
    asking.set(key, asked);
  }
  return asking.get(key);
};

const yearsOf = (from, to) => Array.from({ length: Math.max(0, +String(to).slice(0, 4) - +String(from).slice(0, 4) + 1) }, (_, i) => +String(from).slice(0, 4) + i);

// Unit tests never reach the holiday services unscripted: they pass their fetch.
const fetcherOf = (fetchImpl) => fetchImpl || (process.env.NODE_ENV !== "test" && typeof fetch === "function" ? fetch : null);

// The years of holidays read for a period and the feed it comes from: a feed much older is read in its last years.
const MAX_HOLIDAY_YEARS = 20;
/**
 * The public holidays of a country over the years of [from, to]: { list: [{ date, name, en, regions? }], missing: [year],
 * error? }, `regions` on those of some regions only, `missing` the years that could not be read (no country goes
 * without any), `error` why the service did not answer for one.
 */
const holidaysNamed = async ({ country, from, to, fetchImpl = null }) => {
  const span = yearsOf(from, to);
  const asked = span.slice(-MAX_HOLIDAY_YEARS);
  const doFetch = fetcherOf(fetchImpl);
  if (!country || !doFetch) return { list: [], missing: span };
  const { _internals: T } = require("../network/territoryService");
  let error = null;
  const failed = (err) => {
    error = error || String(err.message);
    return [];
  };
  const lists = await Promise.all(asked.map((y) => cached(`pn:${country}:${y}`, () => T.fetchHolidays(country, [y], doFetch, { local: true }), doFetch).catch(failed)));
  return { list: lists.flat(), missing: [...span.slice(0, -MAX_HOLIDAY_YEARS), ...asked.filter((_, i) => !lists[i].length)], ...(error ? { error } : {}) };
};

/**
 * The holidays a network of these zones has: one of some regions only is a public holiday like another where every zone
 * is one of them, none where no zone is, and stays regional while that is not known (no zone, zones that are not the
 * regions the holidays are given by, zones that differ).
 */
const observedIn = (list, country, zones) => {
  const cc = String(country || "").toUpperCase();
  const codes = zones.map((z) => `${cc}-${String(z).toUpperCase().replace(new RegExp(`^${cc}-`), "")}`);
  const given = new Set(list.flatMap((h) => h.regions || []));
  if (!codes.length || !codes.every((c) => given.has(c))) return list;
  return list.flatMap(({ regions, ...h }) => {
    if (!regions) return [h];
    const n = codes.filter((c) => regions.includes(c)).length;
    return n === codes.length ? [h] : n ? [{ ...h, regions }] : [];
  });
};

/** The public holidays' dates within [from, to], a region's own where it is known; throws when they cannot be read. */
const publicHolidays = async (country, from, to, fetchImpl, region = null) => {
  const { list, error } = await holidaysNamed({ country, from, to, fetchImpl });
  if (error) throw new Error(error);
  return observedIn(list, country, region ? [region] : []).filter((h) => !h.regions && h.date >= from && h.date <= to).map((h) => h.date);
};

// The service refuses a window longer than three years: a longer one is read in parts, a period two parts hold once.
const SCHOOL_WINDOW_DAYS = 1095;
const schoolHolidays = async (country, from, to, fetchImpl) => {
  const { _internals: T } = require("../network/territoryService");
  const iso = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
  return cached(`sh:${country}:${from}:${to}`, async () => {
    const found = new Map();
    for (let a = from, n = 0; a <= to && n < 5; a = fm.addDays(a, SCHOOL_WINDOW_DAYS), n++) {
      const part = await T.fetchSchoolHolidays(country, iso(a), iso([fm.addDays(a, SCHOOL_WINDOW_DAYS - 1), to].sort()[0]), fetchImpl);
      for (const p of part) found.set(`${p.start}|${p.end}|${p.name}|${p.regions.join(",")}`, p);
    }
    return [...found.values()];
  }, fetchImpl);
};

// A region as people write it ("zone C", "Académie de Toulouse", "FR-ZC") against OpenHolidays' subdivision codes.
const regionMatches = (regions, region, country = null) => {
  const { regionCandidates, codeOf } = require("../network/schoolCalendar")._internals;
  const cc = country ? String(country).toUpperCase() : null;
  const cands = regionCandidates(region, cc);
  if (regions.some((x) => cands.has(codeOf(x, cc)))) return true;
  const r = String(region || "").toLowerCase().replace(/^zone\s*/, "").trim();
  return regions.some((x) => {
    const v = String(x).toLowerCase();
    return v === r || v.endsWith(`-${r}`) || v.endsWith(` ${r}`) || v.replace(/^.*[-_ ]/, "") === r;
  });
};
// The regions to offer in a question, as people name them (France: A, B, C).
const regionOptions = (periods, country) => {
  const { schoolRegions } = require("../network/schoolCalendar")._internals;
  const named = schoolRegions({ place: { country_code: country }, school_holidays: periods });
  return named.length ? named : [...new Set(periods.filter((p) => !p.nationwide).flatMap((p) => p.regions))].sort();
};

const dmy = (d) => `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}`;
// Every zone of a country is offered (Germany has sixteen, Switzerland twenty-six cantons): cut short, a list lacks the person's own.
const amb = (code, message, options = null) => ({ ambiguity: { code, message, ...(options && options.length ? { options: options.slice(0, 60) } : {}) } });
// The countries a question offers; plan.country takes any ISO code.
const COUNTRY_CHOICES = ["fr", "be", "ch", "lu", "de", "es", "it", "gb", "nl", "pt", "ca", "us"];
const countryName = (code, lang) => {
  try {
    return new Intl.DisplayNames([String(lang || "en").slice(0, 2)], { type: "region" }).of(String(code).toUpperCase()) || String(code).toUpperCase();
  } catch {
    return String(code).toUpperCase();
  }
};

// School holidays this long are the summer's.
const SUMMER_DAYS = 35;

/**
 * The school holidays of a region over [from, to]: { periods: [{ start, end, name, assumed? }], until, zones? }, `assumed`
 * on a summer whose end is not published, `until` the last date known and `zones` those of a country that has several; or
 * { ambiguity } when the zone is not told or no calendar is published. An « end of classes » marker (one day, nothing published after it) opens summer holidays up to
 * the next known period or SUMMER_ASSUMED_MAX_DAYS: read as one day, « pas pendant les vacances scolaires » would leave
 * the whole summer running. The marker's own day is the last day of classes, a school day.
 */
const schoolPeriodsOf = async ({ country, region = null, from, to, doFetch, lang }) => {
  const list = await schoolHolidays(country, from, to, doFetch);
  if (!list.length) return amb("calendar_unavailable", tr(lang, "calendars.no_school_holidays", { country: String(country) }));
  let use = list;
  let all = [];
  if (list.some((p) => !p.nationwide)) {
    all = regionOptions(list, country);
    if (!region) return amb("calendar_region_missing", tr(lang, "calendars.region_missing", { country: String(country) }), all);
    use = list.filter((p) => p.nationwide || regionMatches(p.regions, region, country));
    if (use.every((p) => p.nationwide)) return amb("calendar_region_unknown", tr(lang, "calendars.region_unknown", { region: String(region), country: String(country) }), all);
  }
  const SC = require("../network/schoolCalendar")._internals;
  const assumed = [];
  const markers = use.filter((p) => p.start === p.end && SC.END_OF_CLASSES_RE.test(String(p.name || "")));
  for (const m of markers) {
    const later = use.filter((p) => p.start > m.end).map((p) => p.start).sort();
    if (later.length && later[0] <= SC.addDays(m.end, 7)) continue; // the summer holidays are listed
    const cap = SC.addDays(m.end, SC.SUMMER_ASSUMED_MAX_DAYS);
    // Named as the country names its long holidays, when a year of the window holds them.
    const summer = use.find((p) => p.end >= SC.addDays(p.start, SUMMER_DAYS));
    assumed.push({ start: SC.addDays(m.end, 1), end: later.length ? [SC.addDays(later[0], -1), cap].sort()[0] : cap, name: summer?.name || m.name, assumed: true });
  }
  const periods = [...use.filter((x) => !markers.includes(x)), ...assumed].map(({ start, end, name, assumed: guessed }) => ({ start, end, name, ...(guessed ? { assumed: true } : {}) }));
  return { periods, until: periods.map((p) => p.end).sort().pop() || null, ...(all.length > 1 ? { zones: all } : {}) };
};

/** schoolPeriodsOf for a reader that takes what is known: null without a fetch, the services' failures an ambiguity. */
const schoolBreaksOf = async ({ country, region = null, from, to, fetchImpl = null, lang }) => {
  const doFetch = fetcherOf(fetchImpl);
  if (!country || !doFetch) return amb("calendar_unavailable", "");
  try {
    return await schoolPeriodsOf({ country, region, from, to, doFetch, lang });
  } catch (err) {
    return amb("calendar_unavailable", String(err.message));
  }
};

/** The names of a country's school zones in `language`: { code: name }, empty when they cannot be read. */
const zoneNamesOf = async ({ country, language = "en", fetchImpl = null }) => {
  const doFetch = fetcherOf(fetchImpl);
  if (!country || !doFetch) return {};
  const { _internals: T } = require("../network/territoryService");
  const lang = String(language).slice(0, 2).toUpperCase();
  return cached(`zn:${country}:${lang}`, async () => Object.fromEntries(await T.fetchZoneNames(country, lang, doFetch)), doFetch).catch(() => ({}));
};

const KIND_WORDS = { public_holidays: "calendars.kind_public_holidays", school_holidays: "calendars.kind_school_holidays", school_days: "calendars.kind_school_days" };

/** The dates of a named period within [from, to], the feed's validity. */
const named = async (name, { calendars = null, country = null, region = null, from, to, fetchImpl = null, lang } = {}) => {
  const raw = String(name || "").trim();
  if (calendars && typeof calendars === "object") {
    const def = calendars[raw] || calendars[canonical(raw)];
    if (def) {
      const dates = new Set();
      for (const d of Array.isArray(def.dates) ? def.dates : []) {
        const y = parseDate(d);
        if (!y) return amb("date_invalid", tr(lang, "calendars.period_date_invalid", { name: raw, value: String(d) }));
        dates.add(y);
      }
      const ranges = Array.isArray(def.ranges) ? def.ranges : def.from || def.to ? [def] : [];
      for (const r of ranges) {
        const a = parseDate(r.from);
        const b = parseDate(r.to);
        if (!a || !b) return amb("date_invalid", !a ? tr(lang, "calendars.range_start_invalid", { name: raw, value: String(r.from) }) : tr(lang, "calendars.range_end_invalid", { name: raw, value: String(r.to) }));
        if (b < a) return amb("dates_inverted", tr(lang, "calendars.range_inverted", { name: raw, end: b, start: a }));
        withinFeed(a, b, from, to).forEach((d) => dates.add(d));
      }
      if (!dates.size) return amb("calendar_empty", tr(lang, "calendars.period_empty", { name: raw }));
      return { dates, label: raw, source: "plan" };
    }
  }
  const written = rangeOfText(raw);
  if (written) return { dates: new Set(withinFeed(written.from, written.to, from, to)), label: raw, source: "text" };
  const kind = canonical(raw);
  if (!["public_holidays", "school_holidays", "school_days"].includes(kind)) {
    return amb("calendar_unknown", tr(lang, "calendars.period_unknown", { name: raw }), ["public_holidays", "school_holidays", "school_days"]);
  }
  const what = tr(lang, KIND_WORDS[kind]);
  // Countries to choose from, never a free field whose words would be cut into a code.
  if (!country) {
    const asked = amb("calendar_country_missing", tr(lang, "calendars.country_missing", { kind: what }), COUNTRY_CHOICES);
    return { ambiguity: { ...asked.ambiguity, labels: Object.fromEntries(COUNTRY_CHOICES.map((c) => [c, countryName(c, lang)])) } };
  }
  const doFetch = fetcherOf(fetchImpl);
  if (!doFetch) return amb("calendar_unavailable", tr(lang, "calendars.cannot_fetch", { kind: what }));
  try {
    if (kind === "public_holidays") {
      const dates = new Set(await publicHolidays(country, from, to, doFetch, region));
      if (!dates.size) return amb("calendar_unavailable", tr(lang, "calendars.no_public_holidays", { country: String(country) }));
      return { dates, label: tr(lang, "calendars.label_public_holidays", { country: String(country) }), source: "nager" };
    }
    const known = await schoolPeriodsOf({ country, region, from, to, doFetch, lang });
    if (known.ambiguity) return known;
    const SC = require("../network/schoolCalendar")._internals;
    const holidays = new Set();
    for (const p of known.periods) rangeDates(p.start > from ? p.start : from, p.end < to ? p.end : to).forEach((d) => holidays.add(d));
    // A summer assumed is said wherever its dates decide something.
    const warnings = [];
    for (const a of known.periods.filter((x) => x.assumed && x.start <= to && x.end >= from)) warnings.push(tr(lang, "calendars.summer_assumed", { start: dmy(a.start > from ? a.start : from), end: dmy(a.end < to ? a.end : to) }));
    const knownUntil = known.until;
    // School holidays come at least every ten weeks: past that gap after the last known period, nothing is published.
    if (knownUntil && knownUntil < to && SC.addDays(knownUntil, 70) < to) warnings.push(tr(lang, "calendars.not_published", { until: dmy(knownUntil) }));
    const warning = warnings.length ? warnings.join(" ") : null;
    if (kind === "school_holidays") return { dates: holidays, label: region ? tr(lang, "calendars.label_school_holidays_region", { region: String(region) }) : tr(lang, "calendars.label_school_holidays"), source: "openholidays", ...(warning ? { warning } : {}) };
    let ph = new Set();
    try {
      ph = new Set(await publicHolidays(country, from, to, doFetch, region));
    } catch {
      /* school days without holidays removed: flagged by the caller's warning */
    }
    const dates = new Set(rangeDates(from, to).filter((d) => !holidays.has(d) && !ph.has(d)));
    return { dates, label: region ? tr(lang, "calendars.label_school_days_region", { region: String(region) }) : tr(lang, "calendars.label_school_days"), source: "openholidays", ...(warning ? { warning } : {}) };
  } catch (err) {
    return amb("calendar_unavailable", tr(lang, "calendars.fetch_failed", { kind: what, error: String(err.message) }));
  }
};

module.exports = { named, holidaysNamed, observedIn, schoolBreaksOf, zoneNamesOf, parseDate, rangeDates, MAX_RANGE_DAYS, canonical, _internals: { _cache, regionMatches } };
