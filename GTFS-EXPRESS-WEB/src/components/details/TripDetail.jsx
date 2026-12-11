import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Box,
  Typography,
  Chip,
  CircularProgress,
  Button,
  Alert,
  Dialog,
  Link,
  LinearProgress,
  DialogContent,
  DialogContentText,
  DialogActions,
} from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import DirectionsBusIcon from "@mui/icons-material/DirectionsBus";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import AddIcon from "@mui/icons-material/Add";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import TimelineIcon from "@mui/icons-material/Timeline";
import API_BASE_URL from "../../config";
import { fetchWithSession } from "../../utils/sessionManager";
import { editErrorText, editRefusalOf } from "../../utils/editRefusal";
import { readJson } from "../../utils/apiRequest";
import DetailLoadError from "./DetailLoadError";
import GtfsFacts from "./GtfsFacts";
import { stopTimeNotesOf } from "./detailFacts";
import { EntityMark, MetaItem, PanelAction, PanelHead, PanelRow, PanelSection, PanelTone } from "./panelParts";
import PlaceIcon from "@mui/icons-material/Place";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import { panelSurface } from "../common/ground";
import { useDetailPanel } from "../../contexts/DetailPanelContext";
import { useEditMode } from "../../contexts/EditModeContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { readerSelection, selectInReader } from "../../utils/readerSelection";
import { useExpertMode } from "../../utils/expertMode";
import { useKeyboardShortcut } from "../../contexts/ShortcutsContext";
import EditTripDialog from "../edit/EditTripDialog";
import CascadePreviewDialog from "../edit/CascadePreviewDialog";
import EditFrequencyDialog from "../edit/EditFrequencyDialog";
import InsertStopDialog from "../edit/InsertStopDialog";
import PanelSkeleton from "../common/PanelSkeleton";
import DialogHeader from "../common/DialogHeader";
import { formatGtfsTime, hasSeconds } from "../../utils/gtfsTime";
import { lineBadgeColors, readableOn } from "../../utils/lineColors";
import { countWords } from "../../utils/countWords";
import { durationLabel } from "../../utils/duration";

function TripDetail({ tripId, autoEdit = null }) {
  const [data, setData] = useState(null);
  // The trip read is on the line and direction shown: the reader follows the panel, to the direction a trip writing
  // none is read in.
  const shownRouteId = data?.trip?.route_id || null;
  const ownDirection = data?.trip?.direction_id ?? null;
  const shownDirection = ownDirection == null || ownDirection === "" ? data?.inferred_direction_id ?? null : ownDirection;
  useEffect(() => {
    if (!shownRouteId) return;
    const sel = readerSelection();
    const dir = shownDirection == null || shownDirection === "" ? null : String(shownDirection);
    if (shownRouteId !== sel.routeId || (dir != null && dir !== sel.directionId)) selectInReader({ routeId: shownRouteId, directionId: dir });
  }, [shownRouteId, shownDirection]);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [, setDeleting] = useState(false);
  const [insertStopOpen, setInsertStopOpen] = useState(false);

  const [frequencies, setFrequencies] = useState([]);
  const [freqLoading, setFreqLoading] = useState(false);
  const [freqDialogOpen, setFreqDialogOpen] = useState(false);
  const [freqDialogMode, setFreqDialogMode] = useState("create");
  const [freqEditTarget, setFreqEditTarget] = useState(null);
  const [freqDeleteTarget, setFreqDeleteTarget] = useState(null);
  const [freqDeleting, setFreqDeleting] = useState(false);

  const theme = useTheme();
  const { openPanel } = useDetailPanel();
  const { editing, dataVersion, recordEdit, showToast } = useEditMode();
  const { t } = useLanguage();
  const [expert] = useExpertMode();

  // A failure other than 404 is said as such, with a retry: never « not found » for an entity that may exist.
  const [loadError, setLoadError] = useState(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    setLoading(true);
  }, [tripId]);

  useEffect(() => {
    let cancelled = false;
    fetchWithSession(
      `${API_BASE_URL}/trip_detail/${encodeURIComponent(tripId)}`,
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
  }, [tripId, dataVersion, retryTick]);

  // The trip's frequencies, read apart: a 404 or an error gives an empty list.
  useEffect(() => {
    let cancelled = false;
    setFreqLoading(true);
    fetchWithSession(
      `${API_BASE_URL}/edit/frequencies/${encodeURIComponent(tripId)}`,
      { cache: "no-store" },
    )
      .then((r) => {
        if (!r.ok) return [];
        return r.json();
      })
      .then((rows) => {
        if (!cancelled) setFrequencies(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setFrequencies([]);
      })
      .finally(() => {
        if (!cancelled) setFreqLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tripId, dataVersion]);

  const handleDeleteFrequency = useCallback(async () => {
    if (!freqDeleteTarget) return;
    setFreqDeleting(true);
    try {
      const res = await fetchWithSession(
        `${API_BASE_URL}/edit/frequencies/${encodeURIComponent(tripId)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ start_time: freqDeleteTarget.start_time }),
        },
      );
      const body = await res.json();
      if (!res.ok) {
        showToast(editRefusalOf(res.status, body, t).text, "error");
        return;
      }
      recordEdit(t("frequency.deletedToast"), body.validation, {
        entity: "frequency",
        entityId: `${tripId}:${freqDeleteTarget.start_time}`,
      });
      setFreqDeleteTarget(null);
    } catch (err) {
      showToast(editErrorText(err, t), "error");
    } finally {
      setFreqDeleting(false);
    }
  }, [tripId, freqDeleteTarget, recordEdit, showToast, t]);

  const handleDeleteTrip = useCallback(async () => {
    setDeleting(true);
    try {
      const res = await fetchWithSession(
        `${API_BASE_URL}/edit/trips/${encodeURIComponent(tripId)}`,
        { method: "DELETE" },
      );
      const body = await res.json();
      if (!res.ok) {
        showToast(editRefusalOf(res.status, body, t).text, "error");
        return;
      }
      recordEdit(
        t("edit.trip.deletedToast", {
          id: tripId,
          stopTimes: body.cascade?.stop_times || 0,
        }),
        body.validation,
        { entity: "trip", entityId: tripId },
      );
      if (data?.route?.route_id) {
        openPanel("route", data.route.route_id);
      }
    } catch (err) {
      showToast(editErrorText(err, t), "error");
    } finally {
      setDeleting(false);
      setDeleteConfirm(false);
    }
  }, [tripId, data, recordEdit, showToast, openPanel, t]);

  useKeyboardShortcut({
    id: "duplicate-trip-panel",
    keys: ["mod+d"],
    description: t("edit.trip.duplicateTooltip"),
    category: "edit",
    when: () => editing && !!data?.trip,
    handler: (e) => {
      e.preventDefault();
      setDuplicateOpen(true);
    },
  });

  // Opened by a list's « Modifier »: its editor opens once the row is read.
  // Each « Modifier » asked from a list is its own request: the same row asked again opens its editor again.
  const autoEdited = useRef(null);
  const loaded = Boolean(data?.trip);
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
  if (!data || !data.trip)
    return (
      <Box p={2}>
        <Alert severity="error">
          trip_id "{tripId}" — {t("detail.notFound")}
        </Alert>
      </Box>
    );

  const { trip, route, stop_sequence } = data;
  const { bg: routeColor } = lineBadgeColors(route);
  // The line's colour where it is drawn on the panel: a pale or white line would not show there.
  const lineInk = readableOn(panelSurface(theme), routeColor);
  const first = stop_sequence[0];
  const last = stop_sequence[stop_sequence.length - 1];
  const showSeconds = hasSeconds(
    stop_sequence.flatMap((st) =>
      [st.arrival_time, st.departure_time].filter(Boolean),
    ),
  );
  // A headway that is no length of time is shown as the feed writes it.
  const headwayOf = (secs) => (Number(secs) > 0 ? durationLabel(secs) : String(secs ?? ""));

  const routeName = route ? [route.route_short_name, route.route_long_name].filter(Boolean).join(" — ") || t("detail.entity.route") : "";

  return (
    <PanelTone.Provider value={lineInk}>
    <Box>
      <PanelHead
        testid="trip-head"
        accent={lineInk}
        tint={routeColor}
        leading={<EntityMark icon={DirectionsBusIcon} />}
        title={trip.trip_headsign || last?.stop_name || t("detail.entity.trip")}
        subtitle={
          route ? (
            <Link component="button" type="button" underline="hover" onClick={() => openPanel("route", route.route_id)} sx={{ fontSize: 13, color: "text.secondary", textAlign: "left" }}>
              {routeName}
            </Link>
          ) : null
        }
        actions={
          editing && (
            <>
              <PanelAction title={t("edit.trip.editTooltip")} icon={EditIcon} onClick={() => setEditOpen(true)} />
              <PanelAction title={t("edit.trip.duplicateTooltip")} icon={ContentCopyIcon} onClick={() => setDuplicateOpen(true)} />
              <PanelAction title={t("edit.trip.deleteTooltip")} icon={DeleteIcon} tone="danger" onClick={() => setDeleteConfirm(true)} />
            </>
          )
        }
        meta={
          <>
            {expert && <MetaItem mono>{trip.trip_id}</MetaItem>}
            {trip.direction_id != null && trip.direction_id !== "" && <MetaItem>{t("detail.direction", { id: trip.direction_id })}</MetaItem>}
            {first && last && (
              <MetaItem testid="trip-times" tone="text.primary">
                {`${formatGtfsTime(first.departure_time, { seconds: showSeconds })} → ${formatGtfsTime(last.arrival_time, { seconds: showSeconds })}`}
              </MetaItem>
            )}
            <MetaItem>{countWords(t, "detail.count.stops", stop_sequence.length)}</MetaItem>
            {trip.service_id && (
              <MetaItem icon={CalendarMonthIcon} onClick={() => openPanel("calendar", trip.service_id)} title={t("detail.entity.calendar")}>
                {trip.service_id}
              </MetaItem>
            )}
            {trip.shape_id && (
              <MetaItem icon={TimelineIcon} mono onClick={() => openPanel("shape", trip.shape_id)} title={t("detail.entity.shape")}>
                {trip.shape_id}
              </MetaItem>
            )}
          </>
        }
      >
        <GtfsFacts kind="trip" row={trip} />
      </PanelHead>

      {(editing || frequencies.length > 0) && (
        <PanelSection
          id="trip-frequencies"
          icon={AccessTimeIcon}
          title={t("frequency.sectionTitle")}
          count={frequencies.length || null}
          testid="trip-frequencies"
          foldable
          actions={
            editing && (
              <Button
                size="small"
                startIcon={<AddIcon sx={{ fontSize: "16px !important" }} />}
                onClick={() => {
                  setFreqDialogMode("create");
                  setFreqEditTarget(null);
                  setFreqDialogOpen(true);
                }}
                sx={{ py: 0, minHeight: 26, fontSize: 12, textTransform: "none", fontWeight: 600 }}
              >
                {t("frequency.addBtn")}
              </Button>
            )
          }
        >
          {freqLoading && <LinearProgress sx={{ my: 1 }} />}
          {!freqLoading && frequencies.length === 0 && (
            <Typography sx={{ fontSize: 12, color: "text.secondary", py: 0.5 }}>{t("frequency.emptyState")}</Typography>
          )}
          {!freqLoading && frequencies.length > 0 && (
            <Box
              component="table"
              sx={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 13,
                fontVariantNumeric: "tabular-nums",
                "& th": { textAlign: "left", fontWeight: 600, color: "text.secondary", fontSize: 11.5, pb: 0.5, whiteSpace: "nowrap" },
                "& td": { height: 28, pr: 1.5, verticalAlign: "middle", borderTop: 1, borderColor: "divider" },
              }}
            >
              <thead>
                <tr>
                  <th>{t("frequency.colStart")}</th>
                  <th>{t("frequency.colEnd")}</th>
                  <th>{t("frequency.colHeadway")}</th>
                  <th>{t("frequency.colExactTimes")}</th>
                  {editing && <th />}
                </tr>
              </thead>
              <tbody>
                {frequencies.map((freq) => (
                  <tr key={freq.start_time}>
                    <td>{formatGtfsTime(freq.start_time)}</td>
                    <td>{formatGtfsTime(freq.end_time)}</td>
                    <td>
                      <Typography component="span" data-testid="trip-headway" sx={{ fontSize: 13, fontWeight: 600, color: "primary.main" }}>
                        {headwayOf(freq.headway_secs)}
                      </Typography>
                    </td>
                    <td>
                      <Typography component="span" sx={{ fontSize: 12, color: "text.secondary" }}>
                        {freq.exact_times != null && String(freq.exact_times) !== "" ? t(`frequency.exactTimes.${freq.exact_times}`) : "—"}
                      </Typography>
                    </td>
                    {editing && (
                      <td style={{ paddingRight: 0, whiteSpace: "nowrap", textAlign: "right" }}>
                        <PanelAction
                          title={t("frequency.editBtn")}
                          icon={EditIcon}
                          onClick={() => {
                            setFreqDialogMode("edit");
                            setFreqEditTarget(freq);
                            setFreqDialogOpen(true);
                          }}
                        />
                        <PanelAction title={t("frequency.deleteBtn")} icon={DeleteIcon} tone="danger" onClick={() => setFreqDeleteTarget(freq)} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Box>
          )}
        </PanelSection>
      )}

      <EditFrequencyDialog
        open={freqDialogOpen}
        onClose={() => {
          setFreqDialogOpen(false);
          setFreqEditTarget(null);
        }}
        mode={freqDialogMode}
        tripId={tripId}
        initial={freqEditTarget}
      />

      <Dialog
        open={!!freqDeleteTarget}
        onClose={() => !freqDeleting && setFreqDeleteTarget(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogHeader
          tone="error"
          title={t("frequency.deleteConfirmTitle")}
          onClose={() => setFreqDeleteTarget(null)}
          closeDisabled={freqDeleting}
        />
        <DialogContent>
          <DialogContentText sx={{ fontSize: "0.875rem" }}>
            {t("frequency.deleteConfirmBody", { tripId })}
          </DialogContentText>
          {freqDeleteTarget && (
            <Box mt={1.5} display="flex" gap={1} flexWrap="wrap">
              <Chip label={freqDeleteTarget.start_time} size="small" sx={{ fontFamily: "monospace" }} />
              <Chip label={`→ ${freqDeleteTarget.end_time}`} size="small" sx={{ fontFamily: "monospace" }} />
              <Chip label={Number(freqDeleteTarget.headway_secs) > 0 ? t("frequency.every", { value: headwayOf(freqDeleteTarget.headway_secs) }) : headwayOf(freqDeleteTarget.headway_secs)} size="small" color="info" />
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setFreqDeleteTarget(null)}
            disabled={freqDeleting}
            color="inherit"
          >
            {t("app.cancel")}
          </Button>
          <Button
            onClick={handleDeleteFrequency}
            variant="contained"
            color="error"
            disabled={freqDeleting}
            startIcon={freqDeleting ? <CircularProgress size={14} /> : null}
          >
            {t("app.delete")}
          </Button>
        </DialogActions>
      </Dialog>

      <PanelSection
        icon={PlaceIcon}
        title={t("trip.stopSequence")}
        count={stop_sequence.length}
        testid="trip-stops"
        flush
        actions={
          editing && (
            <Button
              size="small"
              startIcon={<AddIcon sx={{ fontSize: "16px !important" }} />}
              onClick={() => setInsertStopOpen(true)}
              data-testid="trip-add-stop"
              title={t("schedule.insertStop.tooltip")}
              sx={{ py: 0, minHeight: 26, fontSize: 12, textTransform: "none", fontWeight: 600 }}
            >
              {t("trip.addStop")}
            </Button>
          )
        }
      >
        {stop_sequence.length === 0 && (
          <Box px={2} py={0.5}>
            <Alert severity="info">{t("trip.noStopsHint")}</Alert>
          </Box>
        )}
        {stop_sequence.map((st, i) => {
          const isEnd = i === 0 || i === stop_sequence.length - 1;
          const notes = stopTimeNotesOf(st, { t, tripHeadsign: trip.trip_headsign });
          const time =
            st.arrival_time !== st.departure_time
              ? `${formatGtfsTime(st.arrival_time, { seconds: showSeconds })} → ${formatGtfsTime(st.departure_time, { seconds: showSeconds })}`
              : formatGtfsTime(st.departure_time, { seconds: showSeconds });
          return (
            <PanelRow key={i} testid="trip-stop" onClick={() => openPanel("stop", st.stop_id)} sx={{ alignItems: "stretch", py: 0, minHeight: 30 }}>
              <Box aria-hidden sx={{ width: 10, flexShrink: 0, position: "relative", display: "flex", justifyContent: "center" }}>
                <Box sx={{ position: "absolute", top: i === 0 ? "50%" : 0, bottom: i === stop_sequence.length - 1 ? "50%" : 0, width: 2, bgcolor: alpha(lineInk, 0.35) }} />
                <Box
                  sx={{
                    position: "absolute",
                    top: 11,
                    width: isEnd ? 10 : 8,
                    height: isEnd ? 10 : 8,
                    mt: isEnd ? "-1px" : 0,
                    borderRadius: "50%",
                    bgcolor: isEnd ? lineInk : panelSurface(theme),
                    border: `2px solid ${lineInk}`,
                    boxSizing: "border-box",
                  }}
                />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0, py: 0.6 }}>
                <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
                  <Typography component="span" noWrap sx={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: isEnd ? 600 : 400 }}>
                    {st.stop_name}
                  </Typography>
                  {expert && (
                    <Typography component="span" sx={{ fontSize: 11, color: "text.disabled", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                      #{st.stop_sequence}
                    </Typography>
                  )}
                  <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", color: "primary.main" }}>
                    {time}
                  </Typography>
                </Box>
                {notes.length > 0 && (
                  <Box display="flex" flexWrap="wrap" gap={0.5} mt={0.25} data-testid="trip-stop-notes">
                    {notes.map((n) => (
                      <Box key={n.key} component="span" sx={{ fontSize: 11, lineHeight: 1.6, px: 0.6, borderRadius: 0.75, color: "text.secondary", bgcolor: "action.hover" }}>
                        {n.text}
                      </Box>
                    ))}
                  </Box>
                )}
              </Box>
            </PanelRow>
          );
        })}
      </PanelSection>

      <EditTripDialog
        open={editOpen}
        trip={trip}
        onClose={() => setEditOpen(false)}
      />

      <EditTripDialog
        open={duplicateOpen}
        trip={trip}
        mode="duplicate"
        routeId={route?.route_id}
        serviceId={trip.service_id}
        onClose={() => setDuplicateOpen(false)}
        onCreated={(created) => {
          if (created?.trip_id) openPanel("trip", created.trip_id);
        }}
      />

      <CascadePreviewDialog
        open={deleteConfirm}
        entity="trip"
        entityId={trip.trip_id}
        entityLabel={trip.trip_headsign || trip.trip_id}
        onCancel={() => setDeleteConfirm(false)}
        onConfirm={handleDeleteTrip}
      />

      {/* Insert a stop into this trip — the only way to give a freshly
          created (empty) trip its first stops without the SQL console. */}
      {insertStopOpen && (
        <InsertStopDialog
          open
          onClose={() => setInsertStopOpen(false)}
          tripId={trip.trip_id}
          tripLabel={trip.trip_headsign || trip.trip_id}
          existingStopTimes={stop_sequence}
          stopsMap={Object.fromEntries(
            stop_sequence.map((st) => [st.stop_id, st]),
          )}
        />
      )}
    </Box>
    </PanelTone.Provider>
  );
}

export default TripDetail;
