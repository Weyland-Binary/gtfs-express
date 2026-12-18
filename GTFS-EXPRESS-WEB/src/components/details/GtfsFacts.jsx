import React from "react";
import { Box, Link, Tooltip, Typography } from "@mui/material";
import { useLanguage } from "../../contexts/LanguageContext";
import { useExpertMode } from "../../utils/expertMode";
import { factsOf } from "./detailFacts";
import { PanelSection } from "./panelParts";

const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

/**
 * The filled fields of a row in plain words, one label and value per line; nothing drawn when there are none.
 * With `title`, a foldable section of its own (the line's operator); without, bare rows for a panel's head.
 */
export default function GtfsFacts({ kind, row, title = null, testid = null }) {
  const { t, language } = useLanguage();
  const [expert] = useExpertMode();
  const facts = factsOf(kind, row, { t, expert, language });
  if (!facts.length) return null;
  const list = (
    <Box
      component="dl"
      aria-label={title ? undefined : t("detail.facts.title")}
      data-testid={title ? undefined : testid || `${kind}-facts`}
      sx={{ m: 0, mt: title ? 0 : 1.25, display: "grid", gridTemplateColumns: "minmax(96px, 34%) minmax(0, 1fr)", columnGap: 1.5, rowGap: 0.5, alignItems: "baseline" }}
    >
      {facts.map((f) => (
        <React.Fragment key={f.field}>
          <Box component="dt" sx={{ m: 0, minWidth: 0, fontSize: 12.5, lineHeight: 1.5, color: "text.secondary" }}>
            {f.label}
            {expert && (
              <Typography component="span" sx={{ display: "block", fontSize: 10.5, fontFamily: MONO, color: "text.disabled", lineHeight: 1.3 }}>
                {f.field}
              </Typography>
            )}
          </Box>
          <Box component="dd" data-testid={`facts-${f.field}`} sx={{ m: 0, minWidth: 0, fontSize: 13, lineHeight: 1.5, color: "text.primary", overflowWrap: "anywhere" }}>
            {f.href ? (
              <Tooltip title={f.raw} placement="top-start" disableInteractive>
                <Link href={f.href} target={f.href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" underline="hover">
                  {f.value}
                </Link>
              </Tooltip>
            ) : (
              f.value
            )}
            {expert && f.value !== f.raw && !f.href && (
              <Typography component="span" sx={{ ml: 0.75, fontSize: 11, fontFamily: MONO, color: "text.disabled" }}>
                {f.raw}
              </Typography>
            )}
          </Box>
        </React.Fragment>
      ))}
    </Box>
  );
  if (!title) return list;
  return (
    <PanelSection id={`facts-${kind}`} title={title} foldable testid={testid || `${kind}-facts`}>
      {list}
    </PanelSection>
  );
}
