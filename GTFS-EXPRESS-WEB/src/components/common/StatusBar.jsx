/**
 * The one bar that tells the state of the work (a `<footer>`, the contentinfo landmark): mode · saving · stop times
 * still loading behind a large network (utils/timetablesLoading) · validation ·
 * deliver · session, each a labelled button leading to where one acts on it. It is NOT a live region: a region holding
 * focusable widgets is re-announced on every change and breaks the `status` content model (RGAA 7.1 / 11). Changes are
 * announced by a separate hidden `status-live` element, one sentence per change, emptied after five seconds, silent at
 * rest and on the first render. A validation still running is not announced until it settles.
 */

import React, { useEffect, useRef, useState } from "react";
import { Box, Button, CircularProgress, IconButton, Tooltip } from "@mui/material";
import CalendarViewWeekOutlinedIcon from "@mui/icons-material/CalendarViewWeekOutlined";
import { WorkStatePill } from "../Header/BarParts";
import { useLanguage } from "../../contexts/LanguageContext";
import { figureWords } from "../../utils/countWords";
import { formatClockTime } from "../../utils/formatDate";
import { percentOf, useTimetablesLoading } from "../../utils/timetablesLoading";
import { useElapsedSince } from "./useElapsed";

export const LIVE_CLEAR_MS = 5000;

// Visually hidden but read by assistive technologies (the classic clip).
export const visuallyHidden = { position: "absolute", width: "1px", height: "1px", padding: 0, margin: "-1px", overflow: "hidden", clip: "rect(0 0 0 0)", clipPath: "inset(50%)", whiteSpace: "nowrap", border: 0 };

const caseButton = { textTransform: "none", fontWeight: 600, fontSize: "0.78rem", minWidth: 0, px: 1, py: 0.25, lineHeight: 1.4, whiteSpace: "nowrap", color: "text.primary" };
const caseText = { display: "inline-flex", alignItems: "center", gap: 0.5, fontSize: "0.78rem", px: 1, py: 0.25, whiteSpace: "nowrap" };

/** A count in the interface's language. */
const formatCount = (n, language) => {
  try {
    return new Intl.NumberFormat(language || undefined).format(n ?? 0);
  } catch {
    return String(n ?? 0);
  }
};

/** A sentence with an empty "{time}" slot loses its brackets: "0 erreur · 2 avert. ()" reads "0 erreur · 2 avert.". */
const withoutEmptyTime = (text) => String(text).replace(/\s*[(（]\s*[)）]/g, "").trim();

/** The words of the validation case, e.g. "0 erreur · 2 avert. (14:20)". */
export function validationText(validation, t, language) {
  if (!validation) return null;
  const counted = (key, n) => figureWords(t, key, n ?? 0, { count: formatCount(n, language) });
  const counts = () => ({ errors: counted("status.validation.errors", validation.errors), warnings: counted("status.validation.warnings", validation.warnings) });
  switch (validation.state) {
    case "running":
      return t("status.validation.running", { seconds: validation.seconds ?? 0 });
    case "ok": {
      const time = formatClockTime(validation.at, language);
      const text = t("status.validation.ok", { ...counts(), time });
      return time ? text : withoutEmptyTime(text);
    }
    case "incomplete":
      return t("status.validation.incomplete", counts());
    case "stale":
      return t("status.validation.stale");
    case "unavailable":
      return t("status.validation.unavailable");
    default:
      return t("status.validation.none");
  }
}

/**
 * The validation case. `vouched` (an act's own validator run on the network as it now is, such as a commit) stands
 * over a run reading the report again and over an older report, until a report read after it says the same network in
 * full.
 */
export function validationCaseOf({ running = false, summary = null, stale = false, at = null, unavailable = false, vouched = null } = {}) {
  const time = (v) => (v ? new Date(v).getTime() : NaN);
  const reportAfter = Boolean(summary?.validated) && !stale && time(at) >= time(vouched?.at);
  if (vouched && !reportAfter) return { state: "ok", errors: vouched.errors, warnings: vouched.warnings, at: vouched.at || null };
  if (running) return { state: "running" };
  if (summary?.validated) return { state: stale ? "stale" : summary.incomplete ? "incomplete" : "ok", errors: summary.errors, warnings: summary.warnings, at };
  return { state: unavailable ? "unavailable" : "none" };
}

/** The version case's words ("v1 appliquée", "v1 appliquée · livrée" once marked delivered); null without a version. */
export function versionWordsOf(version, t) {
  if (!version) return null;
  if (version.kind === "reference") return t("step.status.reference");
  const head = t(version.kind === "applied" ? "version.applied" : version.kind === "snapshot" ? "home.project.snapshot" : version.kind === "delivered" ? "version.delivered" : "home.project.snapshot", { n: version.n });
  return (version.delivered_at || version.delivered) && version.kind !== "delivered" ? `${head} · ${t("version.deliveredMark")}` : head;
}

/**
 * How many edits the saving case calls « non livrées »: the undo depth outside a project; none in a project whose
 * working copy the server binds to its versions (the version case then says the retouches no version holds yet).
 */
export function undeliveredEditsOf({ pendingEdits = 0, unfrozenEdits = null, inProject = false } = {}) {
  return inProject && Number.isFinite(unfrozenEdits) ? 0 : Number(pendingEdits) || 0;
}

/**
 * The live region's text: one sentence when one of `phrases` changes to a
 * new, non-empty value (several at once are joined), emptied after
 * LIVE_CLEAR_MS. The first render only records the values.
 */
// `quietOnArrival`: phrases said when they change, never when they appear: « Enregistré » arriving with the project
// would cover the sentence that matters, « Mode : Édition ».
export function useLiveAnnouncement(phrases, { quietOnArrival = [] } = {}) {
  const [message, setMessage] = useState("");
  const previous = useRef(null);
  const timer = useRef(null);
  const signature = JSON.stringify(phrases);
  useEffect(() => {
    const current = JSON.parse(signature);
    const before = previous.current;
    previous.current = current;
    if (!before) return;
    const changed = Object.keys(current)
      .filter((key) => current[key] && current[key] !== before[key] && !(quietOnArrival.includes(key) && !before[key]))
      .map((key) => current[key]);
    if (!changed.length) return;
    setMessage(changed.join(". "));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), LIVE_CLEAR_MS);
    // The phrases lead (`quietOnArrival` is a constant list of their keys).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return message;
}

/** One case: a labelled button when it leads somewhere, plain text otherwise. */
// A long name (a network, a scenario) is cut with an ellipsis and said whole on hover: the bar stays one line.
const Clip = ({ children }) => (
  <Box component="span" title={typeof children === "string" ? children : undefined} sx={{ display: "inline-block", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", verticalAlign: "bottom" }}>
    {children}
  </Box>
);

function Case({ testid, label, onClick, color, title, sx = null }) {
  if (!label) return null;
  if (onClick) {
    const button = (
      <Button size="small" variant="text" onClick={onClick} data-testid={testid} sx={{ ...caseButton, ...(color ? { color } : {}), ...(sx || {}) }}>
        <Clip>{label}</Clip>
      </Button>
    );
    return title ? <Tooltip title={title}>{button}</Tooltip> : button;
  }
  return (
    <Box component="span" data-testid={testid} sx={{ ...caseText, ...(color ? { color } : {}), ...(sx || {}) }}>
      <Clip>{label}</Clip>
    </Box>
  );
}

/** The saving case's words for a project kept by the server (null when there is nothing to say). */
export const projectSaveText = (save, t, language) => {
  if (!save) return null;
  if (save.state === "conflict") return t("status.conflict");
  if (save.state === "offline") return t("status.offline");
  // Refused by the server (the quota, its size, the workspace off): never "offline" — the step says why, with its action.
  if (save.state === "local") return t("status.local");
  if (save.state === "saving") return t("status.saving");
  if (save.state === "saved" && save.at) return t("status.saved", { time: formatClockTime(save.at, language) }).trim();
  return null;
};

export default function StatusBar({ network = null, mode = null, modeControls = null, work = null, pendingEdits = 0, savedAt = null, onOpenJournal, validation = null, onOpenValidation, days = null, deliver = null, projectSave = null, session = null }) {
  const { t, language } = useLanguage();
  // A large network is read before its stop times are in: the screens that need them complete once they are.
  const timetables = useTimetablesLoading();
  const timetablesPercent = percentOf(timetables);
  const seconds = useElapsedSince(validation?.state === "running" ? validation.since : null);
  const validationWords = validationText(validation && { ...validation, seconds }, t, language);
  const validationLabel = validationWords ? t("status.live.validation", { state: validationWords }) : null;
  const modeLabel = mode ? t(mode === "edit" ? "status.mode.edit" : "status.mode.read") : null;
  // In edit mode the saving case is always there and leads to the journal.
  const editSaved = mode !== "edit" ? null : pendingEdits > 0 ? t("status.unsaved", { count: formatCount(pendingEdits, language) }) : t("status.saved", { time: formatClockTime(savedAt, language) }).trim();
  const projectSaved = projectSaveText(projectSave, t, language);
  // A write the server does not have outranks everything; then the edits not delivered; then "Enregistré".
  const savedLabel = projectSave && ["conflict", "offline", "local", "saving"].includes(projectSave.state) ? projectSaved : editSaved || projectSaved;
  const saveState = projectSave?.state || (mode === "edit" ? "saved" : null);

  const live = useLiveAnnouncement({
    network: network ? t("status.network", { name: network.name }) : null,
    mode: modeLabel ? t("status.live.mode", { mode: modeLabel }) : null,
    // A running validation changes every second: only its outcome is said.
    validation: validation && validation.state !== "running" ? validationLabel : null,
    // The project's saving: said when it is saved or when it is not (never "saving…", which changes all the time).
    saved: projectSave && projectSave.state !== "saving" ? projectSaved : null,
    // Said once when the warning appears, not at every minute it counts down.
    session: session ? t("status.session.soon") : null,
    // Said when the stop times start loading behind the network, never at each per cent.
    timetables: timetables ? t("status.timetables.loading") : null,
  }, { quietOnArrival: ["saved"] });

  const validationColor = (validation?.state === "ok" || validation?.state === "incomplete") && validation.errors > 0 ? "error.main" : validation?.state === "unavailable" || validation?.state === "incomplete" ? "warning.dark" : undefined;

  return (
    <>
      <Box
        component="footer"
        data-testid="status-bar"
        aria-label={t("status.bar.label")}
        sx={(theme) => ({
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 0.5,
          rowGap: 0.25,
          px: 1.5,
          py: 0.5,
          minHeight: 36,
          borderTop: `1px solid ${theme.palette.divider}`,
          backgroundColor: theme.palette.mode === "dark" ? "#1e1e1e" : "#ffffff",
          flexShrink: 0,
          "& > *:not(:last-child)": { borderInlineEnd: `1px solid ${theme.palette.divider}`, pr: 0.5 },
        })}
      >
        {mode && (
          <Box component="span" data-testid="status-mode" data-mode={mode} role="group" aria-label={modeLabel} sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, flexWrap: "wrap" }}>
            <Box component="span" sx={{ ...caseText, fontWeight: 700, color: mode === "edit" ? "success.main" : "text.secondary" }}>
              {modeLabel}
            </Box>
            {work?.state && <WorkStatePill state={work.state} onOpen={work.onOpen || null} />}
            {work?.state && work.download}
            {modeControls}
          </Box>
        )}
        {!mode && work?.state && (
          <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, px: 0.5 }}>
            <WorkStatePill state={work.state} onOpen={work.onOpen || null} />
            {work.download}
          </Box>
        )}
        {savedLabel && (
          <Box component="span" data-save-state={saveState || ""} sx={{ display: "inline-flex" }}>
            <Case testid="status-saved" label={savedLabel} onClick={onOpenJournal} color={projectSave?.state === "conflict" || projectSave?.state === "offline" || projectSave?.state === "local" ? "warning.dark" : undefined} />
          </Box>
        )}
        {timetables && (
          <Box component="span" data-testid="status-timetables" data-percent={timetablesPercent ?? ""} sx={{ display: "inline-flex", alignItems: "center", gap: 0.75, ...caseText }}>
            <CircularProgress size={11} thickness={6} color="inherit" />
            {timetablesPercent === null ? t("status.timetables.loading") : t("status.timetables.loadingPercent", { percent: timetablesPercent })}
          </Box>
        )}
        {validationLabel && (
          <Box component="span" data-testid="status-validation" data-state={validation.state} sx={{ display: "inline-flex" }}>
            {onOpenValidation ? (
              <Button size="small" variant="text" onClick={onOpenValidation} data-testid="validation-report-badge" sx={{ ...caseButton, ...(validationColor ? { color: validationColor } : {}) }}>
                {validationLabel}
              </Button>
            ) : (
              <Box component="span" sx={{ ...caseText, ...(validationColor ? { color: validationColor } : {}) }}>
                {validationLabel}
              </Box>
            )}
          </Box>
        )}
        {days && (
          <Box component="span" data-testid="status-days" sx={{ display: "inline-flex", alignItems: "center" }}>
            <Tooltip title={t(days.hidden ? "days.show" : "days.hide")}>
              <IconButton size="small" onClick={days.onToggle} aria-label={t(days.hidden ? "days.show" : "days.hide")} aria-pressed={!days.hidden} data-testid="status-days-toggle" sx={{ p: 0.25, borderRadius: 1, color: days.hidden ? "text.disabled" : "primary.main" }}>
                <CalendarViewWeekOutlinedIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          </Box>
        )}
        {deliver && (
          <Box component="span" data-testid="status-deliver" sx={{ display: "inline-flex" }}>
            {deliver}
          </Box>
        )}
        {session && (
          <Box component="span" data-testid="status-session" data-minutes={session.minutes} sx={{ display: "inline-flex", alignItems: "center", gap: 0.25 }}>
            <Box component="span" data-testid="session-expiry" sx={{ ...caseText, color: "warning.dark", fontWeight: 700 }}>
              {t("status.session.expiring", { minutes: formatCount(session.minutes, language) })}
            </Box>
            {session.onExtend && (
              <Button size="small" variant="outlined" color="warning" onClick={session.onExtend} data-testid="status-session-extend" sx={{ ...caseButton, color: "warning.dark" }}>
                {t("status.session.extend")}
              </Button>
            )}
          </Box>
        )}
      </Box>
      <Box data-testid="status-live" className="visually-hidden" aria-live="polite" aria-atomic="true" sx={visuallyHidden}>
        {live}
      </Box>
    </>
  );
}
