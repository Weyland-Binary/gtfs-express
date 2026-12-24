/** The switch between the views of a page: a group of buttons, the one shown raised. */
import React from "react";
import { Box, alpha, useTheme } from "@mui/material";

export default function ViewSwitch({ views, view, onView, label, labelOf, testid }) {
  const theme = useTheme();
  return (
    <Box role="group" aria-label={label} sx={{ display: "inline-flex", gap: "2px", p: "3px", borderRadius: "10px", bgcolor: alpha(theme.palette.text.primary, theme.palette.mode === "dark" ? 0.1 : 0.06), flexShrink: 0 }}>
      {views.map((v) => {
        const on = v === view;
        return (
          <Box
            key={v}
            component="button"
            type="button"
            aria-pressed={on}
            onClick={() => onView(v)}
            data-testid={`${testid}-${v}`}
            sx={{ all: "unset", boxSizing: "border-box", cursor: "pointer", height: 30, px: 2, borderRadius: "7px", display: "inline-flex", alignItems: "center", fontSize: "0.82rem", fontWeight: on ? 650 : 500, color: on ? "text.primary" : "text.secondary", bgcolor: on ? "background.paper" : "transparent", boxShadow: on ? `0 1px 2px ${alpha(theme.palette.common.black, 0.14)}, 0 0 0 1px ${alpha(theme.palette.common.black, 0.05)}` : "none", whiteSpace: "nowrap", "&:hover": { color: "text.primary" }, "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 1 } }}
          >
            {labelOf(v)}
          </Box>
        );
      })}
    </Box>
  );
}
