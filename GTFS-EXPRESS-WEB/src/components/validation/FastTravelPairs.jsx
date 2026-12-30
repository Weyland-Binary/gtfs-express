import React, { useMemo } from "react";
import { Box, Button, Typography, useTheme, alpha } from "@mui/material";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import { useLanguage } from "../../contexts/LanguageContext";
import { countWords } from "../../utils/countWords";
import { numberLocale } from "../../utils/formatDate";
import { pairsOf, timesAtFault } from "./fastTravel";

const MONOSPACE = '"JetBrains Mono", "Fira Code", monospace';
const LINES_SHOWN = 3;

const distanceOf = (km) => (km < 1 ? `${Math.round(km * 1000).toLocaleString(numberLocale())} m` : `${km.toLocaleString(numberLocale(), { maximumFractionDigits: 1 })} km`);
const durationOf = (seconds) => (seconds < 60 ? `${seconds} s` : seconds % 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds / 60} min`);

/** A speed rule's findings said once per pair of stops, above the validator's own rows: where to look, and at what. */
export default function FastTravelPairs({ occurrences, canOpen, onOpen }) {
  const theme = useTheme();
  const { t } = useLanguage();
  const pairs = useMemo(() => pairsOf(occurrences), [occurrences]);
  if (pairs.length === 0) return null;
  const tone = theme.palette.severities.warning.main;
  return (
    <Box component="section" data-testid="fast-travel-pairs" data-pairs={pairs.length} sx={{ px: 3.5, py: 2, borderBottom: `1px solid ${theme.palette.divider}`, bgcolor: "background.paper" }}>
      <Typography sx={{ fontSize: "0.9rem", fontWeight: 700 }}>{countWords(t, "validation.fastTravel.lead", pairs.length, { count: pairs.length.toLocaleString(numberLocale()) })}</Typography>
      {timesAtFault(pairs) && (
        <Typography data-testid="fast-travel-times" sx={{ mt: 0.75, maxWidth: 820, display: "flex", alignItems: "flex-start", gap: 1, fontSize: "0.8125rem", lineHeight: 1.5, color: "text.secondary" }}>
          <ScheduleRoundedIcon aria-hidden sx={{ fontSize: 17, mt: "1px", flexShrink: 0, color: tone }} />
          <span>{t("validation.fastTravel.times")}</span>
        </Typography>
      )}
      <Box component="ul" sx={{ listStyle: "none", m: 0, mt: 1.25, p: 0, maxHeight: 236, overflowY: "auto", border: `1px solid ${theme.palette.divider}`, borderRadius: "10px" }}>
        {pairs.map((pair, i) => (
          <Box component="li" key={pair.key} data-testid="fast-travel-pair" sx={{ display: "flex", alignItems: "center", gap: 1.5, minHeight: 46, px: 1.75, py: 0.5, borderTop: i ? `1px solid ${theme.palette.divider}` : "none" }}>
            <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 0.75 }}>
              <Typography noWrap title={pair.from} sx={{ fontSize: "0.84rem", fontWeight: 600, minWidth: 0 }}>
                {pair.from}
              </Typography>
              <ArrowForwardRoundedIcon aria-hidden sx={{ fontSize: 15, color: "text.secondary", flexShrink: 0 }} />
              <Typography noWrap title={pair.to} sx={{ fontSize: "0.84rem", fontWeight: 600, minWidth: 0 }}>
                {pair.to}
              </Typography>
            </Box>
            <Typography component="span" data-testid="fast-travel-span" sx={{ flexShrink: 0, px: 1, py: 0.2, borderRadius: 99, fontSize: "0.78rem", fontWeight: 650, fontVariantNumeric: "tabular-nums", color: tone, bgcolor: alpha(tone, theme.palette.mode === "dark" ? 0.18 : 0.1) }}>
              {pair.seconds && Number.isFinite(pair.km)
                ? t("validation.fastTravel.span", { distance: distanceOf(pair.km), duration: pair.seconds[0] === pair.seconds[1] ? durationOf(pair.seconds[0]) : `${durationOf(pair.seconds[0])} – ${durationOf(pair.seconds[1])}` })
                : Number.isFinite(pair.km)
                  ? distanceOf(pair.km)
                  : ""}
            </Typography>
            <Typography component="span" sx={{ flexShrink: 0, width: 96, textAlign: "right", fontSize: "0.8rem", color: "text.secondary", fontVariantNumeric: "tabular-nums" }}>
              {countWords(t, "validation.fastTravel.trips", pair.trips, { count: pair.trips.toLocaleString(numberLocale()) })}
            </Typography>
            <Typography component="span" noWrap title={pair.lines.join(", ")} sx={{ flexShrink: 0, width: 110, fontFamily: MONOSPACE, fontSize: "0.74rem", color: "text.secondary" }}>
              {pair.lines.slice(0, LINES_SHOWN).join(", ")}
              {pair.lines.length > LINES_SHOWN ? ` +${pair.lines.length - LINES_SHOWN}` : ""}
            </Typography>
            {canOpen?.(pair.first) && (
              <Button size="small" variant="outlined" color="inherit" onClick={() => onOpen(pair.first)} data-testid="fast-travel-open" sx={{ flexShrink: 0, height: 30, px: 1.25, borderRadius: "8px", fontSize: "0.8rem", fontWeight: 600, textTransform: "none", whiteSpace: "nowrap", color: "primary.main", borderColor: alpha(theme.palette.primary.main, 0.3) }}>
                {t("validation.fastTravel.open")}
              </Button>
            )}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
