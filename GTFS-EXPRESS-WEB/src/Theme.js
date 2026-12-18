// The light and dark themes and what accessibility asks of them (RGAA 3.2, 3.3, 10.7, 13.8): every text tone reads
// 4.5:1 on the surfaces it sits on and on its own light tint over them (themeContrast.test.js, the e2e axe run), a
// 2 px focus ring for the keyboard, no motion when the system asks for less, and Leaflet's attribution kept readable.
import { alpha, createTheme } from "@mui/material/styles";
import { PHONE } from "./utils/layout";

// ── Domain accent palettes: components read these from theme.palette, never their own hex values (#19).
const ENTITIES_LIGHT = {
  stop: "#f97316",
  route: "#6366f1",
  trip: "#22c55e",
  calendar: "#9c27b0",
  shape: "#0ea5e9",
  edit_history: "#ed6c02",
  feed_info: "#0284c7",
  transfers: "#0891b2",
  levels: "#7c3aed",
  pathways: "#059669",
  translations: "#d97706",
  attributions: "#be185d",
};

// One step lighter, so chips and markers keep their contrast on dark surfaces.
const ENTITIES_DARK = {
  stop: "#fb923c",
  route: "#818cf8",
  trip: "#4ade80",
  calendar: "#ce93d8",
  shape: "#38bdf8",
  edit_history: "#ffa726",
  feed_info: "#38bdf8",
  transfers: "#22d3ee",
  levels: "#a78bfa",
  pathways: "#34d399",
  translations: "#fbbf24",
  attributions: "#f472b6",
};

// Text tones: 4.5:1 on white and on the page's background.
const SEVERITIES_LIGHT = {
  error: { main: "#c62828" },
  warning: { main: "#b34700" },
  info: { main: "#026aa7" },
};

const SEVERITIES_DARK = {
  error: { main: "#ff7961" },
  warning: { main: "#ffa726" },
  info: { main: "#29b6f6" },
};

// Decorative and identical in both modes: the surfaces around them adapt with alpha() instead.
const BRAND = {
  error: "#ef4444",
  warning: "#f59e0b",
  success: "#10b981",
  info: "#0ea5e9",
  violet: "#8b5cf6",
  indigo: "#6366f1",
  pink: "#ec4899",
};

// The same accents as text: BRAND's violet reads 4:1 on the page's
// background; these read 4.5:1 or more on the surfaces of their mode.
const BRAND_TEXT_LIGHT = { violet: "#6d28d9" };
const BRAND_TEXT_DARK = { violet: "#c4b5fd" };

// `unknown` covers an entity type the backend reports before the web maps it.
const VALIDATION_ENTITIES = {
  stop: "#ef6c00",
  route: "#7b1fa2",
  trip: "#2e7d32",
  shape: "#00796b",
  transfer: "#5d4037",
  service: "#455a64",
  unknown: "#607d8b",
};

const CALENDAR_SCHEMES_LIGHT = {
  weekday: {
    bg: "#e3f2fd",
    text: "#1565c0",
    hover: "#bbdefb",
    dot: "#1976d2",
  },
  saturday: {
    bg: "#fff3e0",
    text: "#e65100",
    hover: "#ffe0b2",
    dot: "#ff9800",
  },
  sunday: {
    bg: "#ffebee",
    text: "#c62828",
    hover: "#ffcdd2",
    dot: "#f44336",
  },
  exception: {
    bg: "#f3e5f5",
    text: "#6a1b9a",
    hover: "#e1bee7",
    dot: "#9c27b0",
  },
  // The other offers of a network that runs several in its breaks.
  break2: {
    bg: "#e0f2f1",
    text: "#00695c",
    hover: "#b2dfdb",
    dot: "#26a69a",
  },
  break3: {
    bg: "#efebe9",
    text: "#5d4037",
    hover: "#d7ccc8",
    dot: "#8d6e63",
  },
  "no-service": {
    bg: "transparent",
    text: "#bdbdbd",
    hover: "rgba(0,0,0,0.04)",
    dot: "#e0e0e0",
  },
};

const CALENDAR_SCHEMES_DARK = {
  weekday: {
    bg: "rgba(25, 118, 210, 0.18)",
    text: "#90caf9",
    hover: "rgba(25, 118, 210, 0.3)",
    dot: "#42a5f5",
  },
  saturday: {
    bg: "rgba(255, 152, 0, 0.18)",
    text: "#ffb74d",
    hover: "rgba(255, 152, 0, 0.3)",
    dot: "#ffa726",
  },
  sunday: {
    bg: "rgba(244, 67, 54, 0.18)",
    text: "#ef9a9a",
    hover: "rgba(244, 67, 54, 0.3)",
    dot: "#ef5350",
  },
  exception: {
    bg: "rgba(156, 39, 176, 0.18)",
    text: "#ce93d8",
    hover: "rgba(156, 39, 176, 0.3)",
    dot: "#ab47bc",
  },
  break2: {
    bg: "rgba(38, 166, 154, 0.18)",
    text: "#80cbc4",
    hover: "rgba(38, 166, 154, 0.3)",
    dot: "#4db6ac",
  },
  break3: {
    bg: "rgba(161, 136, 127, 0.22)",
    text: "#d7ccc8",
    hover: "rgba(161, 136, 127, 0.34)",
    dot: "#a1887f",
  },
  "no-service": {
    bg: "transparent",
    text: "#555",
    hover: "rgba(255,255,255,0.05)",
    dot: "#555",
  },
};

// The colour of a route without route_color; LineSelector and ScheduleGrid hardcode the same value.
const ROUTE_FALLBACK = "#2781BB";

// The assistant's identity, read through theme.palette.ai (#19).
const AI_LIGHT = {
  main: "#6366f1",
  light: "#818cf8",
  dark: "#4f46e5",
  gradientStart: "#7c3aed",
  gradientEnd: "#6366f1",
  contrastText: "#ffffff",
};
const AI_DARK = {
  main: "#818cf8",
  // The assistant's words on their own tint over the dark paper read 5:1 (indigo-400 reads 3.5:1).
  light: "#a5b4fc",
  dark: "#6366f1",
  gradientStart: "#7c3aed",
  gradientEnd: "#6366f1",
  contrastText: "#ffffff",
};

const LIGHT_OPTIONS = {
  palette: {
    mode: "light",
    entities: ENTITIES_LIGHT,
    severities: SEVERITIES_LIGHT,
    brand: BRAND,
    brandText: BRAND_TEXT_LIGHT,
    validationEntities: VALIDATION_ENTITIES,
    calendarSchemes: CALENDAR_SCHEMES_LIGHT,
    routeFallback: ROUTE_FALLBACK,
    ai: AI_LIGHT,
    // MUI's #1976d2 reads 4.3:1 on the page's background; one step darker reads 5.3:1.
    primary: {
      main: "#1565c0",
      light: "#42a5f5",
      dark: "#0d47a1",
      contrastText: "#ffffff",
    },
    secondary: {
      main: "#9c27b0",
      light: "#ba68c8",
      dark: "#7b1fa2",
    },
    // MUI's #2e7d32 reads 4.35:1 on its own 7% tint over the page's background (the
    // "nothing blocks" line of the checks); one step darker reads 4.9:1 there.
    success: {
      main: "#27732b",
      light: "#4caf50",
      dark: "#1b5e20",
    },
    // MUI's oranges (#ed6c02, #e65100) read 3.1:1 and 3.8:1 on white as text.
    warning: {
      main: "#b34700",
      light: "#ff9800",
      dark: "#8f4100",
    },
    // MUI's #d32f2f reads 4.2:1 on its own 7% tint over the page's background.
    error: {
      main: "#c62828",
      light: "#ef5350",
      dark: "#b71c1c",
    },
    // MUI's #0288d1 reads 3.6:1 on the page's background.
    info: {
      main: "#026aa7",
      light: "#03a9f4",
      dark: "#01579b",
    },
    background: {
      default: "#f5f7fa",
      paper: "#ffffff",
    },
    // #64748b reads 4.4:1 on the page's background and 4.1:1 on the grey panels;
    // `disabled` is also the tone of many hints: MUI's rgba(0,0,0,0.38) reads 2.7:1.
    text: {
      primary: "#1e293b",
      secondary: "#5b6778",
      disabled: "#636e7b",
    },
  },
  typography: {
    fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
    h6: {
      fontWeight: 600,
    },
    button: {
      textTransform: "none",
      fontWeight: 500,
    },
  },
  shape: {
    borderRadius: 12,
  },
  shadows: [
    "none",
    "0px 2px 4px rgba(0,0,0,0.05)",
    "0px 4px 8px rgba(0,0,0,0.08)",
    "0px 8px 16px rgba(0,0,0,0.10)",
    "0px 12px 24px rgba(0,0,0,0.12)",
    "0px 16px 32px rgba(0,0,0,0.14)",
    "0px 2px 4px rgba(0,0,0,0.05)",
    "0px 4px 8px rgba(0,0,0,0.08)",
    "0px 8px 16px rgba(0,0,0,0.10)",
    "0px 12px 24px rgba(0,0,0,0.12)",
    "0px 16px 32px rgba(0,0,0,0.14)",
    "0px 2px 4px rgba(0,0,0,0.05)",
    "0px 4px 8px rgba(0,0,0,0.08)",
    "0px 8px 16px rgba(0,0,0,0.10)",
    "0px 12px 24px rgba(0,0,0,0.12)",
    "0px 16px 32px rgba(0,0,0,0.14)",
    "0px 2px 4px rgba(0,0,0,0.05)",
    "0px 4px 8px rgba(0,0,0,0.08)",
    "0px 8px 16px rgba(0,0,0,0.10)",
    "0px 12px 24px rgba(0,0,0,0.12)",
    "0px 16px 32px rgba(0,0,0,0.14)",
    "0px 2px 4px rgba(0,0,0,0.05)",
    "0px 4px 8px rgba(0,0,0,0.08)",
    "0px 8px 16px rgba(0,0,0,0.10)",
    "0px 12px 24px rgba(0,0,0,0.12)",
  ],
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          padding: "8px 16px",
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
        },
      },
    },
  },
};

const DARK_OPTIONS = {
  palette: {
    mode: "dark",
    entities: ENTITIES_DARK,
    severities: SEVERITIES_DARK,
    brand: BRAND,
    brandText: BRAND_TEXT_DARK,
    validationEntities: VALIDATION_ENTITIES,
    calendarSchemes: CALENDAR_SCHEMES_DARK,
    routeFallback: ROUTE_FALLBACK,
    ai: AI_DARK,
    primary: {
      main: "#90caf9",
      light: "#e3f2fd",
      dark: "#42a5f5",
      contrastText: "#0a1929",
    },
    secondary: {
      main: "#ce93d8",
      light: "#f3e5f5",
      dark: "#ab47bc",
    },
    success: {
      main: "#66bb6a",
      light: "#81c784",
      dark: "#388e3c",
    },
    warning: {
      main: "#ffa726",
      light: "#ffb74d",
      dark: "#f57c00",
    },
    // MUI's #f44336 reads 3.7:1 on the dark paper.
    error: {
      main: "#ff7961",
      light: "#ffa4a2",
      dark: "#f44336",
    },
    background: {
      default: "#0a1929",
      paper: "#132f4c",
    },
    // The hints' tone (`disabled`) reads 6.5:1 on the dark paper and 5:1 on the lighter dark panels.
    text: {
      primary: "#ffffff",
      secondary: "#b0bec5",
      disabled: "#a8b5c4",
    },
    divider: "rgba(255, 255, 255, 0.08)",
  },
  typography: {
    fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
    h6: {
      fontWeight: 600,
    },
    button: {
      textTransform: "none",
      fontWeight: 500,
    },
  },
  shape: {
    borderRadius: 12,
  },
  shadows: [
    "none",
    "0px 2px 4px rgba(0,0,0,0.2)",
    "0px 4px 8px rgba(0,0,0,0.25)",
    "0px 8px 16px rgba(0,0,0,0.3)",
    "0px 12px 24px rgba(0,0,0,0.35)",
    "0px 16px 32px rgba(0,0,0,0.4)",
    "0px 2px 4px rgba(0,0,0,0.2)",
    "0px 4px 8px rgba(0,0,0,0.25)",
    "0px 8px 16px rgba(0,0,0,0.3)",
    "0px 12px 24px rgba(0,0,0,0.35)",
    "0px 16px 32px rgba(0,0,0,0.4)",
    "0px 2px 4px rgba(0,0,0,0.2)",
    "0px 4px 8px rgba(0,0,0,0.25)",
    "0px 8px 16px rgba(0,0,0,0.3)",
    "0px 12px 24px rgba(0,0,0,0.35)",
    "0px 16px 32px rgba(0,0,0,0.4)",
    "0px 2px 4px rgba(0,0,0,0.2)",
    "0px 4px 8px rgba(0,0,0,0.25)",
    "0px 8px 16px rgba(0,0,0,0.3)",
    "0px 12px 24px rgba(0,0,0,0.35)",
    "0px 16px 32px rgba(0,0,0,0.4)",
    "0px 2px 4px rgba(0,0,0,0.2)",
    "0px 4px 8px rgba(0,0,0,0.25)",
    "0px 8px 16px rgba(0,0,0,0.3)",
    "0px 12px 24px rgba(0,0,0,0.35)",
  ],
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          padding: "8px 16px",
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 12,
        },
      },
    },
  },
};

// ── Accessibility, shared by both modes

/** RGAA 13.8: no animation nor transition, whatever drew it. */
export const REDUCED_MOTION_CSS = {
  "*, *::before, *::after": {
    animationDuration: "0.001ms !important",
    animationIterationCount: "1 !important",
    animationDelay: "0ms !important",
    transitionDuration: "0.001ms !important",
    transitionDelay: "0ms !important",
    scrollBehavior: "auto !important",
  },
};

const globalRules = (palette) => ({
  // Everything focusable but MUI buttons; the headings the shell focuses stay without a ring: they are not interactive.
  "a:focus-visible, select:focus-visible, summary:focus-visible, [role='button']:focus-visible, [role='link']:focus-visible, [role='tab']:focus-visible, [role='option']:focus-visible": {
    outline: `2px solid ${palette.primary.main}`,
    outlineOffset: 2,
  },
  "@media (prefers-reduced-motion: reduce)": REDUCED_MOTION_CSS,
  // Leaflet's attribution: its blue on the translucent grey reads 3.2:1; the text tone of the mode reads more than 4.5:1.
  ".leaflet-container .leaflet-control-attribution": {
    backgroundColor: palette.mode === "dark" ? "rgba(10, 25, 41, 0.85)" : "rgba(255, 255, 255, 0.9)",
    color: palette.text.primary,
  },
  ".leaflet-container .leaflet-control-attribution a": {
    color: palette.mode === "dark" ? palette.primary.main : palette.primary.dark,
  },
});

// ── Dialogs: one frame for all of them (`common/DialogHeader` heads it), read from the theme so a scoped theme keeps it.

const dialogLines = (theme) => {
  const dark = theme.palette.mode === "dark";
  const ink = theme.palette.text.primary;
  return {
    dark,
    edge: alpha(ink, dark ? 0.1 : 0.07),
    rule: alpha(ink, dark ? 0.08 : 0.07),
    foot: alpha(ink, dark ? 0.03 : 0.02),
    field: alpha(ink, dark ? 0.24 : 0.2),
  };
};

export const DIALOG_COMPONENTS = {
  MuiDialog: {
    styleOverrides: {
      // On a phone a dialog takes the whole screen, its actions at the bottom within the thumb's reach and clear of the
      // home indicator; held from the root so a dialog's own paper styles do not undo it.
      root: {
        [PHONE]: {
          "& .MuiDialog-paper": { margin: 0, width: "100%", maxWidth: "100%", height: "100%", maxHeight: "100%", borderRadius: 0, border: 0, paddingTop: "env(safe-area-inset-top)" },
          "& .MuiDialog-paper > .MuiDialogActions-root": { marginTop: "auto", paddingBottom: "max(12px, env(safe-area-inset-bottom))" },
        },
      },
      paper: ({ theme }) => {
        const k = dialogLines(theme);
        return {
          borderRadius: 14,
          border: `1px solid ${k.edge}`,
          backgroundImage: "none",
          boxShadow: k.dark
            ? "0 24px 64px -16px rgba(0, 0, 0, 0.7), 0 4px 14px rgba(0, 0, 0, 0.4)"
            : "0 24px 64px -16px rgba(15, 23, 42, 0.45), 0 4px 14px rgba(15, 23, 42, 0.1)",
        };
      },
      paperFullScreen: { borderRadius: 0, border: 0 },
      paperWidthXs: { maxWidth: 440 },
      paperWidthMd: { maxWidth: 880 },
      backdrop: ({ theme }) => ({
        backgroundColor: theme.palette.mode === "dark" ? "rgba(2, 8, 16, 0.6)" : "rgba(15, 23, 42, 0.48)",
        backdropFilter: "blur(2px)",
      }),
    },
  },
  MuiDialogTitle: {
    styleOverrides: {
      root: { fontSize: 17, fontWeight: 600, letterSpacing: "-0.01em", lineHeight: 1.3, padding: "20px 24px 12px" },
    },
  },
  MuiDialogContent: {
    styleOverrides: {
      root: { ".gx-dialog-header + &": { paddingTop: 4 } },
      // The header and the footer already frame the body.
      dividers: { borderTop: 0, borderBottom: 0 },
    },
  },
  MuiDialogActions: {
    styleOverrides: {
      root: ({ theme }) => {
        const k = dialogLines(theme);
        return {
          padding: "14px 20px 14px 24px",
          borderTop: `1px solid ${k.rule}`,
          backgroundColor: k.foot,
          // !important: the studio's global button rule is !important too.
          "& .MuiButton-root": { minHeight: 36, padding: "0 14px", borderRadius: "9px !important", fontSize: "0.8125rem", fontWeight: 600, boxShadow: "none" },
          "& .MuiButton-root:hover": { boxShadow: "none" },
          // A neutral act (Annuler, Fermer) reads as the secondary button.
          "& .MuiButton-textInherit, & .MuiButton-outlinedInherit": {
            backgroundColor: theme.palette.background.paper,
            border: `1px solid ${k.field}`,
            color: theme.palette.text.primary,
          },
          "& .MuiButton-textInherit:hover, & .MuiButton-outlinedInherit:hover": {
            backgroundColor: alpha(theme.palette.text.primary, k.dark ? 0.08 : 0.04),
          },
          "& .MuiButton-textInherit.Mui-disabled, & .MuiButton-outlinedInherit.Mui-disabled": {
            borderColor: alpha(theme.palette.text.primary, 0.1),
          },
        };
      },
    },
  },
};

const accessibleComponents = (palette, { reducedMotion = false } = {}) => ({
  MuiCssBaseline: { styleOverrides: globalRules(palette) },
  MuiButtonBase: {
    defaultProps: reducedMotion ? { disableRipple: true, disableTouchRipple: true } : {},
    styleOverrides: {
      root: {
        "&.Mui-focusVisible": {
          outline: `2px solid ${palette.primary.main}`,
          outlineOffset: 2,
        },
      },
    },
  },
});

const NO_TRANSITIONS = {
  create: () => "none",
  duration: { shortest: 0, shorter: 0, short: 0, standard: 0, complex: 0, enteringScreen: 0, leavingScreen: 0 },
};

/** `reducedMotion` cuts what MUI animates from JavaScript; the CSS rule covers what CSS animates either way. */
export function themeFor(mode = "light", { reducedMotion = false } = {}) {
  const options = mode === "dark" ? DARK_OPTIONS : LIGHT_OPTIONS;
  const base = createTheme(options);
  const accessible = accessibleComponents(base.palette, { reducedMotion });
  return createTheme({
    ...options,
    components: {
      ...options.components,
      ...DIALOG_COMPONENTS,
      ...accessible,
    },
    ...(reducedMotion ? { transitions: NO_TRANSITIONS } : {}),
  });
}

export const lightTheme = themeFor("light");
export const darkTheme = themeFor("dark");
