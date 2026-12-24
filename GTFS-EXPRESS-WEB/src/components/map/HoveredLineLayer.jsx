/**
 * The stops of the line hovered in the overview's list or on its map, ringed in the line's colour over the network
 * faded, and its patterns no shape gives joined straight and dashed (GET /inventory/routes/:id/geometry). Read once a
 * pointer rests a moment, kept for the network's state, never in the pointer's way.
 */
import React, { useEffect, useState } from "react";
import { CircleMarker, Polyline } from "react-leaflet";
import { useTheme } from "@mui/material/styles";
import API_BASE_URL from "../../config";
import { fetchWithSession } from "../../utils/sessionManager";

// A pointer running down the list asks nothing: only the line it rests on.
const REST_MS = 90;
const KEPT = 60;
const kept = new Map();

const keyOf = (routeId, dataVersion) => `${dataVersion}|${routeId}`;

const remember = (key, geo) => {
  kept.delete(key);
  kept.set(key, geo);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value);
};

/** `radius`: the stops' at this zoom; `color`: the line's, a CSS colour. */
export default function HoveredLineLayer({ routeId, color, radius, dataVersion }) {
  const theme = useTheme();
  const key = routeId ? keyOf(routeId, dataVersion) : null;
  const [geo, setGeo] = useState(() => (key ? kept.get(key) || null : null));

  useEffect(() => {
    if (!key) {
      setGeo(null);
      return undefined;
    }
    const known = kept.get(key);
    if (known) {
      setGeo(known);
      return undefined;
    }
    setGeo(null);
    let live = true;
    const timer = setTimeout(() => {
      fetchWithSession(`${API_BASE_URL}/inventory/routes/${encodeURIComponent(routeId)}/geometry`)
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => {
          if (!body || body.id !== routeId) return;
          remember(key, body);
          if (live) setGeo(body);
        })
        .catch(() => {});
    }, REST_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, routeId]);

  if (!geo || geo.id !== routeId) return null;
  const ground = theme.palette.background.paper;
  return (
    <>
      {geo.lines
        .filter((l) => !l.drawn)
        .map((l, i) => (
          <Polyline key={`hl-${i}`} positions={l.points} interactive={false} pathOptions={{ color, weight: 3, opacity: 0.95, dashArray: "2 8", lineCap: "round" }} />
        ))}
      {geo.stops.map((s) => (
        <CircleMarker key={`hs-${s.id}`} center={[s.lat, s.lon]} radius={radius + 1} interactive={false} pathOptions={{ color, weight: 2.5, opacity: 1, fillColor: ground, fillOpacity: 1 }} />
      ))}
    </>
  );
}

export const _forgetHoveredLines = () => kept.clear();
