import React from "react";
import { Box, CircularProgress, useTheme } from "@mui/material";
import UpdateRoundedIcon from "@mui/icons-material/UpdateRounded";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import ReportGmailerrorredRoundedIcon from "@mui/icons-material/ReportGmailerrorredRounded";
import ReplayRoundedIcon from "@mui/icons-material/ReplayRounded";
import TaskAltIcon from "@mui/icons-material/TaskAlt";
import TranslateRoundedIcon from "@mui/icons-material/TranslateRounded";
import ContentCutRoundedIcon from "@mui/icons-material/ContentCutRounded";
import MemoryRoundedIcon from "@mui/icons-material/MemoryRounded";
import ViewColumnOutlinedIcon from "@mui/icons-material/ViewColumnOutlined";
import { useLanguage } from "../../contexts/LanguageContext";
import { countWords } from "../../utils/countWords";
import { doorRepairsOf, encodingFallbacksOf } from "../../utils/importNotes";
import { getSessionId } from "../../utils/sessionManager";
import AutoFixedBanner from "./AutoFixedBanner";
import { Notice, NoticeAct } from "./Notice";

/**
 * What the report must say before its findings, one line each: a report older than the last edits, rows the import
 * kept aside, checks the validator could not run, a report its second pass completed (`secondPass`, the report's
 * `second_pass`: the values set aside, the rows left out), the columns the working copy's files hold without a name,
 * kept with their values (`namelessColumns`, by file, whatever the report's state; what the validator did of them only
 * for a file its second pass names, `unnamed_columns`), findings the import already settled, rows it loaded without
 * their empty cells past the header (`importSettled`, the report's `import_settled`), files it read as
 * Windows-1252, UTF-8 files of which it read a few bytes so, the files the door rewrote on the person's ask, and corrections the server could not prepare for want of
 * memory (`correctionsOutOfMemory`) or could not be asked for (`correctionsUnavailable`, with its way to ask again):
 * the report then stands without them.
 */
export default function ReportNotices({ stale = false, checking = false, onRevalidate, asideTotal = 0, onShowAside = null, incomplete = null, crashedChecks = [], secondPass = null, importSettled = null, autoFixedFindings = [], importAdjustmentsTotal = 0, correctionsOutOfMemory = false, correctionsUnavailable = false, onRetryCorrections = null, namelessColumns = null }) {
  const theme = useTheme();
  const { t } = useLanguage();
  const warning = theme.palette.severities.warning.main;
  const info = theme.palette.severities.info.main;
  const notUtf8 = encodingFallbacksOf(getSessionId());
  const reread = notUtf8.filter((f) => !f.strays);
  const strays = notUtf8.filter((f) => f.strays);
  const doorRepaired = doorRepairsOf(getSessionId()).flatMap((r) => [
    r.causes.includes("encoding") ? t("validation.doorRepaired.encoding", { file: r.file }) : null,
    r.causes.includes("blank") ? t("validation.doorRepaired.blank", { file: r.file }) : null,
    r.causes.includes("semicolon") || r.causes.includes("tab") ? t("validation.doorRepaired.separator", { file: r.file }) : null,
    Number(r.decimals) > 0 ? countWords(t, "validation.doorRepaired.decimals", Number(r.decimals), { count: Number(r.decimals) }) : null,
    r.causes.includes("case") ? t("validation.doorRepaired.case", { file: r.file, columns: (r.columns || []).join(", ") }) : null,
    ...(r.renamed || []).map(([column, renamed]) => t("validation.doorRepaired.duplicate", { file: r.file, column, renamed })),
  ].filter(Boolean));
  const trimmedFiles = Object.entries(importSettled?.trailing_cells || {}).filter(([, n]) => Number(n) > 0);
  const trimmedRows = trimmedFiles.reduce((sum, [, n]) => sum + Number(n), 0);
  // Checks skipped for files the validator could not read name those files; checks that crashed name themselves.
  const unreadFiles = Array.isArray(incomplete?.files) ? incomplete.files : null;
  const blanked = Number(secondPass?.blanked) || 0;
  const rowsLeftOut = Number(secondPass?.rows_left_out) || 0;
  const emptyFiles = Array.isArray(secondPass?.omitted) ? secondPass.omitted : [];
  const setAside = [blanked > 0 ? countWords(t, "validation.secondPass", blanked) : null, rowsLeftOut > 0 ? countWords(t, "validation.secondPass.rows", rowsLeftOut) : null].filter(Boolean);
  const placesOf = (byFile) => Object.entries(byFile || {}).filter(([, places]) => Array.isArray(places) && places.length > 0);
  const lent = incomplete ? new Map() : new Map(placesOf(secondPass?.unnamed_columns));
  const nameless = placesOf(namelessColumns).map(([file, places]) =>
    [countWords(t, "validation.unnamedColumns", places.length, { file, places: places.join(", ") }), lent.has(file) ? countWords(t, "validation.unnamedColumns.checked", lent.get(file).length) : null].filter(Boolean).join(" "),
  );
  return (
    <>
      {stale && (
        <Notice
          tone={info}
          testId="validation-stale-banner"
          icon={checking ? <CircularProgress size={15} thickness={5} color="inherit" /> : <UpdateRoundedIcon />}
          action={!checking && onRevalidate ? <NoticeAct onClick={onRevalidate} testId="validation-stale-revalidate">{t("validation.revalidate.button")}</NoticeAct> : null}
        >
          {checking ? t("validation.stale.checking") : t("validation.stale.banner")}
        </Notice>
      )}
      {asideTotal > 0 && (
        <Notice
          tone={warning}
          testId="validation-aside-banner"
          icon={<Inventory2OutlinedIcon />}
          action={onShowAside ? <NoticeAct onClick={onShowAside} testId="validation-aside-show">{t("validation.aside.show")}</NoticeAct> : null}
        >
          {countWords(t, "validation.aside.banner", asideTotal, { count: asideTotal })}
        </Notice>
      )}
      {correctionsOutOfMemory && (
        <Notice tone={info} testId="validation-corrections-memory" icon={<MemoryRoundedIcon />}>
          {t("validation.corrections.memory")}
        </Notice>
      )}
      {correctionsUnavailable && (
        <Notice tone={warning} testId="validation-corrections-unavailable" icon={<MemoryRoundedIcon />} action={onRetryCorrections ? <NoticeAct onClick={onRetryCorrections} testId="validation-corrections-retry">{t("validation.corrections.retry")}</NoticeAct> : null}>
          {t("validation.corrections.unavailable")}
        </Notice>
      )}
      {incomplete && (
        <Notice tone={warning} testId="validation-incomplete-banner" icon={<ReportGmailerrorredRoundedIcon />} title={unreadFiles && Array.isArray(incomplete.validators) && incomplete.validators.length ? incomplete.validators.join(", ") : undefined}>
          <strong>{t("validation.incomplete.title")}</strong>{" "}
          {unreadFiles ? t("validation.incomplete.unread", { files: unreadFiles.join(", "), n: incomplete.total || 1 }) : t("validation.incomplete.body", { n: incomplete.total || 1 })}
          {!unreadFiles && crashedChecks.length > 0 && (
            <Box component="span" sx={{ display: "block", color: "text.secondary", fontSize: "0.75rem" }}>
              {t("validation.incomplete.checks", { checks: crashedChecks.join(", ") })}
            </Box>
          )}
        </Notice>
      )}
      {secondPass && !incomplete && (setAside.length > 0 || emptyFiles.length > 0) && (
        <Notice tone={info} testId="validation-second-pass" icon={<ReplayRoundedIcon />}>
          {setAside.length > 0 ? setAside.join(" ") : t("validation.secondPass.empty", { files: emptyFiles.join(", ") })}
        </Notice>
      )}
      {nameless.length > 0 && (
        <Notice tone={info} testId="validation-unnamed-columns" icon={<ViewColumnOutlinedIcon />}>
          {nameless.join(" ")}
        </Notice>
      )}
      {autoFixedFindings.length > 0 ? (
        <AutoFixedBanner findings={autoFixedFindings} />
      ) : importAdjustmentsTotal > 0 ? (
        <Notice tone={theme.palette.success.main} testId="validation-import-adjusted" icon={<TaskAltIcon />}>
          {t("validation.autoFixed.persist", { count: importAdjustmentsTotal })}
        </Notice>
      ) : null}
      {trimmedRows > 0 && (
        <Notice tone={info} testId="validation-import-settled" icon={<ContentCutRoundedIcon />}>
          {countWords(t, "validation.importSettled.trailingCells", trimmedRows, { count: trimmedRows, files: trimmedFiles.map(([file]) => file).join(", ") })}
        </Notice>
      )}
      {doorRepaired.length > 0 && (
        <Notice tone={theme.palette.success.main} testId="validation-door-repaired" icon={<TaskAltIcon />}>
          {t("validation.doorRepaired.lead", { items: doorRepaired.join("; ") })}
        </Notice>
      )}
      {reread.length > 0 && (
        <Notice tone={info} testId="validation-encoding-notice" icon={<TranslateRoundedIcon />}>
          {countWords(t, "validation.encoding.windows1252", reread.length, { files: reread.map((f) => f.fileName).join(", ") })}
        </Notice>
      )}
      {strays.length > 0 && (
        <Notice tone={info} testId="validation-encoding-strays" icon={<TranslateRoundedIcon />}>
          {strays.map((f) => countWords(t, "validation.encoding.strays", f.strays, { file: f.fileName })).join(" ")}
        </Notice>
      )}
    </>
  );
}
