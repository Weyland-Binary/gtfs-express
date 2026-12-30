/**
 * The dates of the period a brief's draft delivers alone, as the server reads them (API services/transform/periodView):
 * a date carried over, from the layer's first, runs what its source date ran — the one its base gives it, else the same
 * weekday 52 weeks earlier —, nothing when its base gives it none, and any other is its own source. Dates are
 * "YYYY-MM-DD" here, "YYYYMMDD" in the period.
 */

/** The source of a date that runs nothing. */
export const NONE = "none";
const YEAR_BACK_DAYS = -364;

const ymdOf = (iso) => String(iso || "").replace(/-/g, "");
const isoOf = (ymd) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
const shifted = (ymd, days) => {
  const d = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)) + days));
  return d.toISOString().slice(0, 10).replace(/-/g, "");
};
const datesOf = (period) => {
  const out = [];
  for (let d = String(period.from); d <= String(period.to); d = shifted(d, 1)) out.push(d);
  return out;
};
const sourceOf = (period, ymd) => {
  if (!period.layer || ymd < period.layer) return ymd;
  const source = (period.days_as || {})[ymd] || shifted(ymd, YEAR_BACK_DAYS);
  return source === NONE ? null : source;
};

/** The period the project's draft delivers alone ({ from, to, layer, days_as }); null for a draft of the whole network. */
export const deliveredPeriodOf = (project) => {
  const p = project?.context?.direct?.result?.facts?.period;
  return p?.delivered && p.from && p.to ? { from: String(p.from), to: String(p.to), layer: p.layer || null, days_as: p.days_as || {} } : null;
};

/** Each date of the period with the feed's own day it runs: [{ date, source }] (YYYYMMDD), the date itself where the feed already runs it, null where nothing runs. */
export const sourcesOf = (period) => datesOf(period).map((date) => ({ date, source: sourceOf(period, date) }));

const runs = (period, iso) => ymdOf(iso) >= period.from && ymdOf(iso) <= period.to;

/** The feed's own day a day of the period comes from; null for a day outside the period, or that runs nothing. */
export const sourceDayOf = (period, iso) => {
  const source = runs(period, iso) ? sourceOf(period, ymdOf(iso)) : null;
  return source ? isoOf(source) : null;
};

/** The first day of the period that runs what `iso` ran; null when none does. */
export const periodDayOf = (period, iso) => {
  const day = datesOf(period).find((d) => sourceOf(period, d) === ymdOf(iso));
  return day ? isoOf(day) : null;
};

/**
 * The day a side of the draft shows in place of `iso`: « Avant » (`before`) the feed's own day it comes from, « Après »
 * the period's day that runs it, else the period's first such weekday.
 */
export const dayOnSide = (period, side, iso) => {
  if (side !== "after") return sourceDayOf(period, iso) || iso;
  if (runs(period, iso)) return iso;
  const weekday = (ymd) => new Date(`${isoOf(ymd)}T12:00:00Z`).getUTCDay();
  const same = datesOf(period).find((d) => weekday(d) === weekday(ymdOf(iso)));
  return periodDayOf(period, iso) || (same ? isoOf(same) : isoOf(period.from));
};

/** The id the working copy gives a trip of the draft: a copy carried over bears it before its layer's. */
export const sourceIdOf = (period, id) => {
  const end = period?.layer ? `-${period.layer}` : "";
  return end && String(id).endsWith(end) ? String(id).slice(0, -end.length) : String(id);
};
