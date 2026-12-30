/**
 * Dates, times and numbers in the interface's chosen language (not the browser's), through Intl.
 * A value that is not a date gives "", never "Invalid Date" nor the epoch of `new Date(null)`.
 * Latin digits everywhere (Hindi included): timetables and GTFS identifiers beside them use them.
 */

const DATE_STYLES = Object.freeze({
  short: { day: "numeric", month: "numeric", year: "numeric" },
  medium: { day: "numeric", month: "short", year: "numeric" },
  long: { day: "numeric", month: "long", year: "numeric" },
  weekday: { weekday: "short", day: "numeric", month: "short", year: "numeric" },
  day: { weekday: "long", day: "numeric", month: "long", year: "numeric" },
  dayMonth: { day: "numeric", month: "long" },
  dayMonthShort: { day: "numeric", month: "short" },
  month: { month: "long" },
  monthYear: { month: "short", year: "numeric" },
  dow: { weekday: "short" },
  weekdayName: { weekday: "long" },
});

export const localeOf = (language) => `${String(language || "en").slice(0, 2)}-u-nu-latn`;

/** A Date, or null when `value` does not name a moment. */
export const toDate = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const IN_LETTERS = ["long", "short"];
const DAY_AND_MONTH = ["day", "month"];
/** Intl's parts as one text: a day never parted from its month at the end of a line, the first of a month « 1er » in French. */
const joined = (parts, french) =>
  parts
    .map(({ type, value }, i) => {
      if (type === "day") return french && value === "1" ? "1er" : value;
      // The dash of a span may end a line.
      const between = type === "literal" && !value.includes("–") && DAY_AND_MONTH.includes(parts[i - 1]?.type) && DAY_AND_MONTH.includes(parts[i + 1]?.type);
      return between ? value.replaceAll(" ", "\u00a0") : value;
    })
    .join("");

/** Intl's writer of a date in the interface's language: every date with its month in letters goes through here, Intl writing neither « 1er » nor what holds a day to its month. */
export const dateWriter = (language, options) => {
  const writer = new Intl.DateTimeFormat(localeOf(language), options);
  if (options.day !== "numeric" || !IN_LETTERS.includes(options.month)) return writer;
  const french = localeOf(language).startsWith("fr");
  return { format: (date) => joined(writer.formatToParts(date), french), ...(writer.formatRangeToParts ? { formatRange: (from, to) => joined(writer.formatRangeToParts(from, to), french) } : {}) };
};

const format = (value, language, options) => {
  const date = toDate(value);
  if (!date) return "";
  try {
    return dateWriter(language, options).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ");
  }
};

export const formatDate = (value, language, style = "medium") => format(value, language, DATE_STYLES[style] || DATE_STYLES.medium);

export const formatDateTime = (value, language, style = "medium") => format(value, language, { ...(DATE_STYLES[style] || DATE_STYLES.medium), hour: "numeric", minute: "2-digit" });

/** The clock time of a moment ("14:32", "2:32 PM"); a GTFS time of day is gtfsTime.formatGtfsTime. */
export const formatClockTime = (value, language) => format(value, language, { hour: "numeric", minute: "2-digit" });

let appLanguage = "en";
/** The app's one language, for a number written by `toLocaleString`: set by LanguageProvider, never the browser's. */
export const setAppLanguage = (language) => {
  if (language) appLanguage = language;
};
export const numberLocale = () => localeOf(appLanguage);

export const formatNumber = (n, language, options = {}) => {
  const value = Number(n);
  if (!Number.isFinite(value)) return "";
  try {
    const writer = new Intl.NumberFormat(localeOf(language), options);
    const text = writer.format(value);
    // What rounds to nothing has no sign.
    return value <= 0 && !/[1-9]/.test(text) ? writer.format(0) : text;
  } catch {
    return String(value);
  }
};

// Noon UTC: the day is the same in every time zone the browser may be in.
const dayOfYmd = (ymd) => {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(ymd ?? ""));
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)) : null;
};
const ymdOptions = (style) => ({ ...(DATE_STYLES[style] || DATE_STYLES.medium), timeZone: "UTC" });

/** A GTFS date (YYYYMMDD, string or number); "" when it is not one. */
export const formatYmd = (ymd, language, style = "medium") => format(dayOfYmd(ymd), language, ymdOptions(style));

// 1 January 2024 is a Monday.
const WEEK = Object.freeze({ mon: 20240101, tue: 20240102, wed: 20240103, thu: 20240104, fri: 20240105, sat: 20240106, sun: 20240107 });

/** Days of the week by their codes, in a sentence (« lundi, mardi et mercredi »); "" when one is no code. */
export const formatWeekdays = (codes, language) =>
  codes.every((code) => WEEK[code]) ? new Intl.ListFormat(localeOf(language), { type: "conjunction" }).format(codes.map((code) => formatYmd(WEEK[code], language, "weekdayName"))) : "";

/** Two GTFS dates as one span (« 2 sept. – 19 oct. 2025 »), what they share said once; a date alone when they are one. */
export const formatYmdRange = (from, to, language, style = "medium") => {
  const [a, b] = [dayOfYmd(from), dayOfYmd(to)];
  if (!a || !b || from === to) return formatYmd(from || to, language, style);
  const fmt = dateWriter(language, ymdOptions(style));
  return typeof fmt.formatRange === "function" ? fmt.formatRange(a, b) : `${fmt.format(a)} – ${fmt.format(b)}`;
};
