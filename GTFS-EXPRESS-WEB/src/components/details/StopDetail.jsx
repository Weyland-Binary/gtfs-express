import React, { useEffect, useRef, useState } from "react";
import { Box, Typography, IconButton, Tooltip, Alert, Button, Link, LinearProgress } from "@mui/material";
import { useTheme } from "@mui/material/styles";
import PlaceIcon from "@mui/icons-material/Place";
import PrintOutlinedIcon from "@mui/icons-material/PrintOutlined";
import { askSheetFor } from "../sheets/sheetPrefs";
import AccessibleIcon from "@mui/icons-material/Accessible";
import NotAccessibleIcon from "@mui/icons-material/NotAccessible";
import DirectionsBusIcon from "@mui/icons-material/DirectionsBus";
import EditIcon from "@mui/icons-material/Edit";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import AddIcon from "@mui/icons-material/Add";
import AccountBalanceOutlinedIcon from "@mui/icons-material/AccountBalanceOutlined";
import API_BASE_URL from "../../config";
import { useEditMode } from "../../contexts/EditModeContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useExpertMode } from "../../utils/expertMode";
import { useKeyboardShortcut } from "../../contexts/ShortcutsContext";
import EditStopDialog from "../edit/EditStopDialog";
import CascadePreviewDialog from "../edit/CascadePreviewDialog";
import EditTransferDialog from "../edit/EditTransferDialog";
import EditPathwayDialog from "../edit/EditPathwayDialog";

import { fetchWithSession } from "../../utils/sessionManager";
import { editErrorText, editRefusalOf } from "../../utils/editRefusal";
import { readJson, rowsOf } from "../../utils/apiRequest";
import DetailLoadError from "./DetailLoadError";
import GtfsFacts from "./GtfsFacts";
import ChangedFacts from "./ChangedFacts";
import { EntityMark, MetaItem, PanelAction, PanelHead, PanelRow, PanelSection, PanelTone, RowGroupLabel, SectionNote } from "./panelParts";
import RouteIcon from "@mui/icons-material/Route";
import ScheduleIcon from "@mui/icons-material/Schedule";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import AltRouteIcon from "@mui/icons-material/AltRoute";
import { useDetailPanel } from "../../contexts/DetailPanelContext";
import PanelSkeleton from "../common/PanelSkeleton";
import LineBadge from "../common/LineBadge";
import { formatGtfsTime, gtfsTimeToSeconds, hasSeconds } from "../../utils/gtfsTime";
import { durationLabel } from "../../utils/duration";
import { OPEN_SHEETS_EVENT } from "../../utils/appEvents";
import { useReaderDay } from "../../utils/readerSelection";
import { formatYmd } from "../../utils/formatDate";

// A transfer that cannot be made is the one type said in red.
const TRANSFER_TYPE_TONE = {
  0: "text.secondary",
  1: "text.secondary",
  2: "text.secondary",
  3: "error.main",
  4: "text.secondary",
  5: "text.secondary",
};
const PATHWAY_MODES = [1, 2, 3, 4, 5, 6, 7];

const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
};
const secondsNow = () => {
  const d = new Date();
  return d.getHours() * 3600 + d.getMinutes() * 60;
};

// An empty transfer_type is the specification's default, a recommended transfer point.
const transferTypeOf = (row) => (row.transfer_type == null || row.transfer_type === "" ? 0 : Number(row.transfer_type));

/** The end of a transfer or a pathway that is not the stop shown: its id, name and platform. */
const otherEndOf = (row, stopId) => {
  const side = row.from_stop_id === stopId ? "to" : "from";
  return { id: row[`${side}_stop_id`] || null, name: row[`${side}_stop_name`] || "", platform: row[`${side}_platform_code`] || "", trip: row[`${side}_trip_id`] || null };
};

function StopDetail({ stopId, autoEdit = null }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const theme = useTheme();
  const { openPanel, closePanel } = useDetailPanel();
  const { editing, dataVersion, recordEdit, showToast } = useEditMode();
  const { t, language } = useLanguage();
  const [expert] = useExpertMode();
  // The departures are those of the day the reader shows.
  const day = useReaderDay().replace(/-/g, "");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [, setDeleting] = useState(false);
  const [showEarlier, setShowEarlier] = useState(false);
  useEffect(() => setShowEarlier(false), [stopId, day]);

  const [transfers, setTransfers] = useState([]);
  const [transfersLoading, setTransfersLoading] = useState(false);
  const [transferDialogState, setTransferDialogState] = useState(null); // { mode, initial? }

  const [pathways, setPathways] = useState([]);
  const [pathwaysLoading, setPathwaysLoading] = useState(false);
  const [pathwayDialogState, setPathwayDialogState] = useState(null); // { mode, initial? }

  // A failure other than 404 is said as such, with a retry: never « not found » for an entity that may exist.
  const [loadError, setLoadError] = useState(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    setLoading(true);
  }, [stopId]);

  useEffect(() => {
    let cancelled = false;
    fetchWithSession(
      `${API_BASE_URL}/stop_detail/${encodeURIComponent(stopId)}?date=${day}`,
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
  }, [stopId, dataVersion, retryTick, day]);

  useEffect(() => {
    let cancelled = false;
    setTransfersLoading(true);
    fetchWithSession(
      `${API_BASE_URL}/edit/transfers?stop_id=${encodeURIComponent(stopId)}`,
      { cache: "no-store" },
    )
      .then((r) => (r.ok ? r.json() : []))
      .then((body) => {
        if (!cancelled) setTransfers(rowsOf(body));
      })
      .catch(() => {
        if (!cancelled) setTransfers([]);
      })
      .finally(() => {
        if (!cancelled) setTransfersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stopId, dataVersion]);

  useEffect(() => {
    let cancelled = false;
    setPathwaysLoading(true);
    fetchWithSession(
      `${API_BASE_URL}/edit/pathways?stop_id=${encodeURIComponent(stopId)}`,
      { cache: "no-store" },
    )
      .then((r) => (r.ok ? r.json() : []))
      .then((body) => {
        if (!cancelled) setPathways(rowsOf(body));
      })
      .catch(() => {
        if (!cancelled) setPathways([]);
      })
      .finally(() => {
        if (!cancelled) setPathwaysLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stopId, dataVersion]);

  useKeyboardShortcut({
    id: "duplicate-stop-panel",
    keys: ["mod+d"],
    description: t("edit.stop.duplicateTitle"),
    category: "edit",
    when: () => editing && !!data?.stop,
    handler: (e) => {
      e.preventDefault();
      setDuplicateOpen(true);
    },
  });

  // Opened by a list's « Modifier »: its editor opens once the row is read.
  // Each « Modifier » asked from a list is its own request: the same row asked again opens its editor again.
  const autoEdited = useRef(null);
  const loaded = Boolean(data?.stop);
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
  if (!data || !data.stop)
    return (
      <Box p={2}>
        <Alert severity="error">
          stop_id "{stopId}" — {t("detail.notFound")}
        </Alert>
      </Box>
    );

  const { stop, routes, departures, platforms = [], station = null } = data;
  const departuresTotal = data.departures_total ?? departures.length;
  // A station's departures leave from its platforms: each row says which one.
  const isStation = platforms.length > 0;
  const platformLabel = (d) =>
    d.platform_code ? t("detail.stop.platformCode", { code: d.platform_code }) : d.stop_name || d.stop_id;

  // The other end of a transfer or a pathway, named as a passenger reads it; its id beside it with « Expert » on.
  const renderOtherEnd = (row) => {
    const end = otherEndOf(row, stopId);
    const label = [end.name || end.id || end.trip || "—", end.platform ? t("detail.stop.platformCode", { code: end.platform }) : ""].filter(Boolean).join(" · ");
    return (
      <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: 0.75 }}>
        {end.id ? (
          <Link
            component="button"
            type="button"
            underline="hover"
            onClick={() => openPanel("stop", end.id)}
            sx={{ fontSize: 13, fontWeight: 500, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {label}
          </Link>
        ) : (
          <Typography variant="body2" fontSize={13} noWrap>
            {label}
          </Typography>
        )}
        {expert && end.id && end.name && (
          <Typography variant="caption" color="text.secondary" fontFamily="monospace" fontSize={10} noWrap>
            {end.id}
          </Typography>
        )}
      </Box>
    );
  };

  const handleDeleteStop = async () => {
    setDeleting(true);
    try {
      const res = await fetchWithSession(
        `${API_BASE_URL}/edit/stops/${encodeURIComponent(stop.stop_id)}`,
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
        t("edit.stop.deletedToast", { name: stop.stop_name || stop.stop_id }),
        body.validation,
        { entity: "stop", entityId: stop.stop_id },
      );
      setDeleteConfirmOpen(false);
      closePanel();
    } catch (err) {
      showToast(editErrorText(err, t), "error");
    } finally {
      setDeleting(false);
    }
  };

  const showSeconds = hasSeconds(
    departures.map((d) => d.departure_time).filter(Boolean),
  );
  // Today, the list starts at the next departure; the earlier ones are one click away.
  const isToday = (data.departures_date || day) === todayYmd();
  const nowSec = isToday ? secondsNow() : null;
  const earlierCount = isToday ? departures.filter((d) => (gtfsTimeToSeconds(d.departure_time) ?? 0) < nowSec).length : 0;
  const shownDepartures = earlierCount > 0 && !showEarlier ? departures.filter((d) => (gtfsTimeToSeconds(d.departure_time) ?? 0) >= nowSec) : departures;
  const coordinates = `${parseFloat(stop.stop_lat).toFixed(6)}, ${parseFloat(stop.stop_lon).toFixed(6)}`;

  const renderTransferRow = (tr) => {
    const type = transferTypeOf(tr);
    return (
      <PanelRow key={tr.id} testid="stop-transfer-row" sx={{ alignItems: "flex-start", py: 0.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {renderOtherEnd(tr)}
          <Typography sx={{ fontSize: 11.5, color: TRANSFER_TYPE_TONE[type] || "text.secondary", lineHeight: 1.4 }}>
            {type in TRANSFER_TYPE_TONE ? t(`transfers.type.${type}`) : String(tr.transfer_type)}
          </Typography>
        </Box>
        {durationLabel(tr.min_transfer_time) && (
          <Typography sx={{ fontSize: 12, color: "text.secondary", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", lineHeight: "20px" }}>
            {durationLabel(tr.min_transfer_time)}
          </Typography>
        )}
        {editing && (
          <PanelAction title={t("transfers.dialogTitleEdit")} icon={EditIcon} onClick={() => setTransferDialogState({ mode: "edit", initial: tr })} />
        )}
      </PanelRow>
    );
  };

  const renderPathwayRow = (pw) => {
    const both = Number(pw.is_bidirectional) === 1;
    return (
      <PanelRow key={pw.pathway_id} testid="stop-pathway-row" sx={{ alignItems: "flex-start", py: 0.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {renderOtherEnd(pw)}
          {pw.pathway_mode != null && pw.pathway_mode !== "" && (
            <Typography sx={{ fontSize: 11.5, color: "text.secondary", lineHeight: 1.4 }}>
              {PATHWAY_MODES.includes(Number(pw.pathway_mode)) ? t(`pathways.mode.${Number(pw.pathway_mode)}`) : String(pw.pathway_mode)}
            </Typography>
          )}
        </Box>
        <Typography
          role="img"
          aria-label={both ? t("pathways.isBidirectional") : t("pathways.oneWay")}
          title={both ? t("pathways.isBidirectional") : t("pathways.oneWay")}
          sx={{ fontSize: 13, color: "text.secondary", lineHeight: "20px" }}
        >
          {both ? "↔" : "→"}
        </Typography>
        {editing && (
          <PanelAction title={t("pathways.dialogTitleEdit")} icon={EditIcon} onClick={() => setPathwayDialogState({ mode: "edit", initial: pw })} />
        )}
      </PanelRow>
    );
  };

  // Rows from this stop first, then those toward it, each group named.
  const byEnd = (rows, render, fromKey, toKey) => {
    const fromStop = rows.filter((r) => r.from_stop_id === stopId);
    const toStop = rows.filter((r) => r.to_stop_id === stopId && r.from_stop_id !== stopId);
    return (
      <>
        {fromStop.length > 0 && (
          <>
            <RowGroupLabel>{t(fromKey)}</RowGroupLabel>
            {fromStop.map(render)}
          </>
        )}
        {toStop.length > 0 && (
          <>
            <RowGroupLabel>{t(toKey)}</RowGroupLabel>
            {toStop.map(render)}
          </>
        )}
      </>
    );
  };

  const accessibility =
    stop.wheelchair_boarding === "1" ? (
      <MetaItem icon={AccessibleIcon} tone="success.main">{t("detail.stop.accessible")}</MetaItem>
    ) : stop.wheelchair_boarding === "2" ? (
      <MetaItem icon={NotAccessibleIcon} testid="stop-not-accessible">{t("detail.stop.notAccessible")}</MetaItem>
    ) : null;

  return (
    <PanelTone.Provider value={theme.palette.entities?.stop}>
    <Box>
      <PanelHead
        testid="stop-head"
        leading={<EntityMark icon={PlaceIcon} />}
        title={stop.stop_name || stop.stop_id}
        actions={
          <>
            <PanelAction
              title={t("documents.stopPoster")}
              icon={PrintOutlinedIcon}
              testid="stop-print-poster"
              onClick={() => {
                askSheetFor(stop.stop_id);
                window.dispatchEvent(new CustomEvent(OPEN_SHEETS_EVENT));
              }}
            />
            {editing && (
              <>
                <PanelAction title={t("edit.stop.editTooltip")} icon={EditIcon} testid="stop-detail-edit" onClick={() => setEditOpen(true)} />
                <PanelAction title={t("edit.stop.duplicateTitle")} icon={ContentCopyIcon} onClick={() => setDuplicateOpen(true)} />
                <PanelAction title={t("edit.stop.deleteTooltip")} icon={DeleteOutlineIcon} tone="danger" onClick={() => setDeleteConfirmOpen(true)} />
              </>
            )}
          </>
        }
        meta={
          stop.stop_code || accessibility || station || expert ? (
            <>
              {stop.stop_code && <MetaItem>{t("detail.stop.code", { code: stop.stop_code })}</MetaItem>}
              {accessibility}
              {station && (
                <MetaItem icon={AccountBalanceOutlinedIcon} testid="stop-parent-station" onClick={() => openPanel("stop", station.stop_id)} title={t("detail.stop.station")}>
                  {station.stop_name || station.stop_id}
                </MetaItem>
              )}
              {expert && <MetaItem mono>{stop.stop_id}</MetaItem>}
              {expert && (
                <MetaItem mono>
                  {coordinates}
                  <Tooltip title={t("stop.copyCoordinate")} disableInteractive>
                    <IconButton
                      size="small"
                      onClick={() => {
                        navigator.clipboard.writeText(coordinates);
                        showToast(t("stop.coordinateCopied", { value: coordinates }), "success");
                      }}
                      aria-label={t("stop.copyCoordinate")}
                      sx={{ p: 0.25, ml: 0.25, color: "text.secondary", verticalAlign: "-3px" }}
                    >
                      <ContentCopyIcon sx={{ fontSize: 13 }} />
                    </IconButton>
                  </Tooltip>
                </MetaItem>
              )}
            </>
          ) : null
        }
      >
        <GtfsFacts kind="stop" row={stop} />
        <ChangedFacts kind="stop" id={stop.stop_id} row={stop} />
      </PanelHead>

      {routes.length > 0 && (
        <PanelSection icon={RouteIcon} title={t("detail.section.lines")} count={routes.length} testid="stop-lines" flush>
          {routes.map((r) => (
            <PanelRow key={r.route_id} onClick={() => openPanel("route", r.route_id)}>
              <LineBadge route={r} size="sm" />
              <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 13 }}>
                {r.route_long_name || (expert ? r.route_id : "")}
              </Typography>
            </PanelRow>
          ))}
        </PanelSection>
      )}

      {isStation && (
        <PanelSection id="stop-platforms" icon={PlaceIcon} title={t("detail.section.platforms")} count={platforms.length} testid="stop-platforms" foldable flush>
          {platforms.map((p) => (
            <PanelRow key={p.stop_id} onClick={() => openPanel("stop", p.stop_id)}>
              <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 13 }}>
                {p.stop_name || p.stop_id}
              </Typography>
              <Typography noWrap sx={{ fontSize: 12, color: "text.secondary" }}>
                {p.platform_code ? t("detail.stop.platformCode", { code: p.platform_code }) : expert ? p.stop_id : ""}
              </Typography>
            </PanelRow>
          ))}
        </PanelSection>
      )}

      <PanelSection
        icon={ScheduleIcon}
        title={t("detail.section.departures", { date: formatYmd(data.departures_date || day, language, "weekday") })}
        titleTestid="stop-departures-title"
        count={departuresTotal}
        testid="stop-departures"
        flush
      >
        {earlierCount > 0 && (
          <PanelRow onClick={() => setShowEarlier((v) => !v)} testid="stop-departures-earlier" dense sx={{ color: "primary.main", fontSize: 12.5, fontWeight: 600 }}>
            {showEarlier ? t("detail.stop.hideEarlier") : t("detail.stop.earlier", { count: earlierCount })}
          </PanelRow>
        )}
        {shownDepartures.map((d, i) => (
          <PanelRow key={`${d.trip_id}-${i}`} testid="stop-departure" dense onClick={() => openPanel("trip", d.trip_id)}>
            <Typography
              component="span"
              title={d.estimated ? t("detail.stop.estimatedTime") : undefined}
              sx={{ width: showSeconds ? 64 : 46, flexShrink: 0, fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: d.estimated ? "text.secondary" : "primary.main" }}
            >
              {d.estimated ? "≈ " : ""}
              {formatGtfsTime(d.departure_time, { seconds: showSeconds })}
            </Typography>
            {d.route_short_name ? <LineBadge route={d} size="xs" /> : <DirectionsBusIcon sx={{ fontSize: 14, color: "text.secondary" }} />}
            <Typography component="span" noWrap title={expert ? d.trip_id : undefined} sx={{ flex: 1, minWidth: 0, fontSize: 13, color: "text.secondary" }}>
              {d.trip_headsign || d.last_stop_name || (expert ? d.trip_id : "")}
            </Typography>
            {isStation && (
              <Typography component="span" noWrap sx={{ fontSize: 12, fontWeight: 600, color: "text.secondary", maxWidth: 110 }}>
                {platformLabel(d)}
              </Typography>
            )}
          </PanelRow>
        ))}
        {isToday && shownDepartures.length === 0 && departures.length > 0 && <SectionNote>{t("detail.stop.noMoreToday")}</SectionNote>}
        {departures.length < departuresTotal && (
          <SectionNote testid="stop-departures-cut">{t("detail.stop.departuresCut", { shown: departures.length, count: departuresTotal })}</SectionNote>
        )}
      </PanelSection>

      {(editing || transfers.length > 0) && (
        <PanelSection
          id="stop-transfers"
          icon={SwapHorizIcon}
          title={t("transfers.sectionTitle")}
          count={transfers.length}
          testid="stop-transfers"
          foldable
          flush
          actions={
            editing && (
              <Button size="small" startIcon={<AddIcon sx={{ fontSize: "16px !important" }} />} onClick={() => setTransferDialogState({ mode: "create" })} sx={{ py: 0, minHeight: 26, fontSize: 12, textTransform: "none", fontWeight: 600 }}>
                {transfers.length === 0 ? t("transfers.addFirstBtn") : t("transfers.addBtn")}
              </Button>
            )
          }
        >
          {transfersLoading && <LinearProgress sx={{ mx: 2, my: 1 }} />}
          {!transfersLoading && transfers.length === 0 && <SectionNote>{t("transfers.emptyState")}</SectionNote>}
          {!transfersLoading && transfers.length > 0 && byEnd(transfers, renderTransferRow, "transfers.fromHeading", "transfers.toHeading")}
        </PanelSection>
      )}

      {(editing || pathways.length > 0) && (
        <PanelSection
          id="stop-pathways"
          icon={AltRouteIcon}
          title={t("pathways.sectionTitle")}
          count={pathways.length}
          testid="stop-pathways"
          foldable
          flush
          actions={
            editing && (
              <Button size="small" startIcon={<AddIcon sx={{ fontSize: "16px !important" }} />} onClick={() => setPathwayDialogState({ mode: "create" })} sx={{ py: 0, minHeight: 26, fontSize: 12, textTransform: "none", fontWeight: 600 }}>
                {t("pathways.addBtn")}
              </Button>
            )
          }
        >
          {pathwaysLoading && <LinearProgress sx={{ mx: 2, my: 1 }} />}
          {!pathwaysLoading && pathways.length === 0 && <SectionNote>{t("pathways.emptyState")}</SectionNote>}
          {!pathwaysLoading && pathways.length > 0 && byEnd(pathways, renderPathwayRow, "pathways.fromHeading", "pathways.toHeading")}
        </PanelSection>
      )}

      <EditStopDialog
        open={editOpen}
        stop={stop}
        onClose={() => setEditOpen(false)}
      />

      <EditStopDialog
        open={duplicateOpen}
        stop={stop}
        mode="duplicate"
        onClose={() => setDuplicateOpen(false)}
        onCreated={(newStop) => {
          setDuplicateOpen(false);
          if (newStop?.stop_id) openPanel("stop", newStop.stop_id);
        }}
      />

      <CascadePreviewDialog
        open={deleteConfirmOpen}
        entity="stop"
        entityId={stop.stop_id}
        entityLabel={stop.stop_name || stop.stop_id}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDeleteStop}
      />

      {transferDialogState && (
        <EditTransferDialog
          open
          mode={transferDialogState.mode}
          initial={transferDialogState.initial}
          contextStopId={transferDialogState.mode === "create" ? stopId : undefined}
          onClose={() => setTransferDialogState(null)}
          onSaved={() => setTransferDialogState(null)}
        />
      )}

      {pathwayDialogState && (
        <EditPathwayDialog
          open
          mode={pathwayDialogState.mode}
          initial={pathwayDialogState.initial}
          contextStopId={pathwayDialogState.mode === "create" ? stopId : undefined}
          onClose={() => setPathwayDialogState(null)}
          onSaved={() => setPathwayDialogState(null)}
        />
      )}
    </Box>
    </PanelTone.Provider>
  );
}

export default StopDetail;
