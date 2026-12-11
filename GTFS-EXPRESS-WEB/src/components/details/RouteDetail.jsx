import React, { useEffect, useRef, useState } from "react";
import { Box, Typography, IconButton, Tooltip, Alert, Button } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import RouteIcon from "@mui/icons-material/Route";
import EditIcon from "@mui/icons-material/Edit";
import PrintOutlinedIcon from "@mui/icons-material/PrintOutlined";
import InsightsOutlinedIcon from "@mui/icons-material/InsightsOutlined";
import { askOfferFor } from "../../utils/offerAsk";
import { readerSelection, selectInReader } from "../../utils/readerSelection";
import { useExpertMode } from "../../utils/expertMode";
import { openTimetable } from "../../utils/documentsApi";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AddIcon from "@mui/icons-material/Add";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import TimelineIcon from "@mui/icons-material/Timeline";
import GestureIcon from "@mui/icons-material/Gesture";
import { alpha } from "@mui/material/styles";
import { SHAPE_PALETTE } from "../LineMap";
import API_BASE_URL from "../../config";
import { fetchWithSession } from "../../utils/sessionManager";
import { editErrorText, editRefusalOf } from "../../utils/editRefusal";
import { readJson } from "../../utils/apiRequest";
import DetailLoadError from "./DetailLoadError";
import GtfsFacts from "./GtfsFacts";
import ChangedFacts from "./ChangedFacts";
import { EntityMark, MetaItem, PanelAction, PanelHead, PanelRow, PanelSection, PanelTone } from "./panelParts";
import PlaceIcon from "@mui/icons-material/Place";
import SwapVertIcon from "@mui/icons-material/SwapVert";
import { panelSurface } from "../common/ground";
import LineBadge from "../common/LineBadge";
import { useDetailPanel } from "../../contexts/DetailPanelContext";
import { useEditMode } from "../../contexts/EditModeContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useKeyboardShortcut } from "../../contexts/ShortcutsContext";
import EditRouteDialog from "../edit/EditRouteDialog";
import EditTripDialog from "../edit/EditTripDialog";
import EditAgencyDialog from "../edit/EditAgencyDialog";
import CascadePreviewDialog from "../edit/CascadePreviewDialog";
import PanelSkeleton from "../common/PanelSkeleton";
import { lineBadgeColors, readableOn } from "../../utils/lineColors";
import { countWords } from "../../utils/countWords";
import { formatNumber } from "../../utils/formatDate";
import { routeTypeName } from "../../utils/routeType";
import { CREATE_SHAPE_EVENT, OPEN_OFFER_EVENT } from "../../utils/appEvents";

function RouteDetail({ routeId, autoEdit = null }) {
  const [data, setData] = useState(null);
  // The line read is the line shown: the reader follows the panel.
  const shownRouteId = data?.route?.route_id || null;
  useEffect(() => {
    if (shownRouteId && shownRouteId !== readerSelection().routeId) selectInReader({ routeId: shownRouteId, agencyId: data?.route?.agency_id || null });
    // The line alone leads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownRouteId]);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const { openPanel, closePanel } = useDetailPanel();
  const { editing, dataVersion, recordEdit, showToast } = useEditMode();
  const { t, language } = useLanguage();
  const [expert] = useExpertMode();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [, setDeleting] = useState(false);
  const [createTripOpen, setCreateTripOpen] = useState(false);
  const [editAgencyOpen, setEditAgencyOpen] = useState(false);

  // A failure other than 404 is said as such, with a retry: never « not found » for an entity that may exist.
  const [loadError, setLoadError] = useState(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    setLoading(true);
  }, [routeId]);

  useEffect(() => {
    let cancelled = false;
    fetchWithSession(
      `${API_BASE_URL}/route_detail/${encodeURIComponent(routeId)}`,
      { cache: "no-store" },
    )
      .then((r) => readJson(r))
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setData(null);
        setLoadError(err?.status === 404 ? null : err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [routeId, dataVersion, retryTick]);

  useKeyboardShortcut({
    id: "duplicate-route-panel",
    keys: ["mod+d"],
    description: t("edit.route.duplicateTitle"),
    category: "edit",
    when: () => editing && !!data?.route,
    handler: (e) => {
      e.preventDefault();
      setDuplicateOpen(true);
    },
  });

  // Opened by a list's « Modifier »: its editor opens once the row is read.
  // Each « Modifier » asked from a list is its own request: the same row asked again opens its editor again.
  const autoEdited = useRef(null);
  const loaded = Boolean(data?.route);
  useEffect(() => {
    if (!autoEdit || !editing || !loaded || autoEdited.current === autoEdit) return;
    autoEdited.current = autoEdit;
    setEditOpen(true);
  }, [autoEdit, editing, loaded]);

  if (loading) return <PanelSkeleton />;
  if (loadError)
    return (
      <Box p={2}>
        <DetailLoadError error={loadError} onRetry={() => { setLoading(true); setRetryTick((n) => n + 1); }} />
      </Box>
    );
  if (!data || !data.route)
    return (
      <Box p={2}>
        <Alert severity="error">
          route_id "{routeId}" — {t("detail.notFound")}
        </Alert>
      </Box>
    );

  const { route, agency, directions, stops, trip_count, shape_ids = [], shapes_info = [] } = data;
  const { bg: routeColor } = lineBadgeColors(route);
  // The line's colour where it is drawn on the panel: a pale or white line would not show there.
  const lineInk = readableOn(panelSurface(theme), routeColor);
  // A direction the feed does not number has no label; one read from its trips' stops says so, never a number.
  const directionLabel = (id) => (id == null || id === "" ? "" : t("detail.direction", { id }));
  const directionChip = (d) => (d.inferred ? t("detail.directionInferred") : directionLabel(d.direction_id));
  // The Studio knows the directions the feed writes: an inferred one opens it on the whole line, once.
  const studioDirectionOf = (d) => (d?.direction_id != null && !d.inferred ? String(d.direction_id) : null);
  const studioDirections = directions.filter((d, i) => !d.inferred || directions.findIndex((x) => x.inferred) === i);
  const counted = (key, count) => countWords(t, key, count, { count: formatNumber(count, language) });
  const typeName = routeTypeName(t, route.route_type);

  // A direction without a shape: the Studio's dialog opens on it, which draws it along the roads or by hand.
  const openStudioFor = (direction) => {
    window.dispatchEvent(
      new CustomEvent(CREATE_SHAPE_EVENT, {
        detail: { pick: true, routeId: route.route_id, agencyId: route.agency_id, directionId: studioDirectionOf(direction) },
      }),
    );
  };

  const handleDeleteRoute = async () => {
    setDeleting(true);
    try {
      const res = await fetchWithSession(
        `${API_BASE_URL}/edit/routes/${encodeURIComponent(route.route_id)}`,
        { method: "DELETE" },
      );
      const body = await res.json();
      if (!res.ok) {
        showToast(editRefusalOf(res.status, body, t).text, "error");
        setDeleting(false);
        setDeleteConfirmOpen(false);
        return;
      }
      recordEdit(
        t("edit.route.deletedToast", {
          name: route.route_short_name || route.route_id,
        }),
        body.validation,
        { entity: "route", entityId: route.route_id },
      );
      setDeleteConfirmOpen(false);
      closePanel();
    } catch (err) {
      showToast(editErrorText(err, t), "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <PanelTone.Provider value={lineInk}>
    <Box>
      <PanelHead
        testid="route-head"
        accent={lineInk}
        tint={routeColor}
        leading={route.route_short_name ? <LineBadge route={route} size="md" sx={{ minWidth: 32, height: 32, fontSize: 13 }} /> : <EntityMark icon={RouteIcon} color={lineInk} />}
        title={route.route_long_name || (route.route_short_name ? t("detail.route.numbered", { number: route.route_short_name }) : t("detail.entity.route"))}
        subtitle={
          agency ? (
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0 }}>
              <Typography component="span" noWrap sx={{ fontSize: 13, color: "text.secondary" }}>
                {agency.agency_name}
              </Typography>
              {editing && (
                <Tooltip title={t("edit.agency.editTooltip")} disableInteractive>
                  <IconButton size="small" onClick={() => setEditAgencyOpen(true)} aria-label={t("edit.agency.editTooltip")} sx={{ p: 0.25, color: "text.secondary" }}>
                    <EditIcon sx={{ fontSize: 13 }} />
                  </IconButton>
                </Tooltip>
              )}
            </Box>
          ) : null
        }
        actions={
          <>
            <PanelAction title={t("documents.timetable")} icon={PrintOutlinedIcon} testid="route-print-timetable" onClick={() => openTimetable(route.route_id, { lang: language }).catch(() => {})} />
            <PanelAction
              title={t("offer.openLine")}
              icon={InsightsOutlinedIcon}
              testid="route-open-offer"
              onClick={() => {
                askOfferFor(route.route_id);
                window.dispatchEvent(new CustomEvent(OPEN_OFFER_EVENT));
              }}
            />
            {editing && (
              <>
                <PanelAction title={t("edit.route.editTooltip")} icon={EditIcon} onClick={() => setEditOpen(true)} />
                <PanelAction title={t("edit.trip.createTooltip")} icon={AddIcon} onClick={() => setCreateTripOpen(true)} />
                <PanelAction title={t("edit.route.duplicateTitle")} icon={ContentCopyIcon} onClick={() => setDuplicateOpen(true)} />
                <PanelAction title={t("edit.route.deleteTooltip")} icon={DeleteOutlineIcon} tone="danger" onClick={() => setDeleteConfirmOpen(true)} />
              </>
            )}
          </>
        }
        meta={
          <>
            {expert && <MetaItem mono>{route.route_id}</MetaItem>}
            {typeName && <MetaItem>{typeName}</MetaItem>}
            <MetaItem>{counted("detail.count.trips", trip_count)}</MetaItem>
            <MetaItem>{counted("detail.count.stops", stops.length)}</MetaItem>
          </>
        }
      >
        <GtfsFacts kind="route" row={route} />
        <ChangedFacts kind="route" id={route.route_id} row={route} />
      </PanelHead>

      <GtfsFacts kind="agency" row={agency} title={t("detail.facts.agency.title")} />

      <PanelSection icon={SwapVertIcon} title={t("detail.section.directions")} count={directions.length} testid="route-directions" flush>
        {directions.map((d) => (
          <PanelRow key={d.direction_id ?? "null"} testid="route-direction">
            {directionChip(d) && (
              <Typography component="span" sx={{ fontSize: 11.5, fontWeight: 700, color: "text.secondary", whiteSpace: "nowrap", minWidth: 44 }}>
                {directionChip(d)}
              </Typography>
            )}
            <Typography component="span" noWrap title={d.headsigns.join(" / ")} sx={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500 }}>
              {d.headsigns.join(" / ") || "—"}
            </Typography>
            <Typography component="span" sx={{ fontSize: 12, color: "text.secondary", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
              {counted("detail.count.trips", d.trip_count)}
            </Typography>
            {editing && !d.has_shape && shape_ids.length > 0 && (
              <Button
                size="small"
                color="success"
                startIcon={<TimelineIcon sx={{ fontSize: "14px !important" }} />}
                onClick={() => openStudioFor(d)}
                data-testid="route-shape-create"
                sx={{ py: 0, minHeight: 24, fontSize: 11.5, fontWeight: 700, textTransform: "none", whiteSpace: "nowrap" }}
              >
                {t("shapeStudio.pattern.create")}
              </Button>
            )}
          </PanelRow>
        ))}
      </PanelSection>

      {/* No shape at all on the line: the Studio draws them, one direction at a time. */}
      {editing && shape_ids.length === 0 && directions.length > 0 && (
        <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: "divider", background: alpha(theme.palette.success.main, isDark ? 0.08 : 0.05) }}>
          <Box display="flex" alignItems="center" gap={0.75} mb={0.5}>
            <GestureIcon sx={{ fontSize: 17, color: "success.main" }} />
            <Typography sx={{ fontSize: 13, fontWeight: 700, color: "success.main" }}>{t("edit.shape.noShapeTitle")}</Typography>
          </Box>
          <Typography sx={{ fontSize: 12, color: "text.secondary", mb: 1 }}>{t("edit.shape.noShapeHint")}</Typography>
          <Box display="flex" gap={0.75} flexWrap="wrap">
            {studioDirections.map((d) => (
              <Button
                key={`dir-${studioDirectionOf(d) ?? "null"}`}
                size="small"
                variant="contained"
                color="success"
                disableElevation
                startIcon={<TimelineIcon sx={{ fontSize: 14 }} />}
                onClick={() => openStudioFor(d)}
                data-testid="route-shape-create"
                sx={{ fontSize: 12, fontWeight: 600, textTransform: "none" }}
              >
                {[t("shapeStudio.pattern.create"), directionLabel(studioDirectionOf(d))].filter(Boolean).join(" · ")}
              </Button>
            ))}
          </Box>
        </Box>
      )}

      {shape_ids.length > 0 && (
        <PanelSection id="route-shapes" icon={TimelineIcon} title={t("detail.section.shapes")} count={shape_ids.length} testid="route-shapes" foldable flush>
          {(shapes_info.length > 0 ? shapes_info : shape_ids.map((sid) => ({ shape_id: sid, directions: [] }))).map((info, idx) => {
            const swatch = shape_ids.length > 1 ? SHAPE_PALETTE[idx % SHAPE_PALETTE.length] : lineInk;
            const dirLabel = info.directions.map((d) => directionLabel(d)).filter(Boolean).join(", ");
            return (
              <PanelRow
                key={info.shape_id}
                testid="route-shape"
                dense
                onClick={() => openPanel("shape", info.shape_id, { routeId: route.route_id, agencyId: route.agency_id, directionId: info.directions[0] })}
              >
                <Box sx={{ width: 14, height: 4, borderRadius: 2, bgcolor: swatch, flexShrink: 0 }} />
                <Typography component="span" noWrap sx={{ flex: 1, minWidth: 0, fontSize: 12.5, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                  {info.shape_id}
                </Typography>
                {dirLabel && (
                  <Typography component="span" sx={{ fontSize: 12, color: "text.secondary", whiteSpace: "nowrap" }}>
                    {dirLabel}
                  </Typography>
                )}
              </PanelRow>
            );
          })}
        </PanelSection>
      )}

      <PanelSection id="route-stops" icon={PlaceIcon} title={t("detail.section.stops")} count={stops.length} testid="route-stops" foldable flush>
        {stops.map((s) => (
          <PanelRow key={s.stop_id} dense onClick={() => openPanel("stop", s.stop_id)}>
            <Box sx={{ width: 8, height: 8, borderRadius: "50%", border: `2px solid ${lineInk}`, flexShrink: 0 }} />
            <Typography component="span" noWrap sx={{ flex: 1, minWidth: 0, fontSize: 13 }}>
              {s.stop_name || s.stop_id}
            </Typography>
            {expert && s.stop_name && (
              <Typography component="span" noWrap sx={{ fontSize: 11, color: "text.disabled", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                {s.stop_id}
              </Typography>
            )}
          </PanelRow>
        ))}
      </PanelSection>

      <EditRouteDialog
        open={editOpen}
        route={route}
        onClose={() => setEditOpen(false)}
      />

      <EditRouteDialog
        open={duplicateOpen}
        route={route}
        mode="duplicate"
        onClose={() => setDuplicateOpen(false)}
        onCreated={(newRoute) => {
          setDuplicateOpen(false);
          if (newRoute?.route_id) openPanel("route", newRoute.route_id);
        }}
      />

      <EditAgencyDialog
        open={editAgencyOpen}
        agency={agency}
        onClose={() => setEditAgencyOpen(false)}
      />

      <CascadePreviewDialog
        open={deleteConfirmOpen}
        entity="route"
        entityId={route.route_id}
        entityLabel={route.route_short_name || route.route_id}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDeleteRoute}
      />

      <EditTripDialog
        open={createTripOpen}
        mode="create"
        routeId={data?.route?.route_id}
        onClose={() => setCreateTripOpen(false)}
        onCreated={(newTrip) => {
          setCreateTripOpen(false);
          openPanel("trip", newTrip.trip_id);
        }}
      />
    </Box>
    </PanelTone.Provider>
  );
}

export default RouteDetail;
