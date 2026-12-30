import React, { createContext, useCallback, useContext, useId, useState } from "react";
import { Box, ButtonBase, Collapse, IconButton, Tooltip, Typography } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import { panelSurface } from "../common/ground";

/** The colour of what a panel shows (the line's, else its kind's): its head is tinted by it, its section icons drawn in it. */
export const PanelTone = createContext(null);
const useTone = () => {
  const theme = useTheme();
  return useContext(PanelTone) || theme.palette.primary.main;
};

const FOLDED_KEY = "gtfs:panel:folded";

const readFolded = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(FOLDED_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

/** Whether a section is folded, remembered per browser by its id across every panel. */
export function useFolded(id, initiallyFolded = false) {
  const [folded, setFolded] = useState(() => (id && id in readFolded() ? Boolean(readFolded()[id]) : initiallyFolded));
  const toggle = useCallback(() => {
    setFolded((prev) => {
      const next = !prev;
      if (id) {
        try {
          localStorage.setItem(FOLDED_KEY, JSON.stringify({ ...readFolded(), [id]: next }));
        } catch {
          /* private mode: the state still holds for this panel */
        }
      }
      return next;
    });
  }, [id]);
  return [folded, toggle];
}

/** A small icon action of a head or a section; `tone="danger"` turns red on hover. */
export function PanelAction({ title, onClick, icon: Icon, tone = null, testid, disabled = false }) {
  return (
    <Tooltip title={title} placement="bottom" disableInteractive>
      <span>
        <IconButton
          size="small"
          onClick={onClick}
          aria-label={title}
          data-testid={testid}
          disabled={disabled}
          sx={{
            width: 28,
            height: 28,
            borderRadius: 1.5,
            color: "text.secondary",
            "&:hover": tone === "danger" ? { color: "error.main", bgcolor: (th) => alpha(th.palette.error.main, 0.08) } : { color: "text.primary", bgcolor: "action.hover" },
          }}
        >
          <Icon sx={{ fontSize: 17 }} />
        </IconButton>
      </span>
    </Tooltip>
  );
}

/** One item of a head's meta line; the line puts a dot between items. */
export function MetaItem({ children, testid, onClick, title, mono = false, icon: Icon = null, tone = null }) {
  const body = (
    <>
      {Icon && <Icon sx={{ fontSize: 14, mr: 0.4, verticalAlign: "-2px" }} />}
      {children}
    </>
  );
  const sx = {
    fontSize: 12.5,
    lineHeight: 1.6,
    color: tone || "text.secondary",
    fontFamily: mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : "inherit",
    whiteSpace: "nowrap",
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
  };
  if (onClick) {
    return (
      <ButtonBase
        className="panel-meta-item"
        onClick={onClick}
        data-testid={testid}
        title={title}
        sx={{ ...sx, font: "inherit", fontSize: 12.5, fontWeight: 600, color: "primary.main", borderRadius: 0.5, "&:hover": { textDecoration: "underline" }, "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 1 } }}
      >
        {body}
      </ButtonBase>
    );
  }
  return (
    <Box component="span" className="panel-meta-item" data-testid={testid} title={title} sx={sx}>
      {body}
    </Box>
  );
}

/**
 * An entity's head: what it is (a badge or an icon), its name, its actions on the same row, one meta line, and the
 * facts the feed gives under it. `accent` draws the line's colour as a thin edge on the left.
 */
export function PanelHead({ leading = null, title, subtitle = null, actions = null, meta = null, accent = null, tint = null, testid, children = null, titleSx = null }) {
  const theme = useTheme();
  const tone = useTone();
  const wash = tint || tone;
  const dark = theme.palette.mode === "dark";
  return (
    <Box
      data-testid={testid}
      style={accent ? { boxShadow: `inset 4px 0 0 ${accent}` } : undefined}
      sx={{
        px: 2,
        pt: 1.75,
        pb: 1.5,
        borderBottom: 1,
        borderColor: "divider",
        backgroundImage: `linear-gradient(180deg, ${alpha(wash, dark ? 0.2 : 0.1)} 0%, ${alpha(wash, dark ? 0.07 : 0.03)} 100%)`,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.25 }}>
        {leading && <Box sx={{ flexShrink: 0, mt: 0.125, display: "flex" }}>{leading}</Box>}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" sx={{ m: 0, fontSize: 17, fontWeight: 700, lineHeight: 1.3, letterSpacing: "-0.01em", color: "text.primary", overflowWrap: "anywhere", ...titleSx }}>
            {title}
          </Typography>
          {subtitle && <Box sx={{ mt: 0.25, fontSize: 13, lineHeight: 1.45, color: "text.secondary", minWidth: 0 }}>{subtitle}</Box>}
        </Box>
        {actions && <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, flexShrink: 0, mt: -0.25, mr: -0.75 }}>{actions}</Box>}
      </Box>
      {meta && (
        <Box
          sx={{
            mt: 0.75,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            rowGap: 0.25,
            "& > .panel-meta-item + .panel-meta-item::before": {
              content: '"·"',
              display: "inline-block",
              mx: 0.75,
              color: theme.palette.text.disabled,
              fontWeight: 400,
              textDecoration: "none",
            },
          }}
        >
          {meta}
        </Box>
      )}
      {children}
    </Box>
  );
}

/** A leading square tinted by an entity's colour, holding its icon. */
export function EntityMark({ icon: Icon, color = null }) {
  const theme = useTheme();
  const tone = useTone();
  const tint = color || tone;
  return (
    <Box sx={{ width: 32, height: 32, borderRadius: 1.5, display: "grid", placeItems: "center", bgcolor: alpha(tint, theme.palette.mode === "dark" ? 0.24 : 0.16), color: tint }}>
      <Icon sx={{ fontSize: 19 }} />
    </Box>
  );
}

/**
 * A section of a panel: a sticky title with its count, its actions on the right, a body edge to edge and a divider
 * under it. Foldable sections remember their state per browser.
 */
export function PanelSection({ id = null, title, icon: Icon = null, count = null, actions = null, foldable = false, initiallyFolded = false, testid, titleTestid, flush = false, children }) {
  const theme = useTheme();
  const tone = useTone();
  const [folded, toggle] = useFolded(foldable ? id : null, initiallyFolded);
  const open = !foldable || !folded;
  const labelId = useId();
  const label = (
    <>
      {Icon && <Icon aria-hidden sx={{ fontSize: 15, color: tone, flexShrink: 0 }} />}
      <Typography id={labelId} component="h3" data-testid={titleTestid} sx={{ m: 0, fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "text.secondary", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {title}
      </Typography>
      {count != null && (
        <Box component="span" data-testid="section-count" sx={{ fontSize: 11, fontWeight: 600, color: "text.disabled", fontVariantNumeric: "tabular-nums" }}>
          {count}
        </Box>
      )}
    </>
  );
  return (
    <Box component="section" aria-labelledby={labelId} data-testid={testid} sx={{ borderBottom: 1, borderColor: "divider" }}>
      <Box
        sx={{
          position: "sticky",
          top: 0,
          zIndex: 2,
          bgcolor: panelSurface(theme),
          display: "flex",
          alignItems: "center",
          gap: 1,
          minHeight: 36,
          px: 2,
        }}
      >
        {foldable ? (
          <ButtonBase
            onClick={toggle}
            aria-expanded={open}
            aria-controls={`${labelId}-body`}
            sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0, ml: -0.5, pl: 0.5, pr: 0.75, py: 0.5, borderRadius: 1, "&:hover": { bgcolor: "action.hover" }, "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main" } }}
          >
            <ExpandMoreIcon sx={{ fontSize: 16, color: "text.secondary", transition: "transform 0.18s ease", transform: open ? "none" : "rotate(-90deg)" }} />
            {label}
          </ButtonBase>
        ) : (
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0 }}>{label}</Box>
        )}
        <Box sx={{ flex: 1 }} />
        {actions && <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, mr: -0.75 }}>{actions}</Box>}
      </Box>
      <Collapse in={open} timeout={180} id={`${labelId}-body`}>
        <Box sx={{ px: flush ? 0 : 2, pb: 1.25 }}>{children}</Box>
      </Collapse>
    </Box>
  );
}

/** A dense row of a list, edge to edge; a button when it leads somewhere. */
export function PanelRow({ onClick, children, testid, dense = false, sx = null, title }) {
  const base = {
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: 1.25,
    minHeight: dense ? 28 : 32,
    px: 2,
    py: 0.25,
    textAlign: "left",
    font: "inherit",
    color: "text.primary",
    ...sx,
  };
  if (!onClick) {
    return (
      <Box data-testid={testid} title={title} sx={base}>
        {children}
      </Box>
    );
  }
  return (
    <ButtonBase
      onClick={onClick}
      data-testid={testid}
      title={title}
      sx={{ ...base, justifyContent: "flex-start", "&:hover": { bgcolor: "action.hover" }, "&:focus-visible": { bgcolor: "action.focus" } }}
    >
      {children}
    </ButtonBase>
  );
}

/** A small heading inside a section (a transfer's « from this stop »). */
export function RowGroupLabel({ children }) {
  return (
    <Typography sx={{ px: 2, pt: 0.75, pb: 0.25, fontSize: 11.5, fontWeight: 600, color: "text.secondary" }}>
      {children}
    </Typography>
  );
}

/** A quiet line of a section that says there is nothing, or what was left out. */
export function SectionNote({ children, testid }) {
  return (
    <Typography data-testid={testid} sx={{ px: 2, py: 0.5, fontSize: 12, color: "text.secondary" }}>
      {children}
    </Typography>
  );
}
