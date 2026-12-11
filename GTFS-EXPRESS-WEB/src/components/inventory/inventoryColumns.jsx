/**
 * The inventory's columns, per kind: what each shows, the server's sort it asks, its width, and the text it writes to
 * the exported file. A column marked `expert` is shown with « Expert » on only; the file always holds every column.
 * Every figure is the network's over its whole period, as the overview's own: no day is chosen here. A column marked
 * `report` reads the validator's last report and is shown only when there is one.
 */
import React from "react";
import { Box, ButtonBase, Tooltip, Typography, alpha, useTheme } from "@mui/material";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import CancelRoundedIcon from "@mui/icons-material/CancelRounded";
import RemoveRoundedIcon from "@mui/icons-material/RemoveRounded";
import LineBadge from "../common/LineBadge";
import { secondsToGtfsTime, formatDuration } from "../../utils/gtfsTime";
import { formatYmd, numberLocale } from "../../utils/formatDate";
import { routeTypeName } from "../../utils/routeType";

const n = (v) => (v == null ? "" : Number(v).toLocaleString(numberLocale()));
// "25:10:00" stays past midnight as GTFS writes it: the table says the time the file holds.
export const clock = (s) => (s == null ? "" : secondsToGtfsTime(s).slice(0, 5));
const badgeOf = (r) => ({ route_short_name: r.short_name || r.long_name || r.id, route_color: r.color, route_text_color: r.text_color });

const Muted = ({ children, mono = false }) => (
  <Typography component="span" noWrap sx={{ fontSize: 12.5, color: "text.secondary", ...(mono ? { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 } : {}) }}>
    {children}
  </Typography>
);
const Mono = ({ children }) => <Muted mono>{children}</Muted>;

/** A stop's or a shape's lines as their badges, the ones that do not fit counted. */
function Badges({ ids, routesById, max = 6 }) {
  if (!ids || !ids.length) return <Muted>—</Muted>;
  const shown = ids.slice(0, max);
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0, overflow: "hidden" }}>
      {shown.map((id) => {
        const r = routesById.get(id);
        return <LineBadge key={id} size="xs" route={r ? badgeOf(r) : { route_short_name: id }} />;
      })}
      {ids.length > max && <Muted>+{ids.length - max}</Muted>}
    </Box>
  );
}

function Access({ code, t }) {
  const c = String(code ?? "");
  if (c === "1") return <CheckCircleRoundedIcon titleAccess={t("detail.stop.accessible")} sx={{ fontSize: 16, color: "success.main" }} />;
  if (c === "2") return <CancelRoundedIcon titleAccess={t("detail.stop.notAccessible")} sx={{ fontSize: 16, color: "error.main" }} />;
  return <RemoveRoundedIcon titleAccess={t("inventory.access.unknown")} sx={{ fontSize: 16, color: "text.disabled" }} />;
}
const accessText = (code, t) => (String(code ?? "") === "1" ? t("detail.stop.accessible") : String(code ?? "") === "2" ? t("detail.stop.notAccessible") : "");

const placeKind = (code, t) => (["1", "2", "3", "4"].includes(String(code)) ? t(`detail.facts.stop.location_type.${code}`) : "");
// A figure that should not be naught, drawn in the warning colour when it is.
const warnZero = (v) => (v ? n(v) : <Box component="span" sx={{ color: "warning.main", fontWeight: 600 }}>0</Box>);

const WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const weekText = (mask, t) => (mask == null ? t("inventory.services.datesOnly") : WEEK.filter((_, i) => mask[i] === "1").map((d) => t(`edit.calendar.${d}Short`)).join(" ") || t("inventory.services.noWeekday"));

/** A service's week from calendar.txt, one mark a day, the weekend in its own colour as the calendar's panel draws it. */
function Week({ mask, t }) {
  const theme = useTheme();
  if (mask == null) return <Muted>{t("inventory.services.datesOnly")}</Muted>;
  const label = weekText(mask, t);
  return (
    <Tooltip title={label} disableInteractive>
      <Box role="img" aria-label={label} sx={{ display: "flex", gap: "3px" }}>
        {WEEK.map((d, i) => {
          const on = mask[i] === "1";
          const hue = i >= 5 ? theme.palette.warning.main : theme.palette.primary.main;
          return <Box key={d} sx={{ width: 9, height: 16, borderRadius: "3px", bgcolor: on ? hue : "transparent", border: `1px solid ${on ? hue : alpha(hue, 0.35)}` }} />;
        })}
      </Box>
    </Tooltip>
  );
}

const day = (ymd, language) => (ymd ? formatYmd(ymd, language, "short") : "");

/** What the validator's report cites of a row, by severity; a click opens the report on its gravest rule. */
function Findings({ f, ctx }) {
  const theme = useTheme();
  if (!f) return null;
  const { t } = ctx;
  const sev = theme.palette.severities;
  const pill = (count, color, testid) =>
    count ? (
      <Box component="span" data-testid={testid} sx={{ minWidth: 22, height: 20, px: 0.75, borderRadius: "10px", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, fontWeight: 700, color, bgcolor: alpha(color, theme.palette.mode === "dark" ? 0.2 : 0.1), fontVariantNumeric: "tabular-nums" }}>
        {n(count)}
      </Box>
    ) : null;
  const label = t("inventory.findings.label", { errors: n(f.errors), warnings: n(f.warnings) });
  return (
    <Tooltip
      disableInteractive
      title={
        <Box sx={{ py: 0.25 }}>
          {f.rules.map((r) => (
            <Box key={r.code} sx={{ display: "flex", gap: 0.75, alignItems: "baseline" }}>
              <Box component="span" sx={{ width: 6, height: 6, borderRadius: "50%", flexShrink: 0, bgcolor: sev[r.severity]?.main, transform: "translateY(-1px)" }} />
              <span>
                {ctx.ruleTitle(r.code)}
                {r.n > 1 ? ` (${n(r.n)})` : ""}
              </span>
            </Box>
          ))}
          <Box sx={{ mt: 0.75, opacity: 0.75 }}>{t("inventory.findings.open")}</Box>
        </Box>
      }
    >
      <ButtonBase
        aria-label={label}
        data-testid="inventory-findings"
        onClick={(e) => {
          e.stopPropagation();
          ctx.onReport?.(f.rules[0]?.code || null);
        }}
        sx={{ display: "inline-flex", gap: 0.5, borderRadius: "10px", "&.Mui-focusVisible": { outline: `2px solid ${theme.palette.primary.main}` } }}
      >
        {pill(f.errors, sev.error.main, "inventory-findings-errors")}
        {pill(f.warnings, sev.warning.main, "inventory-findings-warnings")}
      </ButtonBase>
    </Tooltip>
  );
}

// The rows the report cites, its figures written to the file as two columns.
const FINDINGS_COLUMNS = [
  {
    id: "findings",
    sort: "findings",
    w: 104,
    num: true,
    report: true,
    noCsv: true,
    hint: (t, ctx) => (ctx?.sampled?.length ? t("inventory.hint.findingsSampled") : t("inventory.hint.findings")),
    label: (t) => t("inventory.col.findings"),
    render: (r, ctx) => <Findings f={r.findings} ctx={ctx} />,
  },
  { id: "errors", csvOnly: true, report: true, label: (t) => t("inventory.col.errors"), csv: (r) => r.findings?.errors || 0 },
  { id: "warnings", csvOnly: true, report: true, label: (t) => t("inventory.col.warnings"), csv: (r) => r.findings?.warnings || 0 },
];
// Placed before the Expert columns, the identifiers last.
const withFindings = (columns) => {
  const at = columns.findIndex((c) => c.expert);
  return at < 0 ? [...columns, ...FINDINGS_COLUMNS] : [...columns.slice(0, at), ...FINDINGS_COLUMNS, ...columns.slice(at)];
};

/** `w`: a fixed width in px, or `flex` its share of what is left. */
const KIND_COLUMNS = {
  routes: [
    {
      id: "line",
      sort: "default",
      flex: 3,
      min: 220,
      label: (t) => t("inventory.col.line"),
      render: (r) => (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
          <LineBadge size="sm" route={badgeOf(r)} />
          <Typography noWrap sx={{ fontSize: 13, minWidth: 0 }}>
            {r.short_name && r.long_name ? r.long_name : ""}
          </Typography>
        </Box>
      ),
      csv: (r) => r.short_name || "",
    },
    { id: "long_name", csvOnly: true, label: (t) => t("inventory.col.name"), csv: (r) => r.long_name || "" },
    { id: "type", sort: "type", w: 120, label: (t) => t("inventory.col.type"), render: (r, { t }) => <Muted>{routeTypeName(t, r.type)}</Muted>, csv: (r, { t }) => routeTypeName(t, r.type) },
    { id: "agency", sort: "agency", flex: 1.4, min: 140, several: true, label: (t) => t("inventory.col.agency"), render: (r) => <Muted>{r.agency_name}</Muted>, csv: (r) => r.agency_name || "" },
    { id: "trips", sort: "trips", w: 84, num: true, label: (t) => t("inventory.col.trips"), render: (r) => warnZero(r.trips), csv: (r) => r.trips },
    { id: "first", sort: "first", w: 78, num: true, hint: (t) => t("inventory.hint.span"), label: (t) => t("inventory.col.first"), render: (r) => clock(r.first), csv: (r) => clock(r.first) },
    { id: "last", sort: "last", w: 78, num: true, hint: (t) => t("inventory.hint.span"), label: (t) => t("inventory.col.last"), render: (r) => clock(r.last), csv: (r) => clock(r.last) },
    { id: "days", sort: "days", w: 70, num: true, hint: (t) => t("inventory.hint.days"), label: (t) => t("inventory.col.days"), render: (r) => warnZero(r.days), csv: (r) => r.days },
    { id: "directions", sort: "directions", w: 62, num: true, label: (t) => t("inventory.col.directions"), render: (r) => n(r.directions), csv: (r) => r.directions },
    { id: "stops", sort: "stops", w: 70, num: true, label: (t) => t("inventory.col.stops"), render: (r) => n(r.stops), csv: (r) => r.stops },
    { id: "shapes", sort: "shapes", w: 72, num: true, label: (t) => t("inventory.col.shapes"), render: (r) => warnZero(r.shapes), csv: (r) => r.shapes },
    { id: "id", sort: "id", w: 130, expert: true, label: () => "route_id", render: (r) => <Mono>{r.id}</Mono>, csv: (r) => r.id },
  ],
  stops: [
    {
      id: "name",
      sort: "name",
      flex: 2.4,
      min: 200,
      label: (t) => t("inventory.col.name"),
      render: (s, { t }) => (
        <Box sx={{ display: "flex", alignItems: "baseline", gap: 1, minWidth: 0 }}>
          <Typography noWrap sx={{ fontSize: 13, fontWeight: s.location_type === "1" ? 650 : 400, minWidth: 0 }}>
            {s.name || s.id}
          </Typography>
          {s.location_type !== "0" && <Muted>{placeKind(s.location_type, t)}</Muted>}
        </Box>
      ),
      csv: (s) => s.name,
    },
    { id: "code", sort: "code", w: 90, label: (t) => t("inventory.col.code"), render: (s) => <Muted>{s.code}</Muted>, csv: (s) => s.code },
    { id: "lines", sort: "lines", flex: 1.6, min: 150, label: (t) => t("inventory.col.lines"), render: (s, { routesById }) => <Badges ids={s.routes} routesById={routesById} />, csv: (s, { routesById }) => s.routes.map((id) => routesById.get(id)?.short_name || id).join(" ") },
    { id: "passages", sort: "passages", w: 90, num: true, hint: (t) => t("inventory.hint.passages"), label: (t) => t("inventory.col.passages"), render: (s) => (s.passages ? n(s.passages) : <Muted>0</Muted>), csv: (s) => s.passages },
    { id: "wheelchair", sort: "wheelchair", w: 64, center: true, label: (t) => t("inventory.col.access"), render: (s, { t }) => <Access code={s.wheelchair} t={t} />, csv: (s, { t }) => accessText(s.wheelchair, t) },
    { id: "parent", sort: "parent", flex: 1, min: 120, label: (t) => t("inventory.col.parent"), render: (s) => <Muted>{s.parent_name}</Muted>, csv: (s) => s.parent_name },
    { id: "zone", sort: "zone", w: 80, label: (t) => t("inventory.col.zone"), render: (s) => <Muted>{s.zone}</Muted>, csv: (s) => s.zone },
    { id: "platform", sort: "platform", w: 70, expert: true, label: () => "platform_code", render: (s) => <Mono>{s.platform}</Mono>, csv: (s) => s.platform },
    { id: "location_type", sort: "location_type", w: 100, expert: true, label: () => "location_type", render: (s) => <Mono>{s.location_type}</Mono>, csv: (s) => s.location_type },
    { id: "id", sort: "id", w: 130, expert: true, label: () => "stop_id", render: (s) => <Mono>{s.id}</Mono>, csv: (s) => s.id },
  ],
  trips: [
    {
      id: "route",
      sort: "route",
      w: 96,
      label: (t) => t("inventory.col.line"),
      render: (x) => <LineBadge size="sm" route={{ route_short_name: x.route_short_name || x.route_long_name || x.route_id, route_color: x.route_color, route_text_color: x.route_text_color }} />,
      csv: (x) => x.route_short_name || x.route_long_name || x.route_id,
    },
    { id: "headsign", sort: "headsign", flex: 2, min: 180, label: (t) => t("inventory.col.headsign"), render: (x) => <Typography noWrap sx={{ fontSize: 13 }}>{x.headsign || <Muted>—</Muted>}</Typography>, csv: (x) => x.headsign },
    { id: "first", sort: "first", w: 76, num: true, label: (t) => t("inventory.col.departure"), render: (x) => <Box component="span" sx={{ color: "primary.main", fontWeight: 600 }}>{clock(x.first)}</Box>, csv: (x) => clock(x.first) },
    { id: "last", sort: "last", w: 76, num: true, label: (t) => t("inventory.col.arrival"), render: (x) => clock(x.last), csv: (x) => clock(x.last) },
    { id: "duration", sort: "duration", w: 90, num: true, label: (t) => t("inventory.col.duration"), render: (x, { t }) => (x.duration == null ? "" : formatDuration(x.duration, t)), csv: (x) => (x.duration == null ? "" : Math.round(x.duration / 60)) },
    { id: "stops", sort: "stops", w: 70, num: true, label: (t) => t("inventory.col.stops"), render: (x) => n(x.stops), csv: (x) => x.stops },
    { id: "service", sort: "service", flex: 1, min: 120, label: (t) => t("inventory.col.service"), render: (x) => <Muted>{x.service_id}</Muted>, csv: (x) => x.service_id },
    { id: "days", sort: "days", w: 70, num: true, hint: (t) => t("inventory.hint.days"), label: (t) => t("inventory.col.days"), render: (x) => warnZero(x.days), csv: (x) => x.days },
    { id: "direction", sort: "direction", w: 84, expert: true, label: () => "direction_id", render: (x) => <Mono>{x.direction_id ?? ""}</Mono>, csv: (x) => x.direction_id ?? "" },
    { id: "shape", sort: "shape", w: 120, expert: true, label: () => "shape_id", render: (x) => <Mono>{x.shape_id || ""}</Mono>, csv: (x) => x.shape_id || "" },
    { id: "block", sort: "block", w: 100, expert: true, label: () => "block_id", render: (x) => <Mono>{x.block_id || ""}</Mono>, csv: (x) => x.block_id || "" },
    { id: "id", sort: "id", w: 140, expert: true, label: () => "trip_id", render: (x) => <Mono>{x.id}</Mono>, csv: (x) => x.id },
  ],
  shapes: [
    { id: "id", sort: "id", flex: 1.4, min: 160, label: (t) => t("inventory.col.shape"), render: (s) => <Typography noWrap sx={{ fontSize: 13, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{s.id}</Typography>, csv: (s) => s.id },
    { id: "lines", sort: "lines", flex: 1.6, min: 150, label: (t) => t("inventory.col.lines"), render: (s, { routesById }) => <Badges ids={s.routes} routesById={routesById} />, csv: (s, { routesById }) => s.routes.map((id) => routesById.get(id)?.short_name || id).join(" ") },
    { id: "length", sort: "length", w: 100, num: true, label: (t) => t("inventory.col.length"), render: (s, { t }) => t("inventory.km", { km: Number(s.length_km).toLocaleString(numberLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }), csv: (s) => s.length_km },
    { id: "trips", sort: "trips", w: 84, num: true, label: (t) => t("inventory.col.trips"), render: (s) => warnZero(s.trips), csv: (s) => s.trips },
    { id: "points", sort: "points", w: 84, num: true, label: (t) => t("inventory.col.points"), render: (s) => <Muted>{n(s.points)}</Muted>, csv: (s) => s.points },
  ],
  services: [
    { id: "id", sort: "id", flex: 1.3, min: 150, label: (t) => t("inventory.col.service"), render: (s) => <Typography noWrap sx={{ fontSize: 13, fontWeight: 600 }}>{s.id}</Typography>, csv: (s) => s.id },
    { id: "week", w: 104, label: (t) => t("inventory.col.week"), render: (s, { t }) => <Week mask={s.week} t={t} />, csv: (s, { t }) => weekText(s.week, t) },
    {
      id: "period",
      sort: "start",
      w: 196,
      noCsv: true,
      hint: (t) => t("inventory.hint.period"),
      label: (t) => t("inventory.col.period"),
      render: (s, { language }) => <Muted>{s.start ? `${day(s.start, language)} → ${day(s.end, language)}` : "—"}</Muted>,
    },
    { id: "start", csvOnly: true, label: () => "start_date", csv: (s) => s.start || "" },
    { id: "end", csvOnly: true, label: () => "end_date", csv: (s) => s.end || "" },
    {
      id: "exceptions",
      sort: "exceptions",
      w: 104,
      num: true,
      noCsv: true,
      hint: (t) => t("inventory.hint.exceptions"),
      label: (t) => t("inventory.col.exceptions"),
      render: (s) =>
        s.added || s.removed ? (
          <Muted>
            {s.added ? `+${n(s.added)}` : ""}
            {s.added && s.removed ? " · " : ""}
            {s.removed ? `−${n(s.removed)}` : ""}
          </Muted>
        ) : (
          ""
        ),
    },
    { id: "added", csvOnly: true, label: (t) => t("inventory.col.added"), csv: (s) => s.added },
    { id: "removed", csvOnly: true, label: (t) => t("inventory.col.removed"), csv: (s) => s.removed },
    { id: "days", sort: "days", w: 70, num: true, hint: (t) => t("inventory.hint.days"), label: (t) => t("inventory.col.days"), render: (s) => warnZero(s.days), csv: (s) => s.days },
    { id: "first_day", sort: "first_day", w: 100, num: true, label: (t) => t("inventory.col.firstDay"), render: (s, { language }) => day(s.first_day, language), csv: (s) => s.first_day || "" },
    { id: "last_day", sort: "last_day", w: 100, num: true, label: (t) => t("inventory.col.lastDay"), render: (s, { language }) => day(s.last_day, language), csv: (s) => s.last_day || "" },
    { id: "trips", sort: "trips", w: 84, num: true, label: (t) => t("inventory.col.trips"), render: (s) => warnZero(s.trips), csv: (s) => s.trips },
    { id: "lines", sort: "lines", flex: 1.6, min: 150, label: (t) => t("inventory.col.lines"), render: (s, { routesById }) => <Badges ids={s.routes} routesById={routesById} />, csv: (s, { routesById }) => s.routes.map((id) => routesById.get(id)?.short_name || id).join(" ") },
  ],
  agencies: [
    { id: "name", sort: "name", flex: 2, min: 200, label: (t) => t("inventory.col.name"), render: (a) => <Typography noWrap sx={{ fontSize: 13, fontWeight: 600 }}>{a.name}</Typography>, csv: (a) => a.name },
    { id: "lines", sort: "lines", w: 76, num: true, label: (t) => t("inventory.col.lines"), render: (a) => n(a.lines), csv: (a) => a.lines },
    { id: "trips", sort: "trips", w: 84, num: true, label: (t) => t("inventory.col.trips"), render: (a) => n(a.trips), csv: (a) => a.trips },
    { id: "url", flex: 1.4, min: 160, label: (t) => t("inventory.col.site"), render: (a) => <Muted>{String(a.url || "").replace(/^https?:\/\//i, "").replace(/\/$/, "")}</Muted>, csv: (a) => a.url },
    { id: "phone", w: 130, label: (t) => t("inventory.col.phone"), render: (a) => <Muted>{a.phone}</Muted>, csv: (a) => a.phone },
    { id: "timezone", sort: "timezone", w: 140, label: (t) => t("inventory.col.timezone"), render: (a) => <Muted>{a.timezone}</Muted>, csv: (a) => a.timezone },
    { id: "id", sort: "id", w: 120, expert: true, label: () => "agency_id", render: (a) => <Mono>{a.id}</Mono>, csv: (a) => a.id },
  ],
};

export const COLUMNS = Object.fromEntries(Object.entries(KIND_COLUMNS).map(([kind, columns]) => [kind, withFindings(columns)]));

/** The quick filters a kind offers, in the order they are shown; the stops' scope is chosen apart. */
export const FILTERS = {
  routes: ["never_runs", "unshaped"],
  stops: ["unserved", "not_accessible", "accessibility_unknown"],
  trips: ["never_runs", "unshaped", "no_headsign", "frequency"],
  shapes: ["unused"],
  services: ["never_runs", "unused", "dates_only"],
  agencies: [],
};
// Offered on every kind once the validator's report is read.
export const FINDINGS_FILTER = "with_findings";

/**
 * The columns shown: the Expert ones with « Expert » on, the agency's only where the network has several, the
 * report's once there is one.
 */
export const shownColumns = (kind, { expert = false, severalAgencies = false, reportRead = false } = {}) =>
  COLUMNS[kind].filter((c) => !c.csvOnly && (!c.expert || expert) && (!c.several || severalAgencies) && (!c.report || reportRead));

const SEMICOLON_LANGS = new Set(["fr", "de", "es", "pt"]);
const cell = (value, sep) => {
  const s = String(value ?? "");
  return s.includes(sep) || s.includes('"') || /[\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The list as CSV text with its byte order mark (a spreadsheet then reads the accents), every column of the kind. */
export const inventoryCsv = (kind, rows, ctx) => {
  const sep = SEMICOLON_LANGS.has(ctx.language) ? ";" : ",";
  const cols = COLUMNS[kind].filter((c) => !c.noCsv && (!c.report || ctx.reportRead));
  const lines = [cols.map((c) => cell(c.label(ctx.t), sep)).join(sep)];
  for (const r of rows) lines.push(cols.map((c) => cell(c.csv(r, ctx), sep)).join(sep));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
};
