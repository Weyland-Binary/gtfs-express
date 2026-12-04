/**
 * The network's inventory: every line, stop, trip, shape, service or agency in one table, searched, filtered and sorted
 * on the server (GET /inventory/:kind), read by pages as it scrolls and drawn only where it is seen, so a network of a
 * hundred thousand trips scrolls as one of ten. A row opens its side panel; its actions show it where it reads best
 * (the map, the timetable, the shapes) and, in a draft, edit it; what the validator's report cites of it opens the
 * report. In a draft, rows are chosen to give many of them one value at once, and the list stays where it is while an
 * edit is read. Every figure is the network's over its whole period: no day is chosen here. The view (search, sort,
 * filters, line) lives in the address.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, ButtonBase, Checkbox, Chip, IconButton, InputBase, MenuItem, Select, Tooltip, Typography, alpha, useTheme } from "@mui/material";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import FileDownloadOutlinedIcon from "@mui/icons-material/FileDownloadOutlined";
import ArrowUpwardRoundedIcon from "@mui/icons-material/ArrowUpwardRounded";
import ArrowDownwardRoundedIcon from "@mui/icons-material/ArrowDownwardRounded";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import DirectionsBusOutlinedIcon from "@mui/icons-material/DirectionsBusOutlined";
import SearchOffRoundedIcon from "@mui/icons-material/SearchOffRounded";
import MapOutlinedIcon from "@mui/icons-material/MapOutlined";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import PolylineOutlinedIcon from "@mui/icons-material/PolylineOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import EditNoteRoundedIcon from "@mui/icons-material/EditNoteRounded";
import { fetchWithSession } from "../../utils/sessionManager";
import { useLanguage } from "../../contexts/LanguageContext";
import { useEditMode } from "../../contexts/EditModeContext";
import { useDetailPanel } from "../../contexts/DetailPanelContext";
import { useExpertMode } from "../../utils/expertMode";
import { numberLocale } from "../../utils/formatDate";
import { useNavigate } from "../../utils/routes";
import { NAVIGATE_EVENT } from "../../utils/appEvents";
import useRuleTexts from "../validation/ruleTexts";
import LineBadge from "../common/LineBadge";
import EditStopDialog from "../edit/EditStopDialog";
import EditRouteDialog from "../edit/EditRouteDialog";
import EditTripDialog from "../edit/EditTripDialog";
import EditAgencyDialog from "../edit/EditAgencyDialog";
import NewServiceDialog from "../edit/NewServiceDialog";
import BulkEditDialog from "../edit/BulkEditDialog";
import API_BASE_URL from "../../config";
import { FILTERS, FINDINGS_FILTER, inventoryCsv, shownColumns } from "./inventoryColumns";
import { searchWithView, viewOfSearch } from "./inventorySlugs";

export const ROW_HEIGHT = 36;
const HEAD_HEIGHT = 34;
export const PAGE_SIZE = 200;
const OVERSCAN = 12;
const NONE = Object.freeze([]);
const CHECK_WIDTH = 34;
const PANELS = { routes: "route", stops: "stop", trips: "trip", shapes: "shape", services: "calendar" };
const WITH_LINE = new Set(["stops", "trips", "shapes", "services"]);
// The kinds whose rows can be given one value together.
const BULK = new Set(["stops", "routes", "trips"]);
const MAPPED = new Set(["routes", "stops", "trips", "shapes"]);
// The acts a row of each list may offer beside the map and the editor: the width of the acts' column.
const ACTS_OF_KIND = { routes: 3, trips: 1, shapes: 1, services: 1, agencies: 1 };
const CREATED_ID = { stops: "stop_id", routes: "route_id", trips: "trip_id" };
// The rows one bulk edit may change, as the server holds it (edit/_editCore BULK_MAX_ROWS).
const BULK_MAX = 50000;

/** No-op where the browser cannot (a test without object URLs). */
const saveFile = (text, filename) => {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false;
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
};

const useDebounced = (value, ms) => {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setShown(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return shown;
};

const queryOf = (params) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") q.set(k, String(v));
  return q.toString();
};

const navigateReader = (detail) => window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail }));
const dashedDay = (ymd) => (/^\d{8}$/.test(String(ymd || "")) ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : undefined);

/** The lines of the network, for the badges of the stops and shapes and the line filter. */
function useLines(dataVersion) {
  const [lines, setLines] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetchWithSession(`${API_BASE_URL}/inventory/routes?${queryOf({ whole: 1 })}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!cancelled && body?.rows) setLines(body.rows);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [dataVersion]);
  return lines;
}

/**
 * The view opens as the address holds it (a line's stops, an agency's lines, a service's trips, a list reloaded).
 * `hasReport`: whether the network has a validator's report, until the server says; `onReport(rule)` opens it on a
 * rule; `onShowOnMap()` leaves the list for the network's map, where the row opened in the panel is drawn.
 */
export default function InventoryView({ kind, onKind, agencies = [], hasReport = false, onReport, onShowOnMap }) {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const { t, language } = useLanguage();
  const { dataVersion, showToast, editing } = useEditMode();
  const { openPanel } = useDetailPanel();
  const [expert] = useExpertMode();
  const { titleOf } = useRuleTexts();
  const navigate = useNavigate();

  const [initial] = useState(() => viewOfSearch(window.location.search));
  const [text, setText] = useState(initial.q);
  const q = useDebounced(text.trim(), 180);
  const [sort, setSort] = useState(initial.sort);
  const [filters, setFilters] = useState(() => initial.filters.filter((f) => FILTERS[kind].includes(f) || f === FINDINGS_FILTER));
  const [scope, setScope] = useState(initial.scope);
  const [route, setRoute] = useState(WITH_LINE.has(kind) ? initial.route : "");
  const [agency, setAgency] = useState(kind === "routes" ? initial.agency : null);
  const [service, setService] = useState(kind === "trips" ? initial.service : "");
  // The address follows the view without a history entry of its own: Back leaves the list.
  useEffect(() => {
    const next = searchWithView(window.location.search, { q, sort, filters, scope: kind === "stops" ? scope : null, route, agency, service });
    if (next !== window.location.search) navigate(`${window.location.pathname}${next}`, { replace: true });
  }, [q, sort, filters, scope, route, agency, service, kind, navigate]);
  const [active, setActive] = useState(-1);
  const [exporting, setExporting] = useState(false);

  const lines = useLines(dataVersion);
  const routesById = useMemo(() => new Map(lines.map((r) => [r.id, r])), [lines]);

  const serverFilters = useMemo(() => {
    const all = [...filters];
    if (kind === "stops" && scope !== "all") all.push(scope);
    return all.join(",");
  }, [filters, kind, scope]);
  const params = useMemo(
    () => ({ q, sort: sort.key, dir: sort.dir, filters: serverFilters, route: WITH_LINE.has(kind) ? route : "", agency: kind === "routes" ? agency : null, service: kind === "trips" ? service : "" }),
    [q, sort, serverFilters, route, agency, service, kind],
  );
  // The view asked, and the view at this state of the data: an edit reads the rows again where they stand.
  const viewKey = `${kind}|${queryOf(params)}`;
  const key = `${viewKey}|${dataVersion}`;

  // Pages read, by their index, each with the state of the data it was read at; an older question's answers dropped.
  const [state, setState] = useState({ key: null, viewKey: null, pages: new Map(), matched: null, total: null, facets: {}, report: null, error: false });
  const asked = useRef(new Set());
  const keyRef = useRef(key);
  const loadPage = useCallback(
    (index) => {
      const forKey = keyRef.current;
      const forView = viewKey;
      const id = `${forKey}#${index}`;
      if (asked.current.has(id)) return;
      asked.current.add(id);
      fetchWithSession(`${API_BASE_URL}/inventory/${kind}?${queryOf({ ...params, offset: index * PAGE_SIZE, limit: PAGE_SIZE })}`)
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((body) => {
          if (keyRef.current !== forKey) return;
          setState((prev) => {
            const pages = new Map(prev.viewKey === forView ? prev.pages : []);
            pages.set(index, { rows: body.rows, key: forKey });
            return { key: forKey, viewKey: forView, pages, matched: body.matched, total: body.total, facets: body.facets || {}, report: body.report || null, error: false };
          });
        })
        .catch(() => {
          asked.current.delete(id);
          if (keyRef.current === forKey) setState((prev) => ({ ...prev, key: forKey, error: true }));
        });
    },
    [kind, params, viewKey],
  );
  useEffect(() => {
    keyRef.current = key;
    asked.current = new Set();
    loadPage(0);
  }, [key, loadPage]);

  const fresh = state.key === key;
  // Rows read before an edit stay in place while it is read again.
  const shown = state.viewKey === viewKey;
  const matched = shown ? state.matched : null;
  const rowAt = useCallback((i) => (shown ? state.pages.get(Math.floor(i / PAGE_SIZE))?.rows[i % PAGE_SIZE] : undefined), [shown, state.pages]);
  // The last answer's word on the report holds while a new one is read, so the columns do not jump.
  const report = state.report || { read: hasReport, sampled: NONE };
  const sampled = report.sampled || NONE;

  const severalAgencies = (Array.isArray(agencies) ? agencies.length : 0) > 1;
  const columns = useMemo(() => shownColumns(kind, { expert, severalAgencies, reportRead: report.read }), [kind, expert, severalAgencies, report.read]);
  const ctx = useMemo(() => ({ t, language, routesById, ruleTitle: titleOf, onReport, sampled, reportRead: report.read }), [t, language, routesById, titleOf, onReport, sampled, report.read]);

  // The rows chosen, in a draft, to be given one value together.
  const choosing = editing && BULK.has(kind);
  const [chosen, setChosen] = useState(() => new Set());
  const [anchor, setAnchor] = useState(-1);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [agencyEdited, setAgencyEdited] = useState(null);

  // The rows drawn: those in sight and a few around them.
  const scroller = useRef(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight || 600 });
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // A new question starts at the top and chooses nothing; an edit read again leaves the list where it is.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
    setView((v) => ({ ...v, top: 0 }));
    setActive(-1);
    setChosen(new Set());
    setAnchor(-1);
  }, [viewKey]);
  useEffect(() => {
    if (!editing) setChosen(new Set());
  }, [editing]);
  const count = matched ?? 0;
  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(count - 1, Math.ceil((view.top + view.height) / ROW_HEIGHT) + OVERSCAN);
  useEffect(() => {
    if (!shown || last < 0) return;
    for (let p = Math.floor(first / PAGE_SIZE); p <= Math.floor(last / PAGE_SIZE); p++) {
      const page = state.pages.get(p);
      if (!page || page.key !== key) loadPage(p);
    }
  }, [first, last, shown, key, state.pages, loadPage]);

  const open = useCallback(
    (row) => {
      if (!row) return;
      if (kind === "agencies") {
        onKind("routes", { agency: row.id });
        return;
      }
      openPanel(PANELS[kind], row.id);
    },
    [kind, onKind, openPanel],
  );

  const toggleChosen = (i, row, range) => {
    if (!row) return;
    const on = !chosen.has(row.id);
    setChosen((prev) => {
      const next = new Set(prev);
      if (range && anchor >= 0) {
        for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) {
          const r = rowAt(k);
          if (!r) continue;
          if (on) next.add(r.id);
          else next.delete(r.id);
        }
      } else if (on) next.add(row.id);
      else next.delete(row.id);
      return next;
    });
    setAnchor(i);
  };
  const chooseAll = async () => {
    try {
      const res = await fetchWithSession(`${API_BASE_URL}/inventory/${kind}?${queryOf({ ...params, ids: 1 })}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      setChosen(new Set(body.ids || []));
    } catch {
      showToast(t("inventory.loadFailed"), "error");
    }
  };
  const allChosen = count > 0 && chosen.size >= count;

  const moveTo = (i) => {
    const next = Math.max(0, Math.min(count - 1, i));
    setActive(next);
    const el = scroller.current;
    if (!el) return;
    const top = next * ROW_HEIGHT;
    const body = el.clientHeight - HEAD_HEIGHT;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_HEIGHT > el.scrollTop + body) el.scrollTop = top + ROW_HEIGHT - body;
  };
  const onKeyDown = (e) => {
    if (!count) return;
    const page = Math.max(1, Math.floor((view.height - HEAD_HEIGHT) / ROW_HEIGHT) - 1);
    const moves = { ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + page, PageUp: active - page, Home: 0, End: count - 1 };
    if (e.key in moves) {
      e.preventDefault();
      moveTo(active < 0 && e.key === "ArrowDown" ? 0 : moves[e.key]);
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      open(rowAt(active));
    } else if (e.key === " " && choosing && active >= 0) {
      e.preventDefault();
      toggleChosen(active, rowAt(active), e.shiftKey);
    }
  };

  const sortBy = (col) => {
    if (!col.sort) return;
    setSort((prev) => {
      if (prev.key === col.sort) return col.sort === "default" ? prev : { key: col.sort, dir: prev.dir === "asc" ? "desc" : "asc" };
      // A count is read from the most first, a name from A.
      return { key: col.sort, dir: col.num ? "desc" : "asc" };
    });
  };
  const toggle = (f) => setFilters((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]));
  const clearAll = () => {
    setText("");
    setFilters([]);
    setRoute("");
    setAgency(null);
    setService("");
  };

  const exportList = async () => {
    setExporting(true);
    try {
      const res = await fetchWithSession(`${API_BASE_URL}/inventory/${kind}?${queryOf({ ...params, whole: 1 })}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      saveFile(inventoryCsv(kind, body.rows, ctx), `${t(`inventory.file.${kind}`)}.csv`);
      showToast(t("inventory.exported", { count: body.rows.length.toLocaleString(numberLocale()) }), "success");
    } catch {
      showToast(t("inventory.exportFailed"), "error");
    } finally {
      setExporting(false);
    }
  };

  /** What a row offers on hover: where it reads best, the lists it opens, and in a draft its editor. */
  const actionsOf = (row) => {
    const list = [];
    const shapeLine = kind === "shapes" ? row.routes?.[0] : null;
    if (MAPPED.has(kind) && onShowOnMap) {
      const toMap = () => {
        onShowOnMap();
        openPanel(PANELS[kind], row.id);
      };
      list.push({ id: "map", icon: MapOutlinedIcon, label: t("inventory.action.map"), run: toMap });
    }
    if (kind === "routes") {
      list.push({ id: "schedule", icon: ScheduleRoundedIcon, label: t("inventory.action.schedule"), run: () => navigateReader({ target: "schedule", routeId: row.id }) });
      list.push({ id: "stops", icon: PlaceOutlinedIcon, label: t("inventory.action.stops"), run: () => onKind("stops", { route: row.id }) });
      list.push({ id: "trips", icon: DirectionsBusOutlinedIcon, label: t("inventory.action.trips"), run: () => onKind("trips", { route: row.id }) });
    }
    if (kind === "trips") list.push({ id: "schedule", icon: ScheduleRoundedIcon, label: t("inventory.action.tripSchedule"), run: () => navigateReader({ target: "schedule", routeId: row.route_id, date: dashedDay(row.first_day) }) });
    if (shapeLine && !editing) list.push({ id: "studio", icon: PolylineOutlinedIcon, label: t("inventory.action.shapeStudio"), run: () => navigateReader({ target: "shape_studio", routeId: shapeLine }) });
    if (kind === "services" && row.trips) list.push({ id: "trips", icon: DirectionsBusOutlinedIcon, label: t("inventory.action.serviceTrips"), run: () => onKind("trips", { service: row.id }) });
    if (kind === "agencies" && /^https?:\/\//i.test(row.url || "")) list.push({ id: "site", icon: OpenInNewRoundedIcon, label: t("inventory.action.site"), href: row.url });
    if (editing) {
      const edit = { id: "edit", icon: EditOutlinedIcon, label: kind === "shapes" ? t("inventory.action.editShape") : t("inventory.action.edit") };
      if (kind === "stops" || kind === "routes" || kind === "trips") list.push({ ...edit, run: () => openPanel(PANELS[kind], row.id, { autoEdit: true }) });
      else if (kind === "services") list.push({ ...edit, run: () => openPanel("calendar", row.id) });
      else if (shapeLine) list.push({ ...edit, run: () => navigateReader({ target: "shape_studio", routeId: shapeLine, shapeId: row.id, edit: true }) });
      else if (kind === "agencies" && row.record) list.push({ ...edit, run: () => setAgencyEdited(row.record) });
    }
    return list;
  };

  // A column whose figure needs a word on how it counts says it on hover.
  const headTip = (c, node) => (c.hint ? <Tooltip title={c.hint(t, ctx)} placement="top">{node}</Tooltip> : node);
  // The row's acts keep a column of their own, as wide as the most a row of this list offers: shown on hover, they
  // never cover a cell, the findings' pills at the end included.
  const actionSlots = (MAPPED.has(kind) && onShowOnMap ? 1 : 0) + (ACTS_OF_KIND[kind] || 0) + (kind === "shapes" && editing ? -1 : 0) + (editing ? 1 : 0);
  const actionsWidth = actionSlots > 0 ? actionSlots * 28 + (actionSlots - 1) * 2 + 6 : 0;
  const template = [...(choosing ? [`${CHECK_WIDTH}px`] : []), ...columns.map((c) => (c.w ? `${c.w}px` : `minmax(${c.min || 120}px, ${c.flex || 1}fr)`)), ...(actionsWidth ? [`${actionsWidth}px`] : [])].join(" ");
  const minWidth = columns.reduce((s, c) => s + (c.w || c.min || 120), 0) + 32 + (choosing ? CHECK_WIDTH : 0) + (actionsWidth ? actionsWidth + 16 : 0);
  const facets = shown ? state.facets : {};
  const narrowed = Boolean(q || filters.length || route || agency != null || service);
  const agencyName = agency != null ? agencies.find((a) => String(a.agency_id ?? "") === agency)?.agency_name || agency : null;
  const hairline = `1px solid ${theme.palette.divider}`;
  const cellSx = (c) => ({ minWidth: 0, display: "flex", alignItems: "center", justifyContent: c.num ? "flex-end" : c.center ? "center" : "flex-start", fontVariantNumeric: c.num ? "tabular-nums" : undefined, overflow: "hidden" });
  const checkSx = { p: 0.25, "& .MuiSvgIcon-root": { fontSize: 18 } };

  const rows = [];
  for (let i = first; i <= last; i++) {
    const row = rowAt(i);
    const on = i === active;
    const picked = Boolean(row && chosen.has(row.id));
    const actions = row ? actionsOf(row) : NONE;
    rows.push(
      <Box
        key={row ? `${i}|${row.id}` : `skeleton-${i}`}
        role="row"
        aria-rowindex={i + 2}
        aria-selected={on}
        data-testid={row ? "inventory-row" : "inventory-row-loading"}
        data-id={row?.id}
        data-chosen={picked || undefined}
        onClick={() => {
          setActive(i);
          open(row);
        }}
        sx={{
          position: "absolute",
          top: i * ROW_HEIGHT,
          left: 0,
          right: 0,
          height: ROW_HEIGHT,
          display: "grid",
          gridTemplateColumns: template,
          columnGap: 2,
          px: 2,
          alignItems: "center",
          fontSize: 13,
          cursor: row ? "pointer" : "default",
          borderBottom: `1px solid ${alpha(theme.palette.divider, 0.6)}`,
          backgroundColor: on ? alpha(theme.palette.primary.main, dark ? 0.2 : 0.08) : picked ? alpha(theme.palette.primary.main, dark ? 0.12 : 0.05) : "transparent",
          boxShadow: on ? `inset 3px 0 0 ${theme.palette.primary.main}` : "none",
          "&:hover": { backgroundColor: on ? alpha(theme.palette.primary.main, dark ? 0.24 : 0.11) : theme.palette.action.hover },
          "&:hover .inventory-row-actions, &[aria-selected='true'] .inventory-row-actions": { opacity: 1, pointerEvents: "auto" },
        }}
      >
        {choosing && (
          <Box role="cell" sx={{ display: "flex", alignItems: "center" }} onClick={(e) => e.stopPropagation()}>
            {row && <Checkbox size="small" checked={picked} onClick={(e) => toggleChosen(i, row, e.shiftKey)} inputProps={{ "aria-label": t("inventory.select.row"), "data-testid": "inventory-choose" }} sx={checkSx} />}
          </Box>
        )}
        {row
          ? columns.map((c) => (
              <Box key={c.id} role="cell" sx={cellSx(c)}>
                {c.render(row, ctx)}
              </Box>
            ))
          : columns.map((c) => (
              <Box key={c.id} role="cell" sx={cellSx(c)}>
                <Box sx={{ height: 8, width: c.num ? 28 : "60%", borderRadius: 4, bgcolor: "action.hover" }} />
              </Box>
            ))}
        {actionsWidth > 0 && (
          <Box role="cell" sx={{ display: "flex", justifyContent: "flex-end", minWidth: 0 }}>
          {actions.length > 0 && (
            <Box
              className="inventory-row-actions"
              data-testid="inventory-row-actions"
              sx={{ display: "flex", gap: 0.25, px: "2px", opacity: 0, pointerEvents: "none", transition: "opacity 120ms", bgcolor: "background.paper", borderRadius: "8px", boxShadow: `0 0 0 1px ${theme.palette.divider}, 0 2px 8px ${alpha(theme.palette.common.black, dark ? 0.4 : 0.08)}` }}
            >
              {actions.map(({ id, icon: Icon, label, run, href }) => (
                <Tooltip key={id} title={label} disableInteractive>
                  <IconButton
                    size="small"
                    aria-label={label}
                    data-testid={`inventory-action-${id}`}
                    {...(href ? { component: "a", href, target: "_blank", rel: "noopener noreferrer" } : {})}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (run) run();
                    }}
                    sx={{ width: 28, height: 28, color: id === "edit" ? "primary.main" : "text.secondary", "&:hover": { color: "primary.main" } }}
                  >
                    <Icon sx={{ fontSize: 17 }} />
                  </IconButton>
                </Tooltip>
              ))}
            </Box>
          )}
          </Box>
        )}
      </Box>,
    );
  }

  const chip = (f) => {
    const on = filters.includes(f);
    const n = facets[f];
    const node = (
      <Chip
        key={f}
        size="small"
        clickable
        onClick={() => toggle(f)}
        aria-pressed={on}
        data-testid={`inventory-filter-${f}`}
        label={
          <Box component="span" sx={{ display: "inline-flex", gap: 0.75, alignItems: "baseline" }}>
            {f === FINDINGS_FILTER ? t("inventory.filter.withFindings") : t(`inventory.filter.${kind}.${f}`)}
            {n != null && (
              <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", opacity: 0.7, fontWeight: 600 }}>
                {n.toLocaleString(numberLocale())}
              </Box>
            )}
          </Box>
        }
        sx={{
          height: 26,
          borderRadius: "13px",
          fontSize: 12.5,
          fontWeight: on ? 650 : 500,
          border: `1px solid ${on ? theme.palette.primary.main : theme.palette.divider}`,
          color: on ? "primary.main" : "text.primary",
          backgroundColor: on ? alpha(theme.palette.primary.main, dark ? 0.18 : 0.08) : "transparent",
          "&:hover": { backgroundColor: on ? alpha(theme.palette.primary.main, dark ? 0.24 : 0.12) : theme.palette.action.hover },
        }}
      />
    );
    // The validator cites only a sample of some rules: the rows it names are not all the rows concerned.
    return f === FINDINGS_FILTER && sampled.length ? (
      <Tooltip key={f} title={t("inventory.findings.sampled")}>
        {node}
      </Tooltip>
    ) : (
      node
    );
  };

  // A new trip needs its line, chosen in the line filter first; a shape is drawn in the shapes' editor.
  const canCreate = editing && kind !== "shapes";
  const createBlocked = kind === "trips" && !route;
  const created = (row) => {
    const id = typeof row === "string" ? row : row?.[CREATED_ID[kind]];
    if (id && PANELS[kind]) openPanel(PANELS[kind], id);
  };
  const defaultAgency = agency ?? (agencies.length === 1 ? String(agencies[0].agency_id ?? "") : "");

  return (
    <Box data-testid="inventory" data-kind={kind} sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", bgcolor: "background.paper" }}>
      <Box data-testid="inventory-toolbar" sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", px: 2, py: 1, borderBottom: hairline, flexShrink: 0 }}>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.75,
            height: 32,
            width: 280,
            px: 1.25,
            borderRadius: "8px",
            border: hairline,
            bgcolor: "background.default",
            "&:focus-within": { borderColor: "primary.main", boxShadow: `0 0 0 3px ${alpha(theme.palette.primary.main, 0.15)}` },
          }}
        >
          <SearchRoundedIcon sx={{ fontSize: 18, color: "text.secondary" }} />
          <InputBase
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && count) {
                e.preventDefault();
                scroller.current?.focus();
                moveTo(0);
              } else if (e.key === "Escape" && text) {
                e.stopPropagation();
                setText("");
              }
            }}
            placeholder={t(`inventory.search.${kind}`)}
            inputProps={{ "aria-label": t(`inventory.search.${kind}`), "data-testid": "inventory-search" }}
            sx={{ flex: 1, fontSize: 13 }}
          />
          {text && (
            <IconButton size="small" aria-label={t("inventory.clearSearch")} onClick={() => setText("")} sx={{ p: 0.25 }}>
              <CloseRoundedIcon sx={{ fontSize: 16 }} />
            </IconButton>
          )}
        </Box>

        {kind === "stops" && (
          <Box role="radiogroup" aria-label={t("inventory.scope.label")} data-testid="inventory-scope" sx={{ display: "inline-flex", p: "3px", gap: "2px", borderRadius: "9px", bgcolor: alpha(theme.palette.primary.main, dark ? 0.16 : 0.1) }}>
            {["boarding", "stations", "all"].map((s) => (
              <ButtonBase
                key={s}
                role="radio"
                aria-checked={scope === s}
                data-testid={`inventory-scope-${s}`}
                onClick={() => setScope(s)}
                sx={{ height: 26, px: 1.1, borderRadius: "7px", fontSize: 12.5, fontWeight: scope === s ? 700 : 550, color: scope === s ? "primary.main" : "text.secondary", bgcolor: scope === s ? "background.paper" : "transparent", boxShadow: scope === s ? `0 1px 2px ${alpha(theme.palette.common.black, 0.12)}` : "none" }}
              >
                {t(`inventory.scope.${s}`)}
                {s !== "all" && facets[s] != null && (
                  <Box component="span" sx={{ ml: 0.75, opacity: 0.7, fontVariantNumeric: "tabular-nums" }}>
                    {facets[s].toLocaleString(numberLocale())}
                  </Box>
                )}
              </ButtonBase>
            ))}
          </Box>
        )}

        {WITH_LINE.has(kind) && lines.length > 1 && (
          <Select
            size="small"
            value={route}
            displayEmpty
            onChange={(e) => setRoute(e.target.value)}
            inputProps={{ "aria-label": t("inventory.line.label"), "data-testid": "inventory-line" }}
            renderValue={(v) => {
              const r = routesById.get(v);
              if (!r) return <Typography sx={{ fontSize: 13, color: "text.secondary" }}>{t("inventory.line.all")}</Typography>;
              return (
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                  <LineBadge size="xs" route={{ route_short_name: r.short_name || r.long_name || r.id, route_color: r.color, route_text_color: r.text_color }} />
                  <Typography noWrap sx={{ fontSize: 13 }}>
                    {r.short_name && r.long_name ? r.long_name : ""}
                  </Typography>
                </Box>
              );
            }}
            MenuProps={{ PaperProps: { sx: { maxHeight: 420 } } }}
            sx={{ height: 32, minWidth: 180, maxWidth: 280, fontSize: 13, borderRadius: "8px", "& .MuiSelect-select": { py: 0.5, display: "flex", alignItems: "center" } }}
          >
            <MenuItem value="" sx={{ fontSize: 13 }}>
              {t("inventory.line.all")}
            </MenuItem>
            {lines.map((r) => (
              <MenuItem key={r.id} value={r.id} sx={{ gap: 1, fontSize: 13 }}>
                <LineBadge size="xs" route={{ route_short_name: r.short_name || r.long_name || r.id, route_color: r.color, route_text_color: r.text_color }} />
                <Typography noWrap sx={{ fontSize: 13, maxWidth: 260 }}>
                  {r.short_name && r.long_name ? r.long_name : ""}
                </Typography>
              </MenuItem>
            ))}
          </Select>
        )}

        {kind === "routes" && agencyName != null && <Chip size="small" data-testid="inventory-agency" label={t("inventory.agency.chip", { name: agencyName })} onDelete={() => setAgency(null)} sx={{ height: 26, fontSize: 12.5 }} />}
        {kind === "trips" && service && <Chip size="small" data-testid="inventory-service" label={t("inventory.service.chip", { name: service })} onDelete={() => setService("")} sx={{ height: 26, fontSize: 12.5 }} />}

        {FILTERS[kind].map(chip)}
        {report.read && chip(FINDINGS_FILTER)}

        <Box sx={{ flex: 1 }} />

        <Typography data-testid="inventory-count" sx={{ fontSize: 12.5, color: "text.secondary", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
          {matched == null ? "" : narrowed || (kind === "stops" && scope !== "all") ? t("inventory.countOf", { matched: matched.toLocaleString(numberLocale()), total: state.total.toLocaleString(numberLocale()) }) : t("inventory.count", { count: matched.toLocaleString(numberLocale()) })}
        </Typography>
        <Button size="small" onClick={exportList} disabled={exporting || !count} startIcon={<FileDownloadOutlinedIcon sx={{ fontSize: 17 }} />} data-testid="inventory-export" sx={{ textTransform: "none", fontWeight: 650, borderRadius: "8px", height: 32 }}>
          {t("inventory.export")}
        </Button>
        {canCreate && (
          <Tooltip title={createBlocked ? t("inventory.new.needLine") : ""}>
            <span>
              <Button size="small" variant="contained" disableElevation disabled={createBlocked} onClick={() => setCreating(true)} startIcon={<AddRoundedIcon sx={{ fontSize: 18 }} />} data-testid="inventory-new" sx={{ textTransform: "none", fontWeight: 650, borderRadius: "8px", height: 32 }}>
                {t(`inventory.new.${kind}`)}
              </Button>
            </span>
          </Tooltip>
        )}
      </Box>

      {choosing && chosen.size > 0 && (
        <Box data-testid="inventory-selection" sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, py: 0.75, flexShrink: 0, borderBottom: hairline, bgcolor: alpha(theme.palette.primary.main, dark ? 0.14 : 0.06) }}>
          <Typography sx={{ fontSize: 13, fontWeight: 650, color: "primary.main", fontVariantNumeric: "tabular-nums" }}>{t("inventory.select.count", { count: chosen.size.toLocaleString(numberLocale()) })}</Typography>
          {!allChosen && (
            <Button size="small" onClick={chooseAll} data-testid="inventory-choose-all" sx={{ textTransform: "none", height: 28 }}>
              {t("inventory.select.allMatched", { count: count.toLocaleString(numberLocale()) })}
            </Button>
          )}
          <Button size="small" color="inherit" onClick={() => setChosen(new Set())} data-testid="inventory-choose-none" sx={{ textTransform: "none", height: 28, color: "text.secondary" }}>
            {t("inventory.select.clear")}
          </Button>
          <Box sx={{ flex: 1 }} />
          <Tooltip title={chosen.size > BULK_MAX ? t("inventory.select.tooMany", { max: BULK_MAX.toLocaleString(numberLocale()) }) : ""}>
            <span>
              <Button size="small" variant="contained" disableElevation disabled={chosen.size > BULK_MAX} onClick={() => setBulkOpen(true)} startIcon={<EditNoteRoundedIcon sx={{ fontSize: 18 }} />} data-testid="inventory-bulk" sx={{ textTransform: "none", fontWeight: 650, borderRadius: "8px", height: 30 }}>
                {t("inventory.select.edit")}
              </Button>
            </span>
          </Tooltip>
        </Box>
      )}

      <Box
        ref={scroller}
        role="grid"
        aria-label={t(`inventory.title.${kind}`)}
        aria-rowcount={count + 1}
        aria-multiselectable={choosing || undefined}
        tabIndex={0}
        data-testid="inventory-table"
        onKeyDown={onKeyDown}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight || 600 })}
        sx={{ flex: 1, minHeight: 0, overflow: "auto", position: "relative", outline: "none", "&:focus-visible": { boxShadow: `inset 0 0 0 2px ${alpha(theme.palette.primary.main, 0.5)}` } }}
      >
        <Box
          role="row"
          aria-rowindex={1}
          sx={{
            position: "sticky",
            top: 0,
            zIndex: 2,
            height: HEAD_HEIGHT,
            minWidth,
            display: "grid",
            gridTemplateColumns: template,
            columnGap: 2,
            px: 2,
            alignItems: "center",
            bgcolor: "background.paper",
            borderBottom: hairline,
          }}
        >
          {choosing && (
            <Box role="columnheader" sx={{ display: "flex", alignItems: "center" }}>
              <Checkbox
                size="small"
                checked={allChosen}
                indeterminate={chosen.size > 0 && !allChosen}
                disabled={!count}
                onChange={() => (chosen.size ? setChosen(new Set()) : chooseAll())}
                inputProps={{ "aria-label": t("inventory.select.all"), "data-testid": "inventory-choose-head" }}
                sx={checkSx}
              />
            </Box>
          )}
          {columns.map((c) => {
            const sorted = sort.key === c.sort;
            const dir = sorted ? sort.dir : null;
            return (
              <Box key={c.id} role="columnheader" aria-sort={sorted ? (dir === "asc" ? "ascending" : "descending") : "none"} sx={{ ...cellSx(c), overflow: "visible" }}>
                {headTip(
                  c,
                  <ButtonBase
                    disabled={!c.sort}
                    onClick={() => sortBy(c)}
                    data-testid={`inventory-sort-${c.id}`}
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 0.25,
                      flexDirection: c.num ? "row-reverse" : "row",
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: "0.04em",
                      textTransform: c.expert ? "none" : "uppercase",
                      fontFamily: c.expert ? "ui-monospace, SFMono-Regular, Menlo, monospace" : undefined,
                      color: sorted ? "text.primary" : "text.secondary",
                      whiteSpace: "nowrap",
                      borderRadius: "4px",
                      "&:hover": { color: "text.primary" },
                      "&:hover .sort-hint": { opacity: 0.5 },
                      "&.Mui-disabled": { color: "text.secondary" },
                    }}
                  >
                    {c.label(t)}
                    {c.sort && sort.key !== "default" && sorted ? (
                      dir === "asc" ? (
                        <ArrowUpwardRoundedIcon sx={{ fontSize: 14, color: "primary.main" }} />
                      ) : (
                        <ArrowDownwardRoundedIcon sx={{ fontSize: 14, color: "primary.main" }} />
                      )
                    ) : c.sort && c.sort !== "default" ? (
                      <ArrowDownwardRoundedIcon className="sort-hint" sx={{ fontSize: 14, opacity: 0, transition: "opacity 120ms" }} />
                    ) : null}
                  </ButtonBase>,
                )}
              </Box>
            );
          })}
          {actionsWidth > 0 && <Box role="columnheader" aria-hidden="true" />}
        </Box>

        <Box role="rowgroup" sx={{ position: "relative", height: count * ROW_HEIGHT, minWidth }}>
          {rows}
        </Box>

        {fresh && matched === 0 && (
          <Box data-testid="inventory-empty" sx={{ position: "absolute", inset: `${HEAD_HEIGHT}px 0 0 0`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, color: "text.secondary" }}>
            <SearchOffRoundedIcon sx={{ fontSize: 32, color: "text.disabled" }} />
            <Typography sx={{ fontSize: 14, fontWeight: 600, color: "text.primary" }}>{t("inventory.empty")}</Typography>
            {narrowed && (
              <Button size="small" onClick={clearAll} sx={{ textTransform: "none" }}>
                {t("inventory.clearAll")}
              </Button>
            )}
          </Box>
        )}
        {state.error && state.key === key && !state.pages.size && (
          <Box data-testid="inventory-error" sx={{ position: "absolute", inset: `${HEAD_HEIGHT}px 0 0 0`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1 }}>
            <Typography sx={{ fontSize: 14, color: "text.secondary" }}>{t("inventory.loadFailed")}</Typography>
            <Button
              size="small"
              onClick={() => {
                asked.current = new Set();
                loadPage(0);
              }}
              sx={{ textTransform: "none" }}
            >
              {t("inventory.retry")}
            </Button>
          </Box>
        )}
      </Box>

      {editing && (
        <>
          {choosing && <BulkEditDialog open={bulkOpen} kind={kind} ids={[...chosen]} agencies={agencies} onClose={() => setBulkOpen(false)} onDone={() => setChosen(new Set())} />}
          {kind === "stops" && <EditStopDialog open={creating} mode="create" onClose={() => setCreating(false)} onCreated={created} />}
          {kind === "routes" && <EditRouteDialog open={creating} mode="create" agencyId={defaultAgency} onClose={() => setCreating(false)} onCreated={created} />}
          {kind === "trips" && route && <EditTripDialog open={creating} mode="create" routeId={route} onClose={() => setCreating(false)} onCreated={created} />}
          {kind === "services" && <NewServiceDialog open={creating} onClose={() => setCreating(false)} onCreated={created} />}
          {kind === "agencies" && <EditAgencyDialog open={creating} mode="create" onClose={() => setCreating(false)} />}
          {kind === "agencies" && <EditAgencyDialog open={Boolean(agencyEdited)} agency={agencyEdited} onClose={() => setAgencyEdited(null)} />}
        </>
      )}
    </Box>
  );
}
