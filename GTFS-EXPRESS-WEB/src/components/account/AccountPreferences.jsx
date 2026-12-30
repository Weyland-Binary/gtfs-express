/**
 * The language and the theme in the signed-in account's menu: the bar keeps neither once there is an account to hold
 * them (usePreferencesInBar), a visitor and a server without accounts keep both in the bar. Both stay this browser's.
 */
import React, { useState } from "react";
import { Box, ButtonBase, ListItemIcon, Menu, MenuItem } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import TranslateOutlinedIcon from "@mui/icons-material/TranslateOutlined";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAccount } from "../../contexts/AccountContext";
import { useThemeMode } from "../../contexts/ThemeContext";
import { languageItems } from "../Header/LanguageSelector";

/** Whether the bar shows the language and the theme: not once the signed-in account's menu holds them. */
export const usePreferencesInBar = () => {
  const { enabled, loaded, me } = useAccount();
  // Until the account is known the bar waits, so that a signed-in person never sees them come and go.
  return loaded !== false && !(enabled && me);
};

/** « Langue », the current one beside it; its list opens beside the menu and leaves the menu open. */
export function LanguageMenuItem(props) {
  const { language, setLanguage, languages = [], t } = useLanguage();
  const theme = useTheme();
  const [anchor, setAnchor] = useState(null);
  const current = languages.find((l) => l.code === language) ?? { code: language, label: String(language || "").toUpperCase() };
  const open = (event) => setAnchor(event.currentTarget);
  return (
    <>
      <MenuItem
        {...props}
        onClick={open}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            open(event);
          }
        }}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        data-testid="account-menu-language"
      >
        <ListItemIcon>
          <TranslateOutlinedIcon fontSize="small" />
        </ListItemIcon>
        <Box component="span" sx={{ flex: 1 }}>
          {t("language.label")}
        </Box>
        <Box component="span" lang={current.code} sx={{ ml: 2, fontSize: "0.8rem", color: "text.secondary" }}>
          {current.label}
        </Box>
        <ChevronRightRoundedIcon aria-hidden sx={{ fontSize: 18, ml: 0.25, mr: -0.75, color: "text.secondary" }} />
      </MenuItem>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "top", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        MenuListProps={{ "aria-label": t("language.label") }}
        PaperProps={{ sx: { minWidth: 190, borderRadius: 2, px: 0.5, py: 0.5, mt: -0.5, ml: -0.75 } }}
      >
        {languageItems({
          languages,
          language,
          theme,
          onPick: (code) => {
            setLanguage(code);
            setAnchor(null);
          },
        })}
      </Menu>
    </>
  );
}

/** « Thème » with its two choices side by side: the row switches, a choice picks; the menu stays open to show it. */
export function ThemeMenuItem(props) {
  const { t } = useLanguage();
  const theme = useTheme();
  const { isDark, toggleMode } = useThemeMode();
  const label = (dark) => (dark ? t("account.menu.themeDark") : t("account.menu.themeLight"));
  const choice = (dark, Icon) => {
    const on = dark === isDark;
    return (
      <ButtonBase
        component="span"
        tabIndex={-1}
        aria-hidden
        title={label(dark)}
        data-testid={`account-menu-theme-${dark ? "dark" : "light"}`}
        data-on={on ? "true" : "false"}
        onClick={(event) => {
          event.stopPropagation();
          if (!on) toggleMode();
        }}
        sx={{
          width: 30,
          height: 24,
          borderRadius: "6px",
          color: on ? "text.primary" : "text.secondary",
          backgroundColor: on ? "background.paper" : "transparent",
          boxShadow: on ? `0 1px 2px ${alpha(theme.palette.common.black, isDark ? 0.5 : 0.16)}` : "none",
          transition: "background-color 150ms, color 150ms, box-shadow 150ms",
          "&:hover": on ? {} : { color: "text.primary" },
        }}
      >
        <Icon sx={{ fontSize: 16 }} />
      </ButtonBase>
    );
  };
  return (
    <MenuItem {...props} onClick={toggleMode} aria-label={t("account.menu.themeIs", { mode: label(isDark) })} data-testid="account-menu-theme" data-mode={isDark ? "dark" : "light"}>
      <ListItemIcon>{isDark ? <DarkModeOutlinedIcon fontSize="small" /> : <LightModeOutlinedIcon fontSize="small" />}</ListItemIcon>
      <Box component="span" sx={{ flex: 1 }}>
        {t("account.menu.theme")}
      </Box>
      <Box sx={{ ml: 2, mr: -0.75, display: "inline-flex", gap: 0.25, p: 0.25, borderRadius: "8px", backgroundColor: theme.palette.action.selected }}>
        {choice(false, LightModeOutlinedIcon)}
        {choice(true, DarkModeOutlinedIcon)}
      </Box>
    </MenuItem>
  );
}
