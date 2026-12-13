import React from "react";
import Box from "@mui/material/Box";
import Skeleton from "@mui/material/Skeleton";

// Loading placeholder with a detail panel's silhouette (its head, its meta line, a section of rows), so the panel
// does not collapse to a spinner while its data loads.
const PanelSkeleton = () => (
  <Box data-testid="panel-skeleton">
    <Box sx={{ px: 2, pt: 1.75, pb: 1.5, borderBottom: 1, borderColor: "divider" }}>
      <Box display="flex" gap={1.25} alignItems="center">
        <Skeleton variant="rounded" width={32} height={32} sx={{ borderRadius: 1.5 }} />
        <Skeleton variant="text" width="58%" sx={{ fontSize: 20 }} />
      </Box>
      <Skeleton variant="text" width="44%" sx={{ fontSize: 13, mt: 0.5 }} />
      <Box display="grid" gridTemplateColumns="34% 1fr" columnGap={1.5} mt={1}>
        {[0, 1, 2].map((i) => (
          <React.Fragment key={i}>
            <Skeleton variant="text" width="80%" sx={{ fontSize: 13 }} />
            <Skeleton variant="text" width={i === 1 ? "40%" : "65%"} sx={{ fontSize: 13 }} />
          </React.Fragment>
        ))}
      </Box>
    </Box>
    {[5, 8].map((rows, s) => (
      <Box key={s} sx={{ px: 2, py: 1, borderBottom: 1, borderColor: "divider" }}>
        <Skeleton variant="text" width={90} sx={{ fontSize: 11, mb: 0.5 }} />
        {Array.from({ length: rows }, (_, i) => (
          <Box key={i} display="flex" gap={1.25} alignItems="center" height={28}>
            <Skeleton variant="rounded" width={28} height={16} />
            <Skeleton variant="text" width={`${55 + ((i * 17) % 35)}%`} sx={{ fontSize: 13 }} />
          </Box>
        ))}
      </Box>
    ))}
  </Box>
);

export default PanelSkeleton;
