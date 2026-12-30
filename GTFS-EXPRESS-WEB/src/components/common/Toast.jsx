import React, { useLayoutEffect, useRef, useState } from "react";
import { Snackbar, Fade, Box, Button, IconButton } from "@mui/material";
import { alpha, lighten, useTheme } from "@mui/material/styles";
import { keyframes } from "@mui/system";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { useLanguage } from "../../contexts/LanguageContext";

/**
 * Every toast of the app: a neutral surface that reads as a message, never as a button (the brand's blue is the
 * actions'), the severity said by its icon alone, an action drawn as a link.
 */

const ICONS = { success: CheckCircleRoundedIcon, info: InfoOutlinedIcon, warning: WarningAmberRoundedIcon, error: ErrorOutlineRoundedIcon };

// A short rise with the fade; the reduced-motion rule of the theme stills both.
const rise = keyframes`
  from { transform: translateY(8px); }
  to { transform: none; }
`;
const GAP_PX = 10;
const EDGE_PX = 16;

/** Just above the status bar where a screen has one (it wraps on a narrow window), else near the edge. */
export const bottomOffset = () => {
  if (typeof document === "undefined") return EDGE_PX;
  const bar = document.querySelector('[data-testid="status-bar"]');
  const top = bar?.getBoundingClientRect?.().top;
  const height = window.innerHeight;
  return Number.isFinite(top) && top > 0 && top < height ? Math.round(height - top + GAP_PX) : EDGE_PX;
};

export function toastColors(theme, severity) {
  const dark = theme.palette.mode === "dark";
  const surface = dark ? lighten(theme.palette.background.paper, 0.07) : theme.palette.text.primary;
  const text = dark ? theme.palette.text.primary : theme.palette.background.paper;
  const tone = { success: theme.palette.success, warning: theme.palette.warning, error: theme.palette.error }[severity];
  return {
    surface,
    text,
    border: dark ? alpha(theme.palette.common.white, 0.12) : "transparent",
    icon: tone ? (dark ? tone.main : tone.light) : alpha(text, 0.72),
    action: dark ? theme.palette.primary.main : theme.palette.primary.light,
  };
}

/**
 * `action`: { label, onClick, testid }, run once and the toast closed. `autoHideDuration` null keeps it until closed;
 * without `onClose` it has no close button (its owner closes it).
 * `closeLabel`: its name on a screen outside the interface's languages (the operator's console).
 */
export default function Toast({ closeLabel = null, ...toast }) {
  return closeLabel ? <Said {...toast} closeLabel={closeLabel} /> : <TranslatedToast {...toast} />;
}

function TranslatedToast(toast) {
  const { t } = useLanguage();
  return <Said {...toast} closeLabel={t("app.close")} />;
}

function Said({ open, message, severity: asked = "info", action: askedAction = null, onClose = null, autoHideDuration, testid, toastKey, ariaLive, closeLabel }) {
  const theme = useTheme();
  // What it said, kept while it fades out: its owner usually clears the message as it closes it.
  const kept = useRef(null);
  if (open) kept.current = { message, severity: asked, action: askedAction };
  const said = open || !kept.current ? { message, severity: asked, action: askedAction } : kept.current;
  const { severity, action } = said;
  const [bottom, setBottom] = useState(EDGE_PX);
  useLayoutEffect(() => {
    if (open) setBottom(bottomOffset());
  }, [open, toastKey]);
  const c = toastColors(theme, severity);
  const Icon = ICONS[severity] || ICONS.info;
  const hide = autoHideDuration === undefined ? (action ? 6000 : 4000) : autoHideDuration;
  const loud = severity === "error" || severity === "warning";
  return (
    <Snackbar
      key={toastKey}
      open={Boolean(open)}
      autoHideDuration={hide}
      onClose={(_, reason) => reason !== "clickaway" && onClose?.()}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      sx={{ bottom: { xs: bottom, sm: bottom } }}
      TransitionComponent={Fade}
      transitionDuration={{ enter: 200, exit: 150 }}
    >
      <Box
        role={loud ? "alert" : "status"}
        aria-live={ariaLive || (loud ? "assertive" : "polite")}
        data-testid={testid || "toast"}
        data-severity={severity}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1.25,
          minWidth: 280,
          maxWidth: 560,
          pl: 1.75,
          pr: onClose ? 0.75 : 1.75,
          py: 1,
          minHeight: 44,
          borderRadius: "10px",
          bgcolor: c.surface,
          color: c.text,
          border: `1px solid ${c.border}`,
          boxShadow: `0 10px 30px ${alpha(theme.palette.common.black, theme.palette.mode === "dark" ? 0.45 : 0.22)}`,
          animation: `${rise} 200ms cubic-bezier(0.2, 0, 0, 1)`,
        }}
      >
        <Icon aria-hidden sx={{ fontSize: 20, color: c.icon, flexShrink: 0 }} />
        <Box sx={{ flex: 1, minWidth: 0, fontSize: "0.875rem", fontWeight: 500, lineHeight: 1.45, py: 0.25 }}>{said.message}</Box>
        {action && (
          <Button
            size="small"
            onClick={() => {
              onClose?.();
              action.onClick();
            }}
            data-testid={action.testid}
            sx={{ flexShrink: 0, color: c.action, fontWeight: 600, textTransform: "none", minWidth: 0, px: 1, "&:hover": { bgcolor: alpha(c.text, 0.08) } }}
          >
            {action.label}
          </Button>
        )}
        {onClose && (
          <IconButton size="small" aria-label={closeLabel} onClick={onClose} sx={{ flexShrink: 0, color: alpha(c.text, 0.7), "&:hover": { color: c.text, bgcolor: alpha(c.text, 0.08) } }}>
            <CloseRoundedIcon sx={{ fontSize: 18 }} />
          </IconButton>
        )}
      </Box>
    </Snackbar>
  );
}
