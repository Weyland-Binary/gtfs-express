import React from "react";
import { Box, Typography } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import { useLanguage } from "../../contexts/LanguageContext";
import { useChangeMarks } from "../../contexts/ChangeMarksContext";
import { FACTS } from "./detailFacts";

const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

// The fields a panel says in its title or chips, named in words; the others by their panel label, else their GTFS name.
const NAMED = {
  stop_name: "lens.field.name",
  stop_code: "lens.field.code",
  parent_station: "lens.field.station",
  wheelchair_boarding: "lens.field.wheelchair",
  route_short_name: "lens.field.shortName",
  route_long_name: "lens.field.longName",
  route_type: "lens.field.type",
  route_color: "lens.field.color",
  route_text_color: "lens.field.textColor",
  agency_id: "lens.field.agency",
};
const PLACE = ["stop_lat", "stop_lon"];

const metres = (from, to) => {
  const [a, b, c, d] = [...from, ...to].map(Number);
  if (![a, b, c, d].every(Number.isFinite)) return null;
  const rad = (x) => (x * Math.PI) / 180;
  const h = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
};

/**
 * What a draft does to the stop or line a panel shows, on the side the reader shows: added or removed by it, or each
 * field it changes with the other side's value. Nothing without a draft that changes it.
 */
export default function ChangedFacts({ kind, id, row = null }) {
  const marks = useChangeMarks();
  const { t } = useLanguage();
  const theme = useTheme();
  const mark = marks?.summary?.[kind === "stop" ? "stops" : "routes"]?.[id];
  if (!mark) return null;
  const after = marks.side === "after";
  // Added exists on « Après » only, removed on « Avant » only.
  if ((mark.status === "added" && !after) || (mark.status === "removed" && after)) return null;
  const tone = after ? theme.palette.success.main : theme.palette.error.main;
  const fields = Object.entries(mark.fields || {});
  const place = PLACE.some((f) => mark.fields?.[f]);
  const rows = fields.filter(([f]) => !PLACE.includes(f));
  const labelOf = (field) => (NAMED[field] ? t(NAMED[field]) : (FACTS[kind] || []).some((s) => s.field === field) ? t(`detail.facts.${kind}.${field}`) : null);
  const shown = (v) => (v === null || v === undefined || String(v).trim() === "" ? "—" : String(v));
  const head = mark.status === "added" ? t(kind === "stop" ? "lens.stop.added" : "lens.route.added") : mark.status === "removed" ? t(kind === "stop" ? "lens.stop.removed" : "lens.route.removed") : t("lens.facts.changed");
  // A coordinate the draft leaves as it is reads the same on both sides: the row shown gives it.
  const pairOf = (f) => mark.fields?.[f] || [row?.[f], row?.[f]];
  const distance = place ? metres([pairOf("stop_lat")[0], pairOf("stop_lon")[0]], [pairOf("stop_lat")[1], pairOf("stop_lon")[1]]) : null;
  return (
    <Box data-testid="change-facts" data-status={mark.status} data-side={marks.side} sx={{ mt: 1.25, pl: 1.25, py: 0.75, pr: 1, borderLeft: `3px solid ${tone}`, borderRadius: "0 6px 6px 0", backgroundColor: alpha(tone, theme.palette.mode === "dark" ? 0.14 : 0.07) }}>
      <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: "text.primary", mb: rows.length || place ? 0.5 : 0 }}>{head}</Typography>
      {(rows.length > 0 || place) && (
        <Box component="dl" sx={{ m: 0, display: "grid", gridTemplateColumns: "minmax(96px, 34%) minmax(0, 1fr)", columnGap: 1.5, rowGap: 0.5, alignItems: "baseline" }}>
          {rows.map(([field, [before, now]]) => (
            <React.Fragment key={field}>
              <Box component="dt" sx={{ m: 0, fontSize: 12.5, lineHeight: 1.5, color: "text.secondary", ...(labelOf(field) ? {} : { fontFamily: MONO, fontSize: 11.5 }) }}>
                {labelOf(field) || field}
              </Box>
              <Box component="dd" data-testid={`change-facts-${field}`} sx={{ m: 0, minWidth: 0, fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                {shown(after ? now : before)}
                <Typography component="span" sx={{ display: "block", fontSize: 11.5, color: "text.secondary" }}>
                  {t(after ? "lens.facts.before" : "lens.facts.after", { value: shown(after ? before : now) })}
                </Typography>
              </Box>
            </React.Fragment>
          ))}
          {place && (
            <>
              <Box component="dt" sx={{ m: 0, fontSize: 12.5, lineHeight: 1.5, color: "text.secondary" }}>
                {t("lens.field.position")}
              </Box>
              <Box component="dd" data-testid="change-facts-position" sx={{ m: 0, fontSize: 13, lineHeight: 1.5 }}>
                {distance === null ? t("lens.facts.movedUnknown") : t("lens.facts.moved", { distance })}
              </Box>
            </>
          )}
        </Box>
      )}
    </Box>
  );
}
