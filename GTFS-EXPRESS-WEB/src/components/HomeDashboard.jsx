/**
 * The reader's overview (« Vue d'ensemble »): the network's name and period, a strip of figures, the map, and a side
 * panel with the validator's verdict, the Diagnostic and the lines. One screen on a desktop. Each figure opens its
 * whole list in place of the map (`?liste=`, components/inventory), and pressed again gives the map back. The verdict never reads
 * « not run » beside a Diagnostic of the same feed: GTFSApp runs the validator when a network opens without a report.
 */

import React, { Suspense, lazy, useCallback, useEffect, useState, useMemo, useRef } from "react";
import CircularProgress from "@mui/material/CircularProgress";
import { Box, Paper, Button, ButtonBase, IconButton, Typography, Skeleton, Fade, useTheme, alpha, Tooltip, useMediaQuery } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import { keyframes } from "@mui/system";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import VerifiedIcon from "@mui/icons-material/Verified";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import EventIcon from "@mui/icons-material/Event";
import RouteOutlinedIcon from "@mui/icons-material/RouteOutlined";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import DirectionsBusOutlinedIcon from "@mui/icons-material/DirectionsBusOutlined";
import PolylineOutlinedIcon from "@mui/icons-material/PolylineOutlined";
import ApartmentOutlinedIcon from "@mui/icons-material/ApartmentOutlined";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import CloudOffOutlinedIcon from "@mui/icons-material/CloudOffOutlined";
import ReplayRoundedIcon from "@mui/icons-material/ReplayRounded";
import TaskAltIcon from "@mui/icons-material/TaskAlt";
import AutoFixHighRoundedIcon from "@mui/icons-material/AutoFixHighRounded";
import ShapesMap from "./ShapesMap";
import { fetchWithSession } from "../utils/sessionManager";
import { OVERVIEW_READS, keptOverviewJson, dropOverview } from "../utils/overviewHandoff";
import { useEditMode } from "../contexts/EditModeContext";
import { useAsideSummary } from "../utils/asideApi";
import { countWords } from "../utils/countWords";
import UnarchiveRoundedIcon from "@mui/icons-material/UnarchiveRounded";
import { useLanguage } from "../contexts/LanguageContext";
import API_BASE_URL from "../config";
import useRuleTexts from "./validation/ruleTexts";
import { askReportOn } from "../utils/reportAsk";
import { preloadReportPage, useReportReadiness } from "../utils/reportWarm";
import { summarizeReport, topRules } from "../utils/validationSummary";
import { sortRoutesByPublisherOrder } from "../utils/routeSort";
import { lineBadgeColors } from "../utils/lineColors";
import { agencyKeyOf } from "../utils/agencyKey";
import QualityAuditPanel from "./validation/QualityAuditPanel";
import { NAVIGATE_EVENT, VALIDATION_REFRESHED_EVENT } from "../utils/appEvents";
import { formatDate, numberLocale } from "../utils/formatDate";
import { useNavigate, useSearchParam } from "../utils/routes";
import { releaseHoveredLine, setHoveredLine, useIsHoveredLine } from "../utils/hoveredLine";
import { KIND_SLUGS, LIST_PARAM, LIST_PARAMS, VIEW_PARAMS, kindOfSlug } from "./inventory/inventorySlugs";
import { useChangeMarks } from "../contexts/ChangeMarksContext";
import { useTabShown } from "./app/tabShown";
import { useElapsedSince } from "./common/useElapsed";

const InventoryView = lazy(() => import("./inventory/InventoryView"));

const fadeUp = keyframes`
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: translateY(0); }
`;

// The boxes that rise into place as the overview opens.
const ENTRANCE_BOXES = 3;

const paperSx = (theme) => ({ backgroundColor: theme.palette.background.paper });
const hairline = (theme) => `1px solid ${theme.palette.divider}`;

function Section({ title, aside = null, testid, children, sx = {} }) {
  return (
    <Box
      component="section"
      aria-label={title}
      data-testid={testid}
      sx={{
        px: 2,
        py: 1.5,
        display: "flex",
        flexDirection: "column",
        gap: 1,
        minHeight: 0,
        ...sx,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, minHeight: 24 }}>
        <Typography
          component="h2"
          sx={{
            flex: 1,
            minWidth: 0,
            fontSize: "0.72rem",
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: "text.secondary",
          }}
        >
          {title}
        </Typography>
        {aside}
      </Box>
      {children}
    </Box>
  );
}

/* ────────── what the validator says ────────── */

// No repair is made here: the overview is the reading's door, and the card's one act leads to the report, where the
// corrections are. It is named by what the validator found, and says where the corrections computed ahead stand.
function ValidationSection({ report, validation, importAdjustmentsTotal, asideTotal = 0, asideDuplicates = 0, onReport, sx = {}, children = null }) {
  const theme = useTheme();
  const { t } = useLanguage();
  const { showToast, dataVersion } = useEditMode();
  const { titleOf } = useRuleTexts();
  const readiness = useReportReadiness(dataVersion);
  const [retrying, setRetrying] = useState(false);
  // Before the first run the section says it is coming, never that it failed.
  const [ran, setRan] = useState(false);
  const running = Boolean(validation?.running) || retrying;
  const shown = useTabShown();
  const seconds = useElapsedSince(shown && validation?.running ? validation.since : null);
  useEffect(() => {
    if (running) setRan(true);
  }, [running]);
  const summary = useMemo(() => summarizeReport(report), [report]);
  const rules = useMemo(() => [...topRules(summary, "error", 3), ...topRules(summary, "warning", 3)].slice(0, 3), [summary]);

  const retry = async () => {
    setRetrying(true);
    try {
      const startedAt = Date.now();
      const res = await fetchWithSession(`${API_BASE_URL}/edit/validate`, {
        method: "POST",
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(body.error || t("home.validateFailed"), "error");
        return;
      }
      window.dispatchEvent(
        new CustomEvent(VALIDATION_REFRESHED_EVENT, {
          detail: { report: body, startedAt },
        }),
      );
    } catch (err) {
      showToast(err.message || t("home.validateFailed"), "error");
    } finally {
      setRetrying(false);
    }
  };

  const status = (testid, icon, text, detail = null, action = null) => (
    <Box data-testid={testid} sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
      {icon}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: "0.9rem", fontWeight: 700, lineHeight: 1.3 }}>{text}</Typography>
        {detail && (
          <Typography
            sx={{
              fontSize: "0.76rem",
              color: "text.secondary",
              lineHeight: 1.4,
            }}
          >
            {detail}
          </Typography>
        )}
      </Box>
      {action}
    </Box>
  );
  const round = (Icon, color) => (
    <Box
      sx={{
        width: 32,
        height: 32,
        borderRadius: "50%",
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color,
        backgroundColor: alpha(color, theme.palette.mode === "dark" ? 0.2 : 0.1),
      }}
    >
      <Icon sx={{ fontSize: 18 }} />
    </Box>
  );

  let body;
  if (summary.validated) {
    const ok = summary.errors === 0;
    const clean = ok && summary.warnings === 0;
    const tone = ok ? theme.palette.success.main : theme.palette.error.main;
    body = (
      <Box data-testid={clean ? "dashboard-conformant" : "dashboard-validation-card"} sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>
        {status(
          ok ? "dashboard-verdict-ok" : "dashboard-verdict-errors",
          round(ok ? VerifiedIcon : ErrorOutlineIcon, tone),
          ok ? t("home.feedConformant") : t("home.errorsTitle"),
          clean ? `${t("home.noErrors")} · ${t("home.noWarnings")}` : null,
        )}
        {!clean && (
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 1,
            }}
          >
            {[
              {
                testid: "dashboard-errors",
                n: summary.errors,
                label: t("home.validation.errors"),
                color: summary.errors ? theme.palette.error.main : "text.primary",
              },
              {
                testid: "dashboard-warnings",
                n: summary.warnings,
                label: t("home.validation.warnings"),
                color: summary.warnings ? theme.palette.warning.main : "text.primary",
              },
            ].map((c) => (
              <Box
                key={c.testid}
                data-testid={c.testid}
                sx={{
                  px: 1.25,
                  py: 0.9,
                  borderRadius: "10px",
                  backgroundColor: theme.palette.action.hover,
                }}
              >
                <Typography
                  sx={{
                    fontSize: "1.25rem",
                    fontWeight: 700,
                    lineHeight: 1.15,
                    color: c.color,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {c.n.toLocaleString(numberLocale())}
                </Typography>
                <Typography sx={{ fontSize: "0.74rem", color: "text.secondary" }}>{c.label}</Typography>
              </Box>
            ))}
          </Box>
        )}
        {rules.length > 0 && (
          <Box sx={{ display: "flex", flexDirection: "column", mx: -0.75 }}>
            {rules.map((r) => (
              <Tooltip key={`${r.severity}|${r.code}`} title={r.code} placement="left" arrow>
                <ButtonBase
                  onClick={() => onReport(r.code)}
                  data-testid="dashboard-rule"
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    px: 0.75,
                    py: 0.6,
                    borderRadius: "8px",
                    textAlign: "left",
                    "&:hover": { backgroundColor: theme.palette.action.hover },
                  }}
                >
                  <Box
                    sx={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      flexShrink: 0,
                      backgroundColor: r.severity === "error" ? theme.palette.error.main : theme.palette.warning.main,
                    }}
                  />
                  <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: "0.8rem" }}>
                    {titleOf(r.code)}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: "0.76rem",
                      color: "text.secondary",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {r.count.toLocaleString(numberLocale())}
                  </Typography>
                </ButtonBase>
              </Tooltip>
            ))}
          </Box>
        )}
      </Box>
    );
  } else if (validation?.unavailable) {
    body = status("dashboard-validator-off", round(CloudOffOutlinedIcon, theme.palette.text.secondary), t("home.validatorOffTitle"), t("home.validatorOffBody"));
  } else if (running || !ran) {
    body = status(
      "dashboard-validating",
      <Box
        sx={{
          width: 32,
          height: 32,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <CircularProgress size={22} thickness={5} />
      </Box>,
      t("home.validating"),
      `${t("uploader.phase.validating")}${seconds ? ` · ${t("uploader.phase.elapsed", { seconds })}` : ""}`,
    );
  } else {
    body = status(
      "dashboard-not-validated",
      round(ErrorOutlineIcon, theme.palette.warning.main),
      t("home.validateFailed"),
      t("home.validationFailedBody"),
      <Button size="small" onClick={retry} startIcon={<ReplayRoundedIcon sx={{ fontSize: 16 }} />} sx={{ textTransform: "none", fontWeight: 700, flexShrink: 0 }}>
        {t("home.validateNow")}
      </Button>,
    );
  }

  // The card's act: what the validator found names it, and weighs it.
  const kind = !summary.validated ? null : summary.errors > 0 ? "fix" : summary.warnings > 0 ? "review" : "view";
  const act = kind ? (
    <Box sx={{ flexShrink: 0, display: "flex", flexDirection: "column", gap: 0.75 }}>
      {kind !== "view" && readiness.state === "preparing" && (
        <Box data-testid="dashboard-corrections-state" data-state="preparing" role="status" sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: "0.76rem", color: "text.secondary" }}>
          <CircularProgress size={12} thickness={6} />
          {t("home.report.preparing")}
        </Box>
      )}
      {kind !== "view" && readiness.state === "ready" && readiness.settled > 0 && (
        <Box data-testid="dashboard-corrections-state" data-state="ready" data-settled={readiness.settled} role="status" sx={{ display: "flex", alignItems: "center", gap: 0.75, fontSize: "0.76rem", fontWeight: 600, color: "primary.main" }}>
          <AutoFixHighRoundedIcon sx={{ fontSize: 15 }} />
          {countWords(t, "correction.overview.title", readiness.settled, { count: readiness.settled.toLocaleString(numberLocale()) })}
        </Box>
      )}
      <Button
        fullWidth
        size="small"
        variant={kind === "view" ? "text" : "contained"}
        disableElevation
        onClick={() => onReport()}
        onMouseEnter={preloadReportPage}
        onFocus={preloadReportPage}
        endIcon={<ArrowForwardIcon sx={{ fontSize: 16 }} />}
        data-testid="dashboard-view-report"
        data-kind={kind}
        sx={{ textTransform: "none", fontWeight: 700, borderRadius: "8px", minHeight: 34, ...(kind === "view" ? { justifyContent: "flex-start", mx: -0.75, px: 0.75, width: "auto", alignSelf: "flex-start" } : {}) }}
      >
        {kind === "fix" ? countWords(t, "home.report.fix", summary.errors, { count: summary.errors.toLocaleString(numberLocale()) }) : kind === "review" ? t("home.report.review") : t("home.viewReport")}
      </Button>
    </Box>
  ) : null;

  return (
    <Section title={t("home.quality.title")} testid="dashboard-validation" sx={{ flexShrink: 0, ...sx }}>
      <Box data-testid="dashboard-validation-health">{body}</Box>
      {importAdjustmentsTotal > 0 && (
        <ButtonBase
          onClick={() => onReport()}
          data-testid="dashboard-import-adjustments"
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.75,
            justifyContent: "flex-start",
            textAlign: "left",
            fontSize: "0.76rem",
            color: "text.secondary",
            borderRadius: "8px",
            px: 0.75,
            py: 0.5,
            mx: -0.75,
            "&:hover": { backgroundColor: theme.palette.action.hover },
          }}
        >
          <TaskAltIcon sx={{ fontSize: 16, color: theme.palette.success.main }} />
          {t("validation.autoFixed.persist", { count: importAdjustmentsTotal })}
        </ButtonBase>
      )}
      {asideDuplicates > 0 && (
        <ButtonBase
          onClick={() => onReport()}
          data-testid="dashboard-import-duplicates"
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.75,
            justifyContent: "flex-start",
            textAlign: "left",
            fontSize: "0.76rem",
            color: "text.secondary",
            borderRadius: "8px",
            px: 0.75,
            py: 0.5,
            mx: -0.75,
            "&:hover": { backgroundColor: theme.palette.action.hover },
          }}
        >
          <UnarchiveRoundedIcon sx={{ fontSize: 16, color: theme.palette.warning.main }} />
          {countWords(t, "duplicates.opening", asideDuplicates, { count: asideDuplicates })}
        </ButtonBase>
      )}
      {asideTotal - asideDuplicates > 0 && (
        <ButtonBase
          onClick={() => onReport()}
          data-testid="dashboard-import-aside"
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.75,
            justifyContent: "flex-start",
            textAlign: "left",
            fontSize: "0.76rem",
            color: "text.secondary",
            borderRadius: "8px",
            px: 0.75,
            py: 0.5,
            mx: -0.75,
            "&:hover": { backgroundColor: theme.palette.action.hover },
          }}
        >
          <UnarchiveRoundedIcon sx={{ fontSize: 16, color: theme.palette.warning.main }} />
          {countWords(t, "validation.aside.opening", asideTotal - asideDuplicates, { count: asideTotal - asideDuplicates })}
        </ButtonBase>
      )}
      {act}
      {children}
    </Section>
  );
}

/* ────────── the lines ────────── */

// The side panel's height goes first to what the quality card must show (its verdict, its figures, its act), then to
// the lines (38 % of it, which they give up last and down to a few rows), the Diagnostic's list shrinking before them.
// A row hovered or focused stands out on the map, and a line hovered on the map stands out here.
const LineRow = React.memo(function LineRow({ route, onOpen }) {
  const theme = useTheme();
  const on = useIsHoveredLine(route.route_id);
  const short = String(route.route_short_name || "").trim();
  const long = String(route.route_long_name || "").trim();
  const badge = short || long || String(route.route_id);
  const { bg, fg } = lineBadgeColors(route);
  const enter = () => setHoveredLine(route.route_id);
  const leave = () => releaseHoveredLine(route.route_id);
  return (
    <ButtonBase
      onClick={() => onOpen(route)}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={enter}
      onBlur={leave}
      data-testid="dashboard-line"
      data-hovered={on || undefined}
      aria-label={[short, long].filter(Boolean).join(" ") || badge}
      sx={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: 1.25,
        px: 0.75,
        py: 0.55,
        borderRadius: "8px",
        textAlign: "left",
        backgroundColor: on ? theme.palette.action.hover : "transparent",
        transition: "background-color 120ms",
        "&:hover": { backgroundColor: theme.palette.action.hover },
        "&.Mui-focusVisible": {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: -2,
        },
      }}
    >
      <Box
        component="span"
        sx={{
          minWidth: 38,
          maxWidth: 96,
          height: 22,
          px: 0.75,
          borderRadius: "6px",
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: bg,
          color: fg,
          fontSize: "0.74rem",
          fontWeight: 800,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          boxShadow: `inset 0 0 0 1px ${alpha("#000", 0.08)}`,
        }}
      >
        {badge}
      </Box>
      <Typography
        noWrap
        sx={{
          flex: 1,
          minWidth: 0,
          fontSize: "0.8rem",
          color: short && long ? "text.primary" : "text.secondary",
        }}
      >
        {short && long ? long : ""}
      </Typography>
    </ButtonBase>
  );
});

function LinesSection({ routes, onOpen }) {
  const { t } = useLanguage();
  // A line left hovered when the list goes (another screen, a reload of the network) is let go.
  useEffect(() => () => setHoveredLine(null), []);
  return (
    <Section title={`${countWords(t, "home.routes", routes.length)} · ${routes.length.toLocaleString(numberLocale())}`} testid="dashboard-lines-section" sx={{ flex: "1 0.001 38%", minHeight: 92 }}>
      <Box component="nav" aria-label={countWords(t, "home.routes", routes.length)} data-testid="dashboard-lines" onMouseLeave={() => setHoveredLine(null)} sx={{ flex: 1, minHeight: 0, overflowY: "auto", mx: -1, px: 0.25 }}>
        {routes.map((r) => (
          <LineRow key={`${r.agencyKey}|${r.route_id}`} route={r} onOpen={onOpen} />
        ))}
      </Box>
    </Section>
  );
}

/* ────────── main component ────────── */

function HomeDashboard({
  validationReport,
  // { table: droppedCount } from the tolerant import, announced so a feed cleaned at import is not a dead end.
  importAdjustments = null,
  onNavigateToValidation,
  agencies = [],
  // { running, since (when the run began, in ms), unavailable }
  validation = null,
}) {
  const theme = useTheme();
  const { t, language } = useLanguage();
  const { dataVersion } = useEditMode();
  const fit = useMediaQuery(theme.breakpoints.up("md"));

  // The figures an opening read before the reader showed are drawn at once, never their skeleton.
  const [handedStats] = useState(() => keptOverviewJson(OVERVIEW_READS.statistics));
  const handed = useRef(handedStats);
  const [stats, setStats] = useState(handedStats);
  const [statsLoading, setStatsLoading] = useState(!handedStats);
  const [routes, setRoutes] = useState([]);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setMounted(true), 40);
    return () => clearTimeout(timer);
  }, []);
  // The entrance plays once: an overview kept behind another tab and shown again (display: none restarts an
  // animation) stands as it was left, each box keeping its end state, the transform that gives it its stacking context.
  const [entered, setEntered] = useState(0);
  const entrance = (delay) => (entered >= ENTRANCE_BOXES ? { transform: "translateY(0)" } : { animation: `${fadeUp} 0.3s ease-out ${delay}s both` });

  useEffect(() => {
    if (handed.current) {
      handed.current = null;
      dropOverview(OVERVIEW_READS.statistics);
      return undefined;
    }
    let cancelled = false;
    const load = async () => {
      setStatsLoading(true);
      try {
        const res = await fetchWithSession(`${API_BASE_URL}/statistics`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!cancelled && data) setStats(data);
      } catch (err) {
        console.error("HomeDashboard: statistics fetch failed", err);
      } finally {
        if (!cancelled) setStatsLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [dataVersion]);

  // The agency is kept on each route to open it in its timetable.
  const agencyIds = useMemo(() => (Array.isArray(agencies) ? agencies.map(agencyKeyOf) : []), [agencies]);
  const agencyKey = agencyIds.join("|");
  useEffect(() => {
    if (!agencyIds.length) return undefined;
    let cancelled = false;
    Promise.all(
      agencyIds.map((id) =>
        fetchWithSession(`${API_BASE_URL}/routes/${encodeURIComponent(id)}`)
          .then((r) => (r.ok ? r.json() : []))
          .then((list) => (Array.isArray(list) ? list.map((route) => ({ ...route, agencyKey: id })) : []))
          .catch(() => []),
      ),
    ).then((lists) => {
      if (!cancelled) setRoutes(sortRoutesByPublisherOrder(lists.flat()));
    });
    return () => {
      cancelled = true;
    };
    // agencyKey stands for agencyIds, a new array on each render of the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agencyKey, dataVersion]);

  const calendarCoverage = useMemo(() => {
    if (!stats?.calendarPeriod) return null;
    const { startDate, endDate } = stats.calendarPeriod;
    if (!startDate || !endDate) return null;
    return { from: formatDate(startDate, language), to: formatDate(endDate, language) };
  }, [stats, language]);

  // Number and unit apart: the strip writes the unit smaller.
  const calendarShort = useMemo(() => {
    if (!stats?.calendarPeriod) return null;
    const { startDate, endDate } = stats.calendarPeriod;
    if (!startDate || !endDate) return null;
    const days = Math.max(1, Math.round((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000));
    if (days < 60) return { n: String(days), unit: t("home.days") };
    const months = Math.round(days / 30);
    if (months < 18) return { n: String(months), unit: t("home.months") };
    return {
      n: (days / 365).toFixed(1).replace(".0", ""),
      unit: t("home.years"),
    };
  }, [stats, t]);

  const importAdjustmentsTotal = useMemo(() => Object.values(importAdjustments || {}).reduce((acc, n) => acc + (Number(n) || 0), 0), [importAdjustments]);
  const aside = useAsideSummary(validationReport);
  // The report opens on what was clicked: a rule, or the Diagnostic.
  const toReport = useCallback(
    (ruleCode, tab) => {
      askReportOn({ rule: ruleCode || null, tab: tab || null });
      if (onNavigateToValidation) onNavigateToValidation(ruleCode);
    },
    [onNavigateToValidation],
  );
  const openLine = useCallback((route) => {
    setHoveredLine(null);
    window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { target: "schedule", routeId: route.route_id, agencyId: route.agencyKey } }));
  }, []);
  const name = stats?.agencyNames?.[0] || null;

  // The list shown in place of the map, named by the address so that Back returns to the map.
  const listKind = kindOfSlug(useSearchParam(LIST_PARAM));
  const navigate = useNavigate();
  // A list opens on its own view, narrowed to a line, an agency or a service when it comes from one.
  const showList = (kind, narrow = {}) => {
    const params = new URLSearchParams(window.location.search);
    LIST_PARAMS.forEach((name) => params.delete(name));
    if (kind) params.set(LIST_PARAM, KIND_SLUGS[kind]);
    if (kind && narrow.route) params.set(VIEW_PARAMS.route, narrow.route);
    if (kind && narrow.agency != null) params.set(VIEW_PARAMS.agency, narrow.agency);
    if (kind && narrow.service) params.set(VIEW_PARAMS.service, narrow.service);
    const search = params.toString();
    navigate(`${window.location.pathname}${search ? `?${search}` : ""}`);
  };
  const toMap = () => showList(null);

  const figures = [
    {
      key: "routes",
      label: countWords(t, "home.routes", stats?.totalRoutes),
      value: stats?.totalRoutes,
      icon: RouteOutlinedIcon,
    },
    {
      key: "stops",
      label: countWords(t, "home.stops", stats?.totalStops),
      value: stats?.totalStops,
      icon: PlaceOutlinedIcon,
    },
    {
      key: "trips",
      label: countWords(t, "home.trips", stats?.totalTrips),
      value: stats?.totalTrips,
      icon: DirectionsBusOutlinedIcon,
    },
    {
      key: "shapes",
      label: countWords(t, "home.shapes", stats?.totalShapes),
      value: stats?.totalShapes,
      icon: PolylineOutlinedIcon,
    },
    {
      key: "services",
      label: countWords(t, "home.services", stats?.totalServices),
      value: stats?.totalServices,
      icon: CalendarMonthOutlinedIcon,
    },
    {
      key: "agencies",
      label: countWords(t, "home.agencies", stats?.totalAgencies),
      value: stats?.totalAgencies,
      icon: ApartmentOutlinedIcon,
    },
  ];
  const periodLength = calendarShort && typeof calendarShort === "object" ? `${calendarShort.n} ${calendarShort.unit}` : calendarShort || null;
  // What a draft does to the figures counted row by row (one row, one line, stop, trip or operator), and every table it
  // writes: « Après » says the gap, « Avant » where the figure goes.
  const marks = useChangeMarks();
  const markAfter = marks?.side === "after";
  const markTone = markAfter ? theme.palette.success.main : theme.palette.error.main;
  const FIGURE_TABLE = { routes: "routes", stops: "stops", trips: "trips", agencies: "agency" };
  const deltaOf = (key, value) => {
    const c = marks?.summary?.tables?.[FIGURE_TABLE[key]];
    const d = c ? (c.inserted || 0) - (c.deleted || 0) : 0;
    if (!d || value == null || typeof value === "object") return null;
    return markAfter ? `${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString(language)}` : `→ ${(Number(value) + d).toLocaleString(language)}`;
  };
  const changedTables = marks
    ? [
        ...Object.entries(marks.summary?.tables || {})
          .filter(([, c]) => c.inserted + c.deleted + c.updated > 0)
          .map(([table, c]) => ({ key: table, name: `${table}.txt`, ...c })),
        ...Object.entries(marks.summary?.fields || {}).map(([field, n]) => ({ key: field, name: `${field.split(".")[0]}.txt · ${field.split(".")[1]}`, inserted: 0, deleted: 0, updated: n, field: true })),
      ]
    : [];

  return (
    <Fade in={mounted} timeout={250}>
      <Box
        onAnimationEnd={(event) => {
          if (event.animationName === fadeUp.name) setEntered((n) => n + 1);
        }}
        sx={{
          backgroundColor: theme.palette.background.default,
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          overflowY: fit ? "hidden" : "auto",
        }}
      >
        <Box
          data-testid="dashboard"
          data-layout={fit ? "fit" : "flow"}
          sx={{
            width: "100%",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
            ...(fit ? { flex: 1, minHeight: 0 } : {}),
          }}
        >
          {/* ─── FIGURES ─── */}
          <Box
            component="section"
            aria-label={t("home.inventoryTitle")}
            data-testid="dashboard-inventory"
            sx={{
              ...paperSx(theme),
              borderBottom: hairline(theme),
              flexShrink: 0,
              display: "grid",
              gridTemplateColumns: {
                xs: "repeat(2, minmax(0, 1fr))",
                sm: "repeat(3, minmax(0, 1fr))",
                md: "minmax(0, 1.6fr) repeat(6, minmax(0, 1fr))",
              },
              "& > *": { px: { xs: 2, md: 2, xl: 3 }, py: 1.25, minWidth: 0 },
              "& > * + *": {
                borderLeft: { md: `1px solid ${theme.palette.divider}` },
              },
              ...entrance(0.05),
            }}
          >
            <Box data-testid="dashboard-identity" sx={{ display: "flex", flexDirection: "column", justifyContent: "center", gridColumn: { xs: "1 / -1", md: "auto" } }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0 }}>
                {listKind && (
                  <Tooltip title={t("inventory.backToMap")}>
                    <IconButton size="small" aria-label={t("inventory.backToMap")} data-testid="inventory-back" onClick={() => showList(null)} sx={{ ml: -0.75, width: 30, height: 30 }}>
                      <ArrowBackRoundedIcon sx={{ fontSize: 19 }} />
                    </IconButton>
                  </Tooltip>
                )}
                <Typography component="h1" noWrap title={name || undefined} sx={{ minWidth: 0, fontSize: { xs: "1.2rem", md: "1.35rem" }, fontWeight: 750, letterSpacing: "-0.02em", lineHeight: 1.2 }}>
                  {name || t("home.heroTitle")}
                </Typography>
              </Box>
              {calendarCoverage && (
                <Typography
                  data-testid="dashboard-period"
                  noWrap
                  sx={{ display: "flex", alignItems: "center", gap: 0.6, mt: 0.25, fontSize: "0.76rem", color: "text.secondary" }}
                >
                  <EventIcon sx={{ fontSize: 14 }} />
                  <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {calendarCoverage.from} → {calendarCoverage.to}
                    {periodLength ? ` · ${periodLength}` : ""}
                  </Box>
                </Typography>
              )}
            </Box>
            {figures.map(({ icon: Icon, ...f }) => {
              const on = listKind === f.key;
              return (
              <Tooltip key={f.key} title={on ? t("inventory.backToMap") : t("inventory.open", { what: f.label })} placement="bottom" enterDelay={500}>
              <ButtonBase
                data-testid={`dashboard-figure-${f.key}`}
                aria-pressed={on}
                aria-label={`${f.value != null ? Number(f.value).toLocaleString(language) : ""} ${f.label}${deltaOf(f.key, f.value) ? ` (${deltaOf(f.key, f.value)})` : ""}`.trim()}
                onClick={() => showList(on ? null : f.key)}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-start",
                  textAlign: "left",
                  gap: 1.5,
                  position: "relative",
                  transition: "background-color 120ms",
                  backgroundColor: on ? alpha(theme.palette.primary.main, theme.palette.mode === "dark" ? 0.14 : 0.06) : "transparent",
                  "&::after": {
                    content: '""',
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: 2,
                    backgroundColor: theme.palette.primary.main,
                    transform: on ? "scaleX(1)" : "scaleX(0)",
                    transition: "transform 160ms ease-out",
                  },
                  "&:hover": { backgroundColor: on ? alpha(theme.palette.primary.main, theme.palette.mode === "dark" ? 0.18 : 0.09) : theme.palette.action.hover },
                  "&:hover .figure-open": on ? {} : { opacity: 1, transform: "translateX(0)" },
                  "&.Mui-focusVisible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: -2 },
                }}
              >
                <Box
                  aria-hidden
                  sx={{
                    width: 36,
                    height: 36,
                    flexShrink: 0,
                    borderRadius: "10px",
                    display: { xs: "none", lg: "flex" },
                    alignItems: "center",
                    justifyContent: "center",
                    color: theme.palette.primary.main,
                    backgroundColor: alpha(theme.palette.primary.main, theme.palette.mode === "dark" ? 0.18 : 0.08),
                  }}
                >
                  <Icon sx={{ fontSize: 19 }} />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  {statsLoading && !stats ? (
                    <Skeleton width="55%" height={30} />
                  ) : (
                    <Typography
                      noWrap
                      sx={{
                        fontSize: "1.45rem",
                        fontWeight: 700,
                        letterSpacing: "-0.02em",
                        lineHeight: 1.2,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {f.value && typeof f.value === "object" ? (
                        <>
                          {f.value.n}{" "}
                          <Box
                            component="span"
                            sx={{
                              fontSize: "0.85rem",
                              fontWeight: 600,
                              letterSpacing: 0,
                            }}
                          >
                            {f.value.unit}
                          </Box>
                        </>
                      ) : f.value != null ? (
                        <>
                          {Number(f.value).toLocaleString(language)}
                          {deltaOf(f.key, f.value) && (
                            <Box component="span" data-testid={`dashboard-figure-delta-${f.key}`} sx={{ ml: 0.75, fontSize: "0.8rem", fontWeight: 700, letterSpacing: 0, color: markTone }}>
                              {deltaOf(f.key, f.value)}
                            </Box>
                          )}
                        </>
                      ) : (
                        "—"
                      )}
                    </Typography>
                  )}
                  <Typography
                    noWrap
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.5,
                      fontSize: "0.76rem",
                      color: on ? "primary.main" : "text.secondary",
                      fontWeight: on ? 650 : 400,
                      mt: 0.25,
                    }}
                  >
                    {f.label}
                    <ArrowForwardIcon className="figure-open" aria-hidden sx={{ fontSize: 13, opacity: on ? 1 : 0, transform: on ? "rotate(90deg)" : "translateX(-3px)", transition: "opacity 120ms, transform 120ms" }} />
                  </Typography>
                </Box>
              </ButtonBase>
              </Tooltip>
              );
            })}
          </Box>

          {changedTables.length > 0 && !listKind && (
            <Box data-testid="dashboard-changes" data-side={marks.side} sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 0.75, px: 2, py: 0.75, borderBottom: `1px solid ${theme.palette.divider}` }}>
              <Typography component="span" sx={{ fontSize: "0.76rem", fontWeight: 700, color: "text.secondary", mr: 0.5 }}>
                {t("lens.tables.title")}
              </Typography>
              {changedTables.map((c) => (
                <Tooltip key={c.key} title={c.field ? countWords(t, "lens.tables.values", c.updated) : t("lens.tables.rows", { added: c.inserted, removed: c.deleted, changed: c.updated })} placement="bottom">
                  <Box component="span" tabIndex={0} data-testid="dashboard-changes-table" data-table={c.key} sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, height: 24, px: 1, borderRadius: 99, fontSize: "0.74rem", border: `1px solid ${theme.palette.divider}`, borderLeft: `3px solid ${markTone}`, backgroundColor: theme.palette.background.paper, fontVariantNumeric: "tabular-nums" }}>
                    <Box component="span" sx={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "0.72rem" }}>{c.name}</Box>
                    {[c.inserted ? `+${c.inserted.toLocaleString(language)}` : null, c.deleted ? `−${c.deleted.toLocaleString(language)}` : null, c.updated ? `~${c.updated.toLocaleString(language)}` : null].filter(Boolean).join(" ")}
                  </Box>
                </Tooltip>
              ))}
            </Box>
          )}

          {listKind && (
            <Box data-testid="dashboard-list" sx={{ display: "flex", flexDirection: "column", ...(fit ? { flex: 1, minHeight: 0 } : { height: "75vh" }) }}>
              <Suspense fallback={<Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}><CircularProgress size={24} /></Box>}>
                <InventoryView key={listKind} kind={listKind} onKind={showList} agencies={agencies} hasReport={Boolean(validationReport)} onReport={toReport} onShowOnMap={toMap} />
              </Suspense>
            </Box>
          )}

          {/* ─── BODY: the map and the side panel ─── */}
          <Box
            sx={{
              display: listKind ? "none" : { xs: "flex", md: "grid" },
              flexDirection: "column",
              gridTemplateColumns: {
                md: "minmax(0, 1fr) clamp(340px, 27vw, 420px)",
              },
              gridTemplateRows: { md: "minmax(0, 1fr)" },
              ...(fit ? { flex: 1, minHeight: 0 } : {}),
            }}
          >
            <Box
              data-testid="dashboard-side"
              sx={{
                ...paperSx(theme),
                borderLeft: { md: hairline(theme) },
                borderTop: { xs: hairline(theme), md: "none" },
                gridColumn: { md: 2 },
                gridRow: { md: 1 },
                display: "flex",
                flexDirection: "column",
                minHeight: 0,
                overflowY: "auto",
                "& > * + *": {
                  borderTop: `1px solid ${theme.palette.divider}`,
                },
                ...entrance(0.1),
              }}
            >
              <ValidationSection report={validationReport} validation={validation} importAdjustmentsTotal={importAdjustmentsTotal} asideTotal={aside.total} asideDuplicates={aside.duplicates} onReport={toReport} sx={fit ? { flex: "0 1 auto", minHeight: "auto" } : {}}>
                <Box
                  data-testid="dashboard-audit"
                  sx={{
                    mt: 0.5,
                    pt: 1.25,
                    borderTop: hairline(theme),
                    display: "flex",
                    flexDirection: "column",
                    minHeight: 0,
                    ...(fit ? { flex: "0 1 auto", minHeight: 88 } : {}),
                  }}
                >
                  <QualityAuditPanel compact dense nested bounded={fit} maxItems={fit ? null : 4} repairAll={false} onSeeAll={() => toReport(null, "diagnostic")} />
                </Box>
              </ValidationSection>
              {routes.length > 0 && <LinesSection routes={routes} onOpen={openLine} />}
            </Box>

            <Paper
              elevation={0}
              component="section"
              aria-label={t("home.map.title")}
              data-testid="dashboard-map"
              sx={{
                ...paperSx(theme),
                borderRadius: 0,
                gridColumn: { md: 1 },
                gridRow: { md: 1 },
                position: "relative",
                overflow: "hidden",
                ...(fit ? { minHeight: 220 } : { height: { xs: 340, md: 440 } }),
                ...entrance(0.1),
              }}
            >
              <Box
                sx={{
                  position: "absolute",
                  inset: 0,
                  "& .leaflet-container": {
                    background: "transparent",
                  },
                }}
              >
                {stats || !statsLoading ? (
                  <ShapesMap height="100%" refit followPanel />
                ) : (
                  <Box
                    sx={{
                      height: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <CircularProgress size={26} />
                  </Box>
                )}
              </Box>
              <Typography
                sx={{
                  position: "absolute",
                  top: 12,
                  // Beside the zoom buttons, which hold the corner.
                  left: 56,
                  zIndex: 500,
                  px: 1.25,
                  py: 0.5,
                  borderRadius: "8px",
                  fontSize: "0.76rem",
                  fontWeight: 700,
                  pointerEvents: "none",
                  backgroundColor: alpha(theme.palette.background.paper, 0.92),
                  border: `1px solid ${theme.palette.divider}`,
                }}
              >
                {t("home.map.title")}
              </Typography>
            </Paper>
          </Box>
        </Box>
      </Box>
    </Fade>
  );
}

export default HomeDashboard;
