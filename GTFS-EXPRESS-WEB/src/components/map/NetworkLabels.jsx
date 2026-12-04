/**
 * Words written on the overview's map: the names of the places in view once the map is close enough to read them, and
 * the number of the line hovered in the list, set on its shape where the view shows it. Placed again when the view
 * settles, never under the pointer's way (not interactive).
 */
import React, { useMemo, useState } from "react";
import { Marker, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";

// From this zoom a station's name is written; from the platforms' zoom a plain stop's too.
export const STATION_LABELS_ZOOM = 15;
export const STOP_LABELS_ZOOM = 16;
// More names than this in one view are no longer read: the first placed are kept.
const MAX_LABELS = 140;
// Two stops of one name this close are one place (the two kerbs of a street): named once, between them.
const SAME_PLACE_DEG = 0.0015;
const CHAR_PX = 6.3;
const LABEL_HEIGHT = 16;

const useViewTick = () => {
  const [tick, setTick] = useState(0);
  useMapEvents({ moveend: () => setTick((n) => n + 1) });
  return tick;
};

// Built as an element, never as HTML: a stop's name is the feed's text.
const textIcon = (className, text, anchor) => {
  const el = document.createElement("span");
  el.textContent = text;
  return L.divIcon({ className, html: el, iconSize: null, iconAnchor: anchor });
};

const placesOf = (stops) => {
  const byName = new Map();
  const places = [];
  for (const stop of stops) {
    const name = String(stop.stop_name ?? "").trim();
    if (!name) continue;
    const near = (byName.get(name) || []).find((p) => Math.abs(p.lat - stop.lat) < SAME_PLACE_DEG && Math.abs(p.lon - stop.lon) < SAME_PLACE_DEG);
    if (near) {
      near.n += 1;
      near.lat += (stop.lat - near.lat) / near.n;
      near.lon += (stop.lon - near.lon) / near.n;
      continue;
    }
    const place = { key: stop.stop_id, name, lat: stop.lat, lon: stop.lon, n: 1 };
    places.push(place);
    byName.set(name, [...(byName.get(name) || []), place]);
  }
  return places;
};

/** `gap`: px from a place's centre to its name, past the dot drawn there. */
export const PlaceLabels = React.memo(function PlaceLabels({ stations, loose, zoom, stationGap, stopGap }) {
  const map = useMap();
  const tick = useViewTick();
  const stationPlaces = useMemo(() => placesOf(stations), [stations]);
  const stopPlaces = useMemo(() => placesOf(loose), [loose]);

  const placed = useMemo(() => {
    if (zoom < STATION_LABELS_ZOOM) return [];
    const view = map.getBounds().pad(0.05);
    const boxes = [];
    const out = [];
    const tryPlace = (place, gap) => {
      if (!view.contains([place.lat, place.lon])) return;
      const p = map.latLngToContainerPoint([place.lat, place.lon]);
      const box = { x: p.x + gap, y: p.y - LABEL_HEIGHT / 2, w: place.name.length * CHAR_PX + 4, h: LABEL_HEIGHT };
      if (boxes.some((b) => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h)) return;
      boxes.push(box);
      out.push({ ...place, gap });
    };
    for (const place of stationPlaces) {
      if (out.length >= MAX_LABELS) break;
      tryPlace(place, stationGap);
    }
    if (zoom >= STOP_LABELS_ZOOM)
      for (const place of stopPlaces) {
        if (out.length >= MAX_LABELS) break;
        tryPlace(place, stopGap);
      }
    return out;
    // `tick`: the view settled somewhere else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, tick, zoom, stationPlaces, stopPlaces, stationGap, stopGap]);

  const icons = useMemo(() => new Map(), []);
  const iconOf = (place) => {
    const key = `${place.gap}|${place.name}`;
    if (!icons.has(key)) icons.set(key, textIcon("shapes-map-place-label", place.name, [-place.gap, LABEL_HEIGHT / 2]));
    return icons.get(key);
  };

  return placed.map((place) => <Marker key={`pl-${place.key}`} position={[place.lat, place.lon]} icon={iconOf(place)} interactive={false} keyboard={false} />);
});

/** The line's number on its shape, at the point of it nearest the view's centre; nothing when none is in view. */
export function LineNumberBadge({ shapes, routeId, name, bg, fg }) {
  const map = useMap();
  const tick = useViewTick();
  const at = useMemo(() => {
    const view = map.getBounds().pad(-0.1);
    const centre = map.getCenter();
    let best = null;
    let bestDist = Infinity;
    for (const shape of shapes) {
      if (shape.routeId !== routeId) continue;
      for (const [lat, lon] of shape.points) {
        if (!view.contains([lat, lon])) continue;
        const d = (lat - centre.lat) ** 2 + (lon - centre.lng) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = [lat, lon];
        }
      }
    }
    return best;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, tick, shapes, routeId]);
  const icon = useMemo(() => {
    const made = textIcon("shapes-map-line-number", name, [0, 0]);
    made.options.html.style.setProperty("--line-bg", bg);
    made.options.html.style.setProperty("--line-fg", fg);
    return made;
  }, [name, bg, fg]);
  if (!at) return null;
  return <Marker position={at} icon={icon} interactive={false} keyboard={false} zIndexOffset={1000} />;
}
