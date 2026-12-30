/**
 * What a reading panel says of a feed's row beyond its title: only the fields the file fills, in plain words, the
 * GTFS name beside each with « Expert » on. Every column of the table is either here or said elsewhere in its panel
 * (`SAID_ELSEWHERE`), which detailFacts.test.jsx holds against the API's schema.
 */

const link = "url";
const phone = "tel";
const mail = "mail";
const language = "lang";

// `codes`: the values said in words (others are shown as written); a value outside them that means « nothing
// particular » (`quiet`) is not listed at all.
export const FACTS = {
  stop: [
    { field: "location_type", codes: ["1", "2", "3", "4"], quiet: ["", "0"] },
    { field: "platform_code" },
    { field: "stop_desc" },
    { field: "zone_id" },
    { field: "level_id" },
    { field: "stop_access", codes: ["0", "1"] },
    { field: "stop_url", as: link },
    { field: "tts_stop_name" },
    { field: "stop_timezone" },
  ],
  route: [
    { field: "route_desc" },
    { field: "route_url", as: link },
    { field: "continuous_pickup", codes: ["0", "2", "3"], quiet: ["", "1"] },
    { field: "continuous_drop_off", codes: ["0", "2", "3"], quiet: ["", "1"] },
    { field: "network_id" },
    { field: "cemv_support", codes: ["1", "2"], quiet: ["", "0"] },
    { field: "route_sort_order", expert: true },
  ],
  agency: [
    { field: "agency_url", as: link },
    { field: "agency_phone", as: phone },
    { field: "agency_email", as: mail },
    { field: "agency_fare_url", as: link },
    { field: "agency_lang", as: language },
    { field: "agency_timezone" },
    { field: "cemv_support", codes: ["1", "2"], quiet: ["", "0"] },
  ],
  trip: [
    { field: "trip_short_name" },
    { field: "block_id" },
    { field: "wheelchair_accessible", codes: ["1", "2"], quiet: ["", "0"] },
    { field: "bikes_allowed", codes: ["1", "2"], quiet: ["", "0"] },
    { field: "cars_allowed", codes: ["1", "2"], quiet: ["", "0"] },
  ],
};

// Said by the panel itself: its title, its chips, its links to other panels.
export const SAID_ELSEWHERE = {
  stop: ["stop_id", "stop_name", "stop_code", "stop_lat", "stop_lon", "parent_station", "wheelchair_boarding"],
  route: ["route_id", "agency_id", "route_short_name", "route_long_name", "route_type", "route_color", "route_text_color"],
  agency: ["agency_id", "agency_name"],
  trip: ["trip_id", "route_id", "service_id", "trip_headsign", "direction_id", "shape_id"],
};

const filled = (v) => v != null && String(v).trim() !== "";

const languageName = (code, uiLanguage) => {
  try {
    const name = new Intl.DisplayNames([uiLanguage || "fr"], { type: "language" }).of(String(code));
    return name && name !== code ? name.charAt(0).toUpperCase() + name.slice(1) : String(code);
  } catch {
    return String(code);
  }
};

const hrefOf = (as, value) => {
  const v = String(value).trim();
  if (as === link) return /^https?:\/\//i.test(v) ? v : `https://${v}`;
  if (as === phone) return `tel:${v.replace(/[^\d+]/g, "")}`;
  if (as === mail) return `mailto:${v}`;
  return null;
};

// A web address shown without its scheme nor a trailing slash: the link says where it goes.
const shownLink = (value) => String(value).trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** The facts of one row: `{ field, label, value, raw, href }`, only the filled ones, in the panel's order. */
export function factsOf(kind, row, { t, expert = false, language: uiLanguage = "fr" } = {}) {
  if (!row || !FACTS[kind]) return [];
  const out = [];
  for (const spec of FACTS[kind]) {
    if (spec.expert && !expert) continue;
    const raw = row[spec.field];
    if (!filled(raw)) continue;
    const text = String(raw).trim();
    if (spec.quiet && spec.quiet.includes(text)) continue;
    let value = text;
    if (spec.codes && spec.codes.includes(text)) value = t(`detail.facts.${kind}.${spec.field}.${text}`);
    else if (spec.as === link) value = shownLink(text);
    else if (spec.as === language) value = languageName(text, uiLanguage);
    out.push({ field: spec.field, label: t(`detail.facts.${kind}.${spec.field}`), value, raw: text, href: spec.as ? hrefOf(spec.as, text) : null });
  }
  return out;
}

/** What a stop of a trip has of its own: no boarding, on request, its own headsign, an estimated time. */
export function stopTimeNotesOf(st, { t, tripHeadsign = "" } = {}) {
  if (!st) return [];
  const notes = [];
  const code = (v) => (filled(v) ? String(v).trim() : "");
  const pickup = code(st.pickup_type);
  const drop = code(st.drop_off_type);
  if (["1", "2", "3"].includes(pickup)) notes.push({ key: "pickup", text: t(`detail.facts.stopTime.pickup_type.${pickup}`) });
  if (["1", "2", "3"].includes(drop)) notes.push({ key: "drop", text: t(`detail.facts.stopTime.drop_off_type.${drop}`) });
  if (code(st.timepoint) === "0") notes.push({ key: "timepoint", text: t("detail.facts.stopTime.timepoint.0") });
  const headsign = code(st.stop_headsign);
  if (headsign && headsign !== String(tripHeadsign || "").trim()) notes.push({ key: "headsign", text: t("detail.facts.stopTime.stop_headsign", { headsign }) });
  return notes;
}
