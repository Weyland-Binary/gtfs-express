import React, { useState, useEffect, useCallback } from "react";
import { Box, Typography, Button, Alert, Dialog, DialogContent, DialogActions, CircularProgress } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import TimelineIcon from "@mui/icons-material/Timeline";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import RouteIcon from "@mui/icons-material/Route";
import VerifiedIcon from "@mui/icons-material/Verified";
import API_BASE_URL from "../../config";
import { fetchWithSession } from "../../utils/sessionManager";
import { editErrorText, editRefusalOf } from "../../utils/editRefusal";
import { useEditMode } from "../../contexts/EditModeContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useDetailPanel } from "../../contexts/DetailPanelContext";
import ShapeForkDialog from "../edit/ShapeForkDialog";
import DialogHeader from "../common/DialogHeader";
import PanelSkeleton from "../common/PanelSkeleton";
import { EntityMark, MetaItem, PanelAction, PanelHead, PanelRow, PanelSection, PanelTone, SectionNote } from "./panelParts";
import DirectionsBusIcon from "@mui/icons-material/DirectionsBus";
import { EDIT_SHAPE_EVENT } from "../../utils/appEvents";

const TRIP_DISPLAY_LIMIT = 10;
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

function ShapeDetail({ shapeId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [forkOpen, setForkOpen] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResults, setValidationResults] = useState(null);
  const [fetchError, setFetchError] = useState(null); // "not_found" | "not_edit_mode" | null

  const theme = useTheme();
  const { editing, dataVersion, recordEdit, showToast } = useEditMode();
  const { t } = useLanguage();
  const { openPanel, closePanel } = useDetailPanel();

  // The spinner only when the shape changes; a refetch on dataVersion is silent.
  useEffect(() => {
    setLoading(true);
    setValidationResults(null);
    setFetchError(null);
  }, [shapeId]);

  useEffect(() => {
    setValidationResults(null);
  }, [dataVersion]);

  useEffect(() => {
    let cancelled = false;
    // In edit mode the edit endpoint gives richer data; the read endpoint always answers.
    const url = editing
      ? `${API_BASE_URL}/edit/shapes/${encodeURIComponent(shapeId)}`
      : `${API_BASE_URL}/shape_detail/${encodeURIComponent(shapeId)}`;
    fetchWithSession(url, { cache: "no-store" })
      .then((r) => {
        if (r.ok) return r.json();
        if (r.status === 404) {
          if (!cancelled) setFetchError("not_found");
        } else {
          if (!cancelled) setFetchError("not_edit_mode");
        }
        return null;
      })
      .then((d) => {
        if (cancelled) return;
        if (d) {
          setData(d);
          setFetchError(null);
        } else {
          setData(null);
        }
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setFetchError("not_found");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shapeId, dataVersion, editing]);

  const handleDelete = useCallback(async () => {
    setDeleting(true);
    try {
      const res = await fetchWithSession(
        `${API_BASE_URL}/edit/shapes/${encodeURIComponent(shapeId)}`,
        { method: "DELETE" },
      );
      const body = await res.json();
      if (!res.ok) {
        showToast(editRefusalOf(res.status, body, t).text, "error");
        setDeleteConfirmOpen(false);
        return;
      }
      recordEdit(t("edit.shape.deletedToast", { id: shapeId }), body.validation, {
        entity: "shape",
        entityId: shapeId,
      });
      setDeleteConfirmOpen(false);
      closePanel();
    } catch (err) {
      showToast(editErrorText(err, t), "error");
    } finally {
      setDeleting(false);
    }
  }, [shapeId, recordEdit, showToast, closePanel, t]);

  const handleValidate = useCallback(async () => {
    setValidating(true);
    setValidationResults(null);
    try {
      const res = await fetchWithSession(
        `${API_BASE_URL}/edit/shapes/${encodeURIComponent(shapeId)}/validate`,
      );
      const body = await res.json();
      if (!res.ok) {
        showToast(editRefusalOf(res.status, body, t).text, "error");
        return;
      }
      setValidationResults(body);
    } catch (err) {
      showToast(editErrorText(err, t), "error");
    } finally {
      setValidating(false);
    }
  }, [shapeId, showToast, t]);

  const handleEditOnMap = useCallback(() => {
    // The shape editor needs the line for the shape's context (stops, other shapes): the first trip's route.
    const routeId = data?.trips?.find((tr) => tr.route_id)?.route_id || null;
    window.dispatchEvent(
      new CustomEvent(EDIT_SHAPE_EVENT, { detail: { shapeId, routeId } }),
    );
  }, [shapeId, data]);

  if (loading) return <PanelSkeleton />;

  const shapeColor = theme.palette.entities?.shape;
  const head = (meta, actions) => (
    <PanelHead
      testid="shape-head"
      leading={<EntityMark icon={TimelineIcon} />}
      title={shapeId}
      titleSx={{ fontFamily: MONO, fontSize: 15.5, fontWeight: 600 }}
      actions={actions}
      meta={meta}
    />
  );

  // Data unavailable: not in edit mode, a 404 or a fetch error.
  if (!data) {
    const isNotFound = fetchError === "not_found";
    return (
      <PanelTone.Provider value={shapeColor}>
      <Box>
        {head(null, null)}
        <Box p={2}>
          {isNotFound ? (
            <Alert severity="error">{t("edit.shape.notFound", { id: shapeId })}</Alert>
          ) : (
            <Alert severity="info" icon={<EditIcon fontSize="small" />}>
              {t("edit.shape.editModeRequired")}
            </Alert>
          )}
        </Box>
      </Box>
      </PanelTone.Provider>
    );
  }

  const { points, trips = [], point_count, total_distance_m } = data;
  const distanceKm = total_distance_m != null ? (total_distance_m / 1000).toFixed(2) : null;
  const displayedTrips = trips.slice(0, TRIP_DISPLAY_LIMIT);
  const hiddenTripCount = trips.length - displayedTrips.length;
  const routeIds = [...new Set(trips.map((tr) => tr.route_id).filter(Boolean))];

  return (
    <PanelTone.Provider value={shapeColor}>
    <Box>
      {head(
        <>
          <MetaItem>{`${point_count ?? points?.length ?? 0} ${t("edit.shape.points")}`}</MetaItem>
          {distanceKm !== null && <MetaItem tone="text.primary">{`${distanceKm} km`}</MetaItem>}
          {trips.length > 0 && <MetaItem>{`${trips.length} ${t("edit.trip.shapeTrips")}`}</MetaItem>}
        </>,
        editing && (
          <>
            <PanelAction title={t("edit.shape.editOnMapTooltip")} icon={EditIcon} onClick={handleEditOnMap} />
            {trips.length > 1 && <PanelAction title={t("edit.shape.forkTooltip")} icon={CallSplitIcon} onClick={() => setForkOpen(true)} />}
            <PanelAction title={t("edit.shape.deleteTooltip")} icon={DeleteIcon} tone="danger" onClick={() => setDeleteConfirmOpen(true)} />
          </>
        ),
      )}

      {routeIds.length > 0 && (
        <PanelSection icon={RouteIcon} title={routeIds.length === 1 ? t("detail.shape.parentRoute") : t("detail.shape.parentRoutes")} count={routeIds.length > 1 ? routeIds.length : null} flush>
          {routeIds.map((rid) => (
            <PanelRow key={rid} dense onClick={() => openPanel("route", rid)}>
              <RouteIcon sx={{ fontSize: 15, color: "text.secondary" }} />
              <Typography component="span" noWrap sx={{ flex: 1, minWidth: 0, fontSize: 12.5, fontFamily: MONO }}>
                {rid}
              </Typography>
            </PanelRow>
          ))}
        </PanelSection>
      )}

      {trips.length === 0 && (
        <Box sx={{ p: 2, borderBottom: 1, borderColor: "divider" }}>
          <Alert severity="warning">{t("edit.shape.noTrips")}</Alert>
        </Box>
      )}

      {trips.length > 0 && (
        <PanelSection id="shape-trips" icon={DirectionsBusIcon} title={t("edit.shape.linkedTrips")} count={trips.length} foldable flush>
          {trips.length > 1 && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, px: 2, pb: 0.5 }}>
              <WarningAmberIcon sx={{ fontSize: 15, color: "warning.main" }} />
              <Typography sx={{ fontSize: 12, color: "text.secondary" }}>{t("edit.shape.sharedWarning", { count: trips.length })}</Typography>
            </Box>
          )}
          {displayedTrips.map((trip) => (
            <PanelRow key={trip.trip_id} onClick={() => openPanel("trip", trip.trip_id)} sx={{ py: 0.5 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: "flex", alignItems: "baseline", gap: 1, minWidth: 0 }}>
                  <Typography component="span" noWrap sx={{ fontSize: 12.5, fontWeight: 600, fontFamily: MONO, flexShrink: 0, maxWidth: "50%" }}>
                    {trip.trip_id}
                  </Typography>
                  {trip.trip_headsign && (
                    <Typography component="span" noWrap sx={{ fontSize: 13, color: "text.secondary", minWidth: 0 }}>
                      {trip.trip_headsign}
                    </Typography>
                  )}
                </Box>
                {trip.route_id && (
                  <Typography noWrap sx={{ fontSize: 11, color: "text.disabled", fontFamily: MONO }}>
                    route_id: {trip.route_id}
                    {trip.service_id ? ` · service_id: ${trip.service_id}` : ""}
                  </Typography>
                )}
              </Box>
            </PanelRow>
          ))}
          {hiddenTripCount > 0 && <SectionNote>{t("edit.shape.andMoreTrips", { n: hiddenTripCount })}</SectionNote>}
        </PanelSection>
      )}

      {editing && (
        <PanelSection
          icon={VerifiedIcon}
          title={t("edit.shape.validationTitle")}
          flush
          actions={
            <Button
              size="small"
              onClick={handleValidate}
              disabled={validating}
              startIcon={validating ? <CircularProgress size={13} /> : <VerifiedIcon sx={{ fontSize: "16px !important" }} />}
              sx={{ py: 0, minHeight: 26, fontSize: 12, textTransform: "none", fontWeight: 600 }}
            >
              {t("edit.shape.checkProximity")}
            </Button>
          }
        >
          {validationResults &&
            (Array.isArray(validationResults.results) && validationResults.results.length > 0 ? (
              validationResults.results.map((item, i) => {
                const isOk = !item.warning;
                return (
                  <PanelRow key={i} dense>
                    {isOk ? <CheckCircleIcon sx={{ fontSize: 15, color: "success.main" }} /> : <WarningAmberIcon sx={{ fontSize: 15, color: "warning.main" }} />}
                    <Typography component="span" noWrap sx={{ flex: 1, minWidth: 0, fontSize: 13 }}>
                      {item.stop_name || item.stop_id}
                      {item.stop_id && item.stop_name ? (
                        <Typography component="span" sx={{ ml: 0.75, fontSize: 11, fontFamily: MONO, color: "text.disabled" }}>
                          {item.stop_id}
                        </Typography>
                      ) : null}
                    </Typography>
                    {!isOk && item.distance_m != null && (
                      <Typography component="span" sx={{ fontSize: 12, fontWeight: 600, color: "warning.main", fontVariantNumeric: "tabular-nums" }}>
                        {`${Math.round(item.distance_m)} m`}
                      </Typography>
                    )}
                  </PanelRow>
                );
              })
            ) : (
              <SectionNote>{t("edit.shape.noValidationResults")}</SectionNote>
            ))}
        </PanelSection>
      )}

      <Dialog
        open={deleteConfirmOpen}
        onClose={() => !deleting && setDeleteConfirmOpen(false)}
        maxWidth="xs"
      >
        <DialogHeader
          tone="error"
          title={t("edit.shape.deleteTitle")}
          onClose={() => setDeleteConfirmOpen(false)}
          closeDisabled={deleting}
        />
        <DialogContent>
          <Alert severity="warning" sx={{ mt: 1 }}>
            <Typography variant="body2" gutterBottom>
              {t("edit.shape.deleteConfirm", { id: shapeId })}
            </Typography>
            {trips.length > 0 && (
              <Typography variant="body2" fontWeight={600} sx={{ mt: 0.5 }}>
                {t("edit.shape.deleteLinkedTrips", { count: trips.length })}
              </Typography>
            )}
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => setDeleteConfirmOpen(false)}
            disabled={deleting}
            color="inherit"
          >
            {t("app.cancel")}
          </Button>
          <Button
            onClick={handleDelete}
            variant="contained"
            color="error"
            disabled={deleting}
            startIcon={deleting ? <CircularProgress size={14} /> : null}
          >
            {t("app.delete")}
          </Button>
        </DialogActions>
      </Dialog>

      <ShapeForkDialog
        open={forkOpen}
        shapeId={shapeId}
        trips={trips}
        onClose={() => setForkOpen(false)}
        onForked={() => setForkOpen(false)}
      />
    </Box>
    </PanelTone.Provider>
  );
}

export default ShapeDetail;
