/**
 * The sheets' settings a person keeps from one visit to the next on this browser (the format, the content, the
 * network's look). A convenience: storage may be refused or empty, and the defaults then apply.
 */

const KEY = "gtfs:sheets:prefs:v2";
export const LOGO_MAX_BYTES = 500 * 1024;

export const DEFAULT_PREFS = Object.freeze({
  format: "a4p",
  freq: true,
  // The reference stops in bold (the network's timepoints, else its ends and hubs, or the person's choice).
  refs: true,
  school: true,
  // The lines met at each stop, as every printed timetable of reference shows them.
  links: true,
  // A line's leaflet: an A4 folded in three, or an A5 booklet that gives every time of the line.
  leafletFormat: "fold",
  large: false,
  qr: false,
  // A stop's poster: the area around it, its lines and stops within a walk of a few minutes.
  area: true,
  qrUrl: "",
  qrCaption: "",
  network: "",
  logo: "",
  accent: "",
  footer: "",
  lang: "",
  // A second language for the names (stops, directions, lines) from the feed's translations.txt: "" for none.
  names: "",
  // A line's plan: its layout ("" lets the line choose: the strip while it reads, the column beyond) and its paper.
  planLayout: "",
  planSize: "a3",
  // For a print shop: each page with its 3 mm bleed and its crop marks, the PDF's trim and bleed boxes said.
  press: false,
  // The network's map: its paper, A3 to A0, and whether the reader's basemap lies under it.
  networkSize: "a3",
  networkBasemap: true,
  networkPois: true,
});

export const readPrefs = () => {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "{}");
    const out = { ...DEFAULT_PREFS };
    for (const k of Object.keys(DEFAULT_PREFS)) if (raw && typeof raw[k] === typeof DEFAULT_PREFS[k]) out[k] = raw[k];
    return out;
  } catch {
    return { ...DEFAULT_PREFS };
  }
};

export const writePrefs = (prefs) => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* storage refused or full (a large logo): the settings hold for this visit */
  }
};

// Whether « Personnaliser » stands open: the person's last choice, null while nobody chose on this browser.
const CUSTOMIZE_KEY = "gtfs:sheets:customize";
export const customizeChoice = () => {
  try {
    const kept = window.localStorage.getItem(CUSTOMIZE_KEY);
    return kept === "open" || kept === "closed" ? kept : null;
  } catch {
    return null;
  }
};
export const keepCustomizeChoice = (open) => {
  try {
    window.localStorage.setItem(CUSTOMIZE_KEY, open ? "open" : "closed");
  } catch {
    /* storage refused: the choice lasts the visit */
  }
};

// The stop a « print » button elsewhere in the reader asks the sheets to open on.
let pendingStop = null;
const listeners = new Set();
export const askSheetFor = (stopId) => {
  pendingStop = stopId;
  listeners.forEach((fn) => fn(stopId));
};
export const takeAskedStop = () => {
  const id = pendingStop;
  pendingStop = null;
  return id;
};
export const onSheetAsked = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
