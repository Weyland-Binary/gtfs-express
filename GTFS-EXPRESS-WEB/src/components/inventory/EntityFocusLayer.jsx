/**
 * The line, stop, trip or shape the side panel shows, drawn over the network's map and brought into view beside the
 * panel (GET /inventory/:kind/:id/geometry): a path no shape gives is joined straight and dashed, the stop asked
 * ringed. Says whether it draws something, so the map can grey the rest. `yielded`: another line is hovered, drawn
 * alone meanwhile; the row comes back once it is let go, the view untouched.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { CircleMarker, Polyline, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import { alpha, useTheme } from "@mui/material/styles";
import API_BASE_URL from "../../config";
import { fetchWithSession } from "../../utils/sessionManager";
import { useDetailPanel } from "../../contexts/DetailPanelContext";
import { useEditMode } from "../../contexts/EditModeContext";

const KINDS = { stop: "stops", route: "routes", trip: "trips", shape: "shapes" };
const SETTLE_MS = 140;
const MARGIN = 40;

// The width of the map the side panel lies over once in place (its slide's transform aside): what is drawn is brought
// into view beside it, and a panel beside the map, not over it, takes nothing.
const coveredBy = (el) => {
  const panel = document.querySelector("[data-side-panel]");
  if (!panel) return 0;
  const box = el.getBoundingClientRect();
  const left = window.innerWidth - panel.offsetWidth;
  const covered = Math.max(0, Math.min(box.right, window.innerWidth) - Math.max(left, box.left));
  return covered > box.width / 2 ? 0 : covered;
};

/** The geometry's kind of what the side panel shows, null when it draws nothing on the map. */
export const focusKindOf = (entity, panelOpen) => (panelOpen && entity ? KINDS[entity.type] || null : null);

export default function EntityFocusLayer({ onFocus, yielded = false }) {
  const theme = useTheme();
  const map = useMap();
  const { entity, panelOpen, openPanel } = useDetailPanel();
  const { dataVersion } = useEditMode();
  const kind = focusKindOf(entity, panelOpen);
  const id = kind ? entity.id : null;
  const [geo, setGeo] = useState(null);

  useEffect(() => {
    if (!kind || id == null) {
      setGeo(null);
      return undefined;
    }
    let live = true;
    fetchWithSession(`${API_BASE_URL}/inventory/${kind}/${encodeURIComponent(id)}/geometry`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => live && setGeo(body && body.kind === kind && body.id === id ? body : null))
      .catch(() => live && setGeo(null));
    return () => {
      live = false;
    };
  }, [kind, id, dataVersion]);

  const drawn = Boolean(geo && (geo.lines.length || geo.stops.length));
  useEffect(() => {
    onFocus?.(drawn);
  }, [drawn, onFocus]);
  useEffect(() => () => onFocus?.(false), [onFocus]);

  // Brought into view once per row shown, not again after an edit of it; a map hidden behind a list or another tab
  // brings it back once shown again, and a map resized (the panel docking beside it) frames it again at its new size.
  const shown = useRef(null);
  const sizeRef = useRef(null);
  const settling = useRef(null);
  const bringIntoView = useCallback(
    (animate) => {
      const el = map.getContainer();
      if (!geo || !drawn || !el.clientWidth || !el.clientHeight) return;
      const key = `${geo.kind}|${geo.id}`;
      if (shown.current === key) return;
      shown.current = key;
      map.invalidateSize();
      const points = [...geo.lines.flatMap((l) => l.points), ...geo.stops.map((s) => [s.lat, s.lon])];
      const options = { paddingTopLeft: [MARGIN, MARGIN], paddingBottomRight: [coveredBy(el) + MARGIN, MARGIN], maxZoom: geo.kind === "stops" ? 17 : 16 };
      if (animate) map.flyToBounds(L.latLngBounds(points), { ...options, duration: 0.6 });
      else map.fitBounds(L.latLngBounds(points), { ...options, animate: false });
    },
    [geo, drawn, map],
  );
  useEffect(() => bringIntoView(true), [bringIntoView]);
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return undefined;
    // Shown again, the row is there at once; resized (a panel sliding in beside the map), it is flown to once the size
    // settles, never jumped to at each step of the slide.
    const observer = new ResizeObserver(() => {
      const el = map.getContainer();
      const size = el.clientWidth && el.clientHeight ? `${el.clientWidth}x${el.clientHeight}` : null;
      const wasHidden = sizeRef.current === null;
      if (size !== sizeRef.current) shown.current = null;
      sizeRef.current = size;
      clearTimeout(settling.current);
      if (!size) return;
      if (wasHidden) bringIntoView(false);
      else settling.current = setTimeout(() => bringIntoView(true), SETTLE_MS);
    });
    observer.observe(map.getContainer());
    return () => {
      observer.disconnect();
      clearTimeout(settling.current);
    };
  }, [map, bringIntoView]);
  useEffect(() => {
    if (!kind) shown.current = null;
  }, [kind]);

  if (!drawn || yielded) return null;
  const primary = theme.palette.primary.main;
  const ground = theme.palette.background.paper;
  const ink = theme.palette.text.primary;
  return (
    <>
      {geo.lines.map((l, i) => (
        <Polyline key={`fc-${i}`} positions={l.points} interactive={false} pathOptions={{ color: ground, weight: 10, opacity: 0.95, lineCap: "round", lineJoin: "round" }} />
      ))}
      {geo.lines.map((l, i) => (
        <Polyline
          key={`fl-${i}`}
          positions={l.points}
          interactive={false}
          pathOptions={{ color: l.color ? `#${l.color}` : primary, weight: 6, opacity: 1, lineCap: "round", lineJoin: "round", dashArray: l.drawn ? null : "2 10" }}
        />
      ))}
      {geo.stops.map((s) =>
        s.focus ? (
          <React.Fragment key={`fs-${s.id}`}>
            <CircleMarker center={[s.lat, s.lon]} radius={18} interactive={false} pathOptions={{ color: primary, weight: 0, fillColor: primary, fillOpacity: 0.16 }} />
            <CircleMarker center={[s.lat, s.lon]} radius={8} pathOptions={{ color: primary, weight: 3, fillColor: ground, fillOpacity: 1 }}>
              <Tooltip direction="top" offset={[0, -10]}>
                {s.name}
              </Tooltip>
            </CircleMarker>
          </React.Fragment>
        ) : (
          <CircleMarker
            key={`fs-${s.id}`}
            center={[s.lat, s.lon]}
            radius={5}
            pathOptions={{ color: alpha(ink, 0.85), weight: 2, fillColor: ground, fillOpacity: 1 }}
            eventHandlers={{ click: () => openPanel("stop", s.id) }}
          >
            <Tooltip direction="top" offset={[0, -6]}>
              {s.name}
            </Tooltip>
          </CircleMarker>
        ),
      )}
    </>
  );
}
