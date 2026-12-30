import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import {
  LayerGroup,
  MapContainer,
  Polyline,
  CircleMarker,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import CircularProgress from "@mui/material/CircularProgress";
import Box from "@mui/material/Box";
import { alpha, useTheme } from "@mui/material/styles";
import L from "leaflet";
import API_BASE_URL from "../config";
import { fetchWithSession } from "../utils/sessionManager";
import { OVERVIEW_READS, keptOverview, dropOverview } from "../utils/overviewHandoff";
import StopFloatingCard from "./StopFloatingCard";
import { useDetailPanel } from "../contexts/DetailPanelContext";
import { useEditMode } from "../contexts/EditModeContext";
import { useTabShown } from "./app/tabShown";
import { BasemapTileLayer, useBasemap } from "./map/BasemapControl";
import EntityFocusLayer, { focusKindOf } from "./inventory/EntityFocusLayer";
import HoveredLineLayer from "./map/HoveredLineLayer";
import OverviewControl from "./map/OverviewControl";
import { LineNumberBadge, PlaceLabels } from "./map/NetworkLabels";
import { releaseHoveredLine, setHoveredLine, useHoveredFrom, useHoveredLine } from "../utils/hoveredLine";
import { lineBadgeColors } from "../utils/lineColors";

/* Douglas-Peucker, iterative. */
const simplifyDP = (points, tolerance) => {
  const n = points.length;
  if (n < 3) return points;
  const sqTol = tolerance * tolerance;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxSqDist = 0;
    let index = -1;
    const [ax, ay] = points[first];
    const [bx, by] = points[last];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = points[i];
      let sqDist;
      if (lenSq === 0) {
        const ex = px - ax;
        const ey = py - ay;
        sqDist = ex * ex + ey * ey;
      } else {
        const t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
        const tc = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax + tc * dx - px;
        const ey = ay + tc * dy - py;
        sqDist = ex * ex + ey * ey;
      }
      if (sqDist > maxSqDist) {
        maxSqDist = sqDist;
        index = i;
      }
    }
    if (index !== -1 && maxSqDist > sqTol) {
      keep[index] = 1;
      stack.push([first, index]);
      stack.push([index, last]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]);
  return out;
};

// A map under display:none (the overview kept beneath the SQL console) has no size: fitted then, its zoom turns NaN
// and no later resize repairs it.
const hasSize = (map) => {
  const el = map.getContainer?.();
  return !el || (el.clientWidth > 0 && el.clientHeight > 0);
};

const sameBounds = (a, b) => Boolean(a && b && a.equals(b));

// `refit`: the network fitted again whenever its box changes (the overview fitted to the screen, a window resized), and
// whenever the map is shown again after it was hidden (another tab, the overview's lists): the overview is the whole
// network, the view left there a moment of another task. `holdRef.current` true: the view is the side panel's row's,
// brought back and kept through a resize by EntityFocusLayer (the panel docking beside the map narrows it). The view left is announced (`networkrefit`) for the overview button to give back.
export const FitBounds = ({ bounds, refit = false, holdRef = null }) => {
  const map = useMap();
  const boundsRef = useRef(null);
  const fittedRef = useRef(null);
  const sizeRef = useRef(null);
  const hiddenRef = useRef(false);

  useEffect(() => {
    if (!bounds?.isValid()) return;
    boundsRef.current = bounds;
    if (sameBounds(fittedRef.current, bounds)) return;
    // A refitted map hidden now is fitted by its observer once shown.
    if (!refit || hasSize(map)) {
      map.fitBounds(bounds, { padding: refit ? [28, 28] : [0, 0] });
      fittedRef.current = bounds;
    }
  }, [bounds, map, refit]);

  useEffect(() => {
    if (!refit || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => {
      if (!hasSize(map)) {
        hiddenRef.current = true;
        return;
      }
      const returning = hiddenRef.current && fittedRef.current !== null;
      hiddenRef.current = false;
      const el = map.getContainer();
      const size = `${el.clientWidth}x${el.clientHeight}`;
      const sameBox = size === sizeRef.current;
      sizeRef.current = size;
      map.invalidateSize();
      if (!boundsRef.current?.isValid()) return;
      if (holdRef?.current || (!returning && sameBox && sameBounds(fittedRef.current, boundsRef.current))) return;
      const from = { center: map.getCenter(), zoom: map.getZoom() };
      map.fitBounds(boundsRef.current, { padding: [28, 28], animate: false });
      fittedRef.current = boundsRef.current;
      if (returning) map.fire("networkrefit", { from });
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, refit, holdRef]);

  return null;
};

// Below this zoom the network reads as its lines alone.
const STOPS_MIN_ZOOM = 13;

const lineWidthAt = (zoom) => (zoom < 11 ? 2.25 : zoom < 13 ? 3 : zoom < 15 ? 4 : 5.5);
const stopRadiusAt = (zoom) => (zoom < 14 ? 2.5 : zoom < 15 ? 3 : zoom < 16 ? 3.5 : 4.5);
// From this zoom a station's platforms stand apart; below it the station is one stop.
const PLATFORMS_ZOOM = 16;

const ZoomTracker = ({ onZoom }) => {
  const map = useMapEvents({
    zoomend: (e) => onZoom(e.target.getZoom()),
  });
  useEffect(() => {
    onZoom(map.getZoom());
  }, [map, onZoom]);
  return null;
};

/**
 * The stops as a reader of the network sees them: below PLATFORMS_ZOOM a station is one stop, a little stronger than
 * a plain one, its platforms inside it; from there the station is the soft ground its platforms stand on. Markers are
 * made again only when a zoom changes their size.
 */
/**
 * Its children taken off the map and put back as `shown` says, without being made again: thousands of stops leave and
 * come back as a line is hovered at the cost of one redraw, never of their creation.
 */
export function ShownGroup({ shown, children }) {
  const map = useMap();
  const ref = useRef(null);
  useEffect(() => {
    const group = ref.current;
    if (!group) return;
    if (shown && !map.hasLayer(group)) map.addLayer(group);
    if (!shown && map.hasLayer(group)) map.removeLayer(group);
  }, [shown, map]);
  return <LayerGroup ref={ref}>{children}</LayerGroup>;
}

const StopsLayer = React.memo(function StopsLayer({ stations, loose, platforms, detailed, radius, ink, fill, onOver, onOut, onOpen }) {
  const opacity = 1;
  const fillOpacity = 1;
  const handlers = (stop, raise) => ({ mouseover: onOver(stop, raise), mouseout: onOut, click: () => onOpen(stop.stop_id) });
  const dot = { color: alpha(ink, 0.68), weight: 1.5, opacity, fillColor: fill, fillOpacity };
  return (
    <>
      {stations.map((stop) => (
        <CircleMarker
          key={`station-${stop.stop_id}`}
          center={[stop.lat, stop.lon]}
          radius={detailed ? radius + 9 : radius + 1.75}
          pathOptions={
            detailed
              ? { color: alpha(ink, 0.4), weight: 1, dashArray: "3 3", opacity, fillColor: ink, fillOpacity: 0.05 }
              : { color: alpha(ink, 0.88), weight: 2.25, opacity, fillColor: fill, fillOpacity }
          }
          eventHandlers={handlers(stop, !detailed)}
        />
      ))}
      {(detailed ? platforms.concat(loose) : loose).map((stop) => (
        <CircleMarker key={stop.stop_id} center={[stop.lat, stop.lon]} radius={radius} pathOptions={dot} eventHandlers={handlers(stop, true)} />
      ))}
    </>
  );
});

/**
 * The network's lines, each on its casing. Leaflet takes a new `pathOptions` for a new style and paints the whole canvas
 * again: drawn only when what they show changes, they leave the map alone when a stop is hovered or the tab is hidden.
 */
const NetworkLines = React.memo(function NetworkLines({ shapes, lead, isolated, pickable, width, casing, ghost }) {
  // The line in front is drawn last, over the others, which stand in grey behind it: the network kept as context, no
  // colour of its own competing with the line's.
  const ordered = lead ? [...shapes.filter((x) => x.routeId !== lead), ...shapes.filter((x) => x.routeId === lead)] : shapes;
  const isLead = (shape) => lead !== null && shape.routeId === lead;
  const lineStyle = (shape) =>
    isLead(shape)
      ? { color: shape.color, weight: width + 2, opacity: 1 }
      : isolated
        ? { color: ghost, weight: Math.max(1.5, width * 0.6), opacity: 1 }
        : { color: shape.color, weight: width, opacity: 0.92 };
  return (
    <>
      {ordered.map((shape, index) => (
        <Polyline key={`c-${shape.routeId}-${index}`} positions={shape.points} interactive={false} pathOptions={{ color: casing, weight: lineStyle(shape).weight + 2.5, opacity: isolated && !isLead(shape) ? 0 : 0.9, lineCap: "round", lineJoin: "round" }} />
      ))}
      {ordered.map((shape, index) => (
        <Polyline
          // Leaflet reads `interactive` once: a line that stops or starts taking the pointer is made again.
          key={`l-${shape.routeId}-${index}-${pickable}`}
          positions={shape.points}
          interactive={pickable}
          pathOptions={{ ...lineStyle(shape), lineCap: "round", lineJoin: "round" }}
          eventHandlers={
            pickable
              ? {
                  mouseover: () => setHoveredLine(shape.routeId, "map"),
                  mouseout: () => releaseHoveredLine(shape.routeId),
                }
              : undefined
          }
        >
          {pickable && (
            <Tooltip sticky direction="top" offset={[0, -8]} className="shapes-map-line-label">
              {shape.name}
            </Tooltip>
          )}
        </Polyline>
      ))}
    </>
  );
});

// `highlight`: a route_id drawn in front, the others faded; `children`: overlays drawn over the network.
// `interactive` false: a preview, with no pan, zoom, control or stop. `followPanel`: what the side panel shows is drawn
// over the network, the rest faded.
const ShapesMap = ({ height = "360px", agencyId = null, highlight = null, children = null, interactive = true, refit = !interactive, followPanel = false }) => {
  const [focused, setFocused] = useState(false);
  const { openPanel, entity, panelOpen } = useDetailPanel();
  // Shown again, the map brings back the panel's row rather than the whole network.
  const holdRef = useRef(false);
  holdRef.current = followPanel && Boolean(focusKindOf(entity, panelOpen));
  // The network's lines an opening read before the reader showed: drawn at once, without the first read's spinner.
  const [handed] = useState(() => {
    if (agencyId) return null;
    const text = keptOverview(OVERVIEW_READS.shapes);
    try {
      return text ? { text, data: JSON.parse(text) } : null;
    } catch {
      return null;
    }
  });
  const [rawShapes, setRawShapes] = useState(() => handed?.data.shapes || []);
  const [rawStops, setRawStops] = useState(() => handed?.data.stops || []);
  const [routeColors, setRouteColors] = useState(() => handed?.data.routeColors || {});
  const [loading, setLoading] = useState(!handed);
  const [zoom, setZoom] = useState(2);
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const [basemap] = useBasemap();
  const { dataVersion } = useEditMode();
  const shown = useTabShown();
  // The answer drawn: read again after an edit, the same one leaves the map as it stands.
  const answerRef = useRef(handed?.text || null);
  const handedRef = useRef(Boolean(handed));

  // Read again when the network changes, the map shown meanwhile: the spinner is the first read's only.
  useEffect(() => {
    if (handedRef.current) {
      handedRef.current = false;
      dropOverview(OVERVIEW_READS.shapes);
      return undefined;
    }
    let cancelled = false;
    const fetchShapes = async () => {
      try {
        // simplify=1: the server drops what simplifyDP would drop here, so a large network's lines weigh half as much.
        const url = agencyId
          ? `${API_BASE_URL}/all_shapes?simplify=1&agency_id=${encodeURIComponent(agencyId)}`
          : `${API_BASE_URL}/all_shapes?simplify=1`;
        const response = await fetchWithSession(url);
        if (cancelled) return;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();
        if (cancelled || text === answerRef.current) return;
        answerRef.current = text;
        const data = JSON.parse(text);
        setRawShapes(data.shapes || []);
        setRawStops(data.stops || []);
        setRouteColors(data.routeColors || {});
      } catch (error) {
        console.error("Error fetching shapes:", error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchShapes();
    return () => {
      cancelled = true;
    };
  }, [agencyId, dataVersion]);

  /* Simplified once, tolerance about 1 m at the equator. */
  const fallbackRouteColor = theme.palette.routeFallback;
  const shapes = useMemo(() => {
    if (!rawShapes.length) return [];
    return rawShapes.map((shape) => {
      const routeColor = routeColors[shape.route_id]?.route_color;
      return {
        routeId: shape.route_id,
        points: shape.points.length > 200 ? simplifyDP(shape.points, 0.00001) : shape.points,
        color: routeColor ? `#${routeColor}` : fallbackRouteColor,
        name: routeColors[shape.route_id]?.route_short_name || shape.route_id,
      };
    });
  }, [rawShapes, routeColors, fallbackRouteColor]);

  const stops = useMemo(() => {
    if (!rawStops.length) return [];
    return rawStops.map((s) => ({
      ...s,
      lat: parseFloat(s.stop_lat),
      lon: parseFloat(s.stop_lon),
    }));
  }, [rawStops]);
  // Stations (location_type 1) and the places vehicles call at (0 or empty), a platform kept apart when its station is
  // drawn; entrances, nodes and boarding areas are no stop to a reader of the network.
  const { stations, loose, platforms } = useMemo(() => {
    const kind = (s) => String(s.location_type ?? "").trim();
    const located = (s) => Number.isFinite(s.lat) && Number.isFinite(s.lon);
    const stationList = stops.filter((s) => kind(s) === "1" && located(s));
    const stationIds = new Set(stationList.map((s) => s.stop_id));
    const calls = stops.filter((s) => (kind(s) === "" || kind(s) === "0") && located(s));
    const inStation = (s) => stationIds.has(String(s.parent_station ?? "").trim());
    return { stations: stationList, loose: calls.filter((s) => !inStation(s)), platforms: calls.filter(inStation) };
  }, [stops]);

  const networkBounds = useMemo(() => {
    const bounds = L.latLngBounds([]);
    for (const shape of shapes) for (const point of shape.points) bounds.extend(point);
    for (const stop of stops) if (Number.isFinite(stop.lat) && Number.isFinite(stop.lon)) bounds.extend([stop.lat, stop.lon]);
    return bounds;
  }, [shapes, stops]);
  const overviewOf = useCallback(() => (networkBounds.isValid() ? [networkBounds.getSouthWest(), networkBounds.getNorthEast()] : []), [networkBounds]);

  const showStops = interactive && zoom >= STOPS_MIN_ZOOM;

  const [hoveredStop, setHoveredStop] = useState(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const hoverPosRef = useRef({ x: 0, y: 0 });
  // The card stands over the whole page: it leaves with the map hidden behind another tab.
  useEffect(() => {
    if (!shown) setHoveredStop(null);
  }, [shown]);

  useEffect(() => {
    if (!hoveredStop) return;
    const handleMove = (e) => {
      const dx = e.clientX - hoverPosRef.current.x;
      const dy = e.clientY - hoverPosRef.current.y;
      if (dx * dx + dy * dy > 40 * 40) setHoveredStop(null);
    };
    window.addEventListener("pointermove", handleMove);
    return () => window.removeEventListener("pointermove", handleMove);
  }, [hoveredStop]);

  const stopFill = theme.palette.background.paper;
  const stopInk = theme.palette.text.primary;
  const stopHoverRing = theme.palette.primary.main;
  const radius = stopRadiusAt(zoom);
  const width = lineWidthAt(zoom);
  // The casing under each line is the map's own ground, so that crossing lines stay apart.
  const casing = isDark ? alpha(theme.palette.common.black, 0.75) : alpha(theme.palette.common.white, 0.95);
  // A line hovered here or in the overview's list; a preview follows its own `highlight` only.
  const listed = useHoveredLine();
  const hoveredFrom = useHoveredFrom();
  const front = highlight || (interactive ? listed : null);
  // One line at a time stands out: the line hovered, else the line the side panel shows. While the panel shows a row,
  // the other lines take no pointer: a line crossed on the way to the panel would take its place.
  const selecting = holdRef.current;
  const selectedRoute = selecting && entity?.type === "route" && entity.id != null ? String(entity.id) : null;
  const lead = front || selectedRoute;
  const isolated = Boolean(lead) || focused;
  const pickable = interactive && !selecting;

  // A marker keeps its own resting style while hovered, whatever kind of stop it is.
  const handleStopMouseOver = useCallback(
    (stop, raise) => (e) => {
      const marker = e.target;
      if (!marker._restStyle) marker._restStyle = { radius: marker.getRadius(), weight: marker.options.weight, color: marker.options.color };
      marker.setRadius(marker._restStyle.radius + 2);
      marker.setStyle({ weight: 2.5, color: stopHoverRing });
      if (raise) marker.bringToFront();
      const { clientX, clientY } = e.originalEvent;
      hoverPosRef.current = { x: clientX, y: clientY };
      setHoveredStop(stop);
      setMousePos({ x: clientX, y: clientY });
    },
    [stopHoverRing],
  );

  const handleStopMouseOut = useCallback((e) => {
    const marker = e.target;
    const rest = marker._restStyle;
    if (!rest) return;
    marker._restStyle = null;
    marker.setRadius(rest.radius);
    marker.setStyle({ weight: rest.weight, color: rest.color });
  }, []);

  const openStop = useCallback((stopId) => openPanel("stop", stopId), [openPanel]);

  if (loading) {
    return (
      <Box
        display="flex"
        justifyContent="center"
        alignItems="center"
        height={height}
      >
        <CircularProgress />
      </Box>
    );
  }

  const ghost = alpha(theme.palette.grey[500], isDark ? 0.4 : 0.42);
  const leadColor = lead ? shapes.find((x) => x.routeId === lead)?.color || (routeColors[lead]?.route_color ? `#${routeColors[lead].route_color}` : fallbackRouteColor) : null;
  // A line hovered on the map says its number by the pointer; hovered in the list or shown by the panel, on its shape.
  const leadBadge = interactive && lead && !(front && hoveredFrom === "map") ? { name: routeColors[lead]?.route_short_name || lead, ...lineBadgeColors({ route_color: leadColor, route_text_color: routeColors[lead]?.route_text_color }) } : null;
  const detailed = zoom >= PLATFORMS_ZOOM;

  return (
    <Box
      data-faded={isolated}
      sx={{
        height,
        width: "100%",
        "& .leaflet-control-zoom": { border: "none !important", borderRadius: "10px !important", overflow: "hidden", boxShadow: isDark ? "0 4px 14px rgba(0,0,0,0.5)" : "0 4px 14px rgba(15,23,42,0.14)" },
        "& .leaflet-control-zoom a": {
          width: "34px !important",
          height: "34px !important",
          lineHeight: "32px !important",
          fontSize: "18px !important",
          color: `${theme.palette.text.primary} !important`,
          backgroundColor: `${theme.palette.background.paper} !important`,
          borderBottom: `1px solid ${theme.palette.divider} !important`,
          transition: "background-color 150ms",
          "&:hover": { backgroundColor: `${theme.palette.action.hover} !important` },
          "&:last-of-type": { borderBottom: "none !important" },
        },
        "& .shapes-map-place-label": {
          whiteSpace: "nowrap",
          pointerEvents: "none",
          fontSize: "11px",
          fontWeight: 600,
          lineHeight: "16px",
          letterSpacing: "0.01em",
          color: theme.palette.text.primary,
          textShadow: `0 0 2px ${theme.palette.background.paper}, 0 0 3px ${theme.palette.background.paper}, 0 0 4px ${theme.palette.background.paper}`,
          transition: "opacity 150ms",
        },
        "&[data-faded='true'] .shapes-map-place-label": { opacity: 0.3 },
        "& .shapes-map-line-number": { pointerEvents: "none", width: 0, height: 0 },
        "@keyframes shapesMapBadgeIn": { from: { opacity: 0, transform: "translate(-50%, -50%) scale(0.9)" }, to: { opacity: 1, transform: "translate(-50%, -50%) scale(1)" } },
        "& .shapes-map-line-number > span": {
          position: "absolute",
          transform: "translate(-50%, -50%)",
          whiteSpace: "nowrap",
          padding: "1px 7px",
          borderRadius: "6px",
          fontSize: "12px",
          fontWeight: 700,
          lineHeight: "18px",
          color: "var(--line-fg)",
          backgroundColor: "var(--line-bg)",
          border: `2px solid ${theme.palette.background.paper}`,
          boxShadow: isDark ? "0 2px 8px rgba(0,0,0,0.5)" : "0 2px 8px rgba(15,23,42,0.18)",
          animation: "shapesMapBadgeIn 140ms ease-out",
          "@media (prefers-reduced-motion: reduce)": { animation: "none" },
        },
        "& .shapes-map-line-label": { px: 0.75, py: 0.1, fontSize: "0.72rem", fontWeight: 700, color: theme.palette.text.primary, backgroundColor: alpha(theme.palette.background.paper, 0.96), border: `1px solid ${theme.palette.divider}`, borderRadius: "6px", boxShadow: "none", "&::before": { display: "none" } },
      }}
    >
      <MapContainer
        center={[0, 0]}
        zoom={2}
        style={{ height: "100%", width: "100%" }}
        attributionControl
        preferCanvas={true}
        zoomSnap={0.25}
        zoomDelta={0.5}
        wheelPxPerZoomLevel={110}
        wheelDebounceTime={30}
        {...(interactive ? {} : { dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, zoomControl: false })}
      >
        <BasemapTileLayer basemap={basemap} isDark={isDark} />
        <FitBounds bounds={networkBounds} refit={refit} holdRef={holdRef} />
        {interactive && <OverviewControl targetOf={overviewOf} />}
        <ZoomTracker onZoom={setZoom} />
        <NetworkLines shapes={shapes} lead={lead} isolated={isolated} pickable={pickable} width={width} casing={casing} ghost={ghost} />
        {children}
        {showStops && (
          <ShownGroup key={`${radius}|${detailed}`} shown={!isolated}>
          <StopsLayer
            key={`${radius}|${detailed}`}
            stations={stations}
            loose={loose}
            platforms={platforms}
            detailed={detailed}
            radius={radius}
            ink={stopInk}
            fill={stopFill}
            onOver={handleStopMouseOver}
            onOut={handleStopMouseOut}
            onOpen={openStop}
          />
          </ShownGroup>
        )}
        {showStops && <PlaceLabels stations={stations} loose={loose} zoom={zoom} stationGap={detailed ? radius + 12 : radius + 6} stopGap={radius + 4} />}
        {interactive && front && <HoveredLineLayer routeId={front} color={leadColor} radius={radius} dataVersion={dataVersion} />}
        {followPanel && <EntityFocusLayer onFocus={setFocused} yielded={Boolean(front) && front !== selectedRoute} />}
        {leadBadge && <LineNumberBadge shapes={shapes} routeId={lead} name={leadBadge.name} bg={leadBadge.bg} fg={leadBadge.fg} />}
      </MapContainer>
      <StopFloatingCard
        stop={hoveredStop}
        isDark={isDark}
        x={mousePos.x}
        y={mousePos.y}
      />
    </Box>
  );
};

export default ShapesMap;
