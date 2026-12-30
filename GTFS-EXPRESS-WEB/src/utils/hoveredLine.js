/**
 * The line a pointer rests on, shared by the overview's list of lines and its map: hovered in one, it stands out in
 * the other. A store outside React so that a hover redraws the map and the two rows concerned, never the overview.
 */
import { useCallback, useSyncExternalStore } from "react";

let hovered = null;
// Where the pointer rests on it: "map" when on its shape, which then says its name itself.
let hoveredFrom = null;
let releasing = null;
const listeners = new Set();
// A pointer going from one line to the next leaves the first just before it enters the second: the release waits
// that long, so the map changes once, not twice (fading every stop of a large network and back).
const RELEASE_MS = 60;

export const getHoveredLine = () => hovered;
export const getHoveredFrom = () => hoveredFrom;

/** `routeId`, or null when the pointer leaves; `from`: "map" or "list". */
export const setHoveredLine = (routeId, from = "list") => {
  clearTimeout(releasing);
  releasing = null;
  const next = routeId == null || routeId === "" ? null : String(routeId);
  const source = next === null ? null : from;
  if (next === hovered && source === hoveredFrom) return;
  hovered = next;
  hoveredFrom = source;
  listeners.forEach((listener) => listener());
};

/** The pointer left `routeId`: let go of it unless another line is hovered meanwhile. */
export const releaseHoveredLine = (routeId) => {
  if (hovered !== String(routeId)) return;
  clearTimeout(releasing);
  releasing = setTimeout(() => {
    releasing = null;
    if (hovered === String(routeId)) setHoveredLine(null);
  }, RELEASE_MS);
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The line hovered, anywhere. */
export const useHoveredLine = () => useSyncExternalStore(subscribe, getHoveredLine, getHoveredLine);

/** Where the line hovered is hovered: "map", "list" or null. */
export const useHoveredFrom = () => useSyncExternalStore(subscribe, getHoveredFrom, getHoveredFrom);

/** Whether `routeId` is the line hovered: a row redrawn only when its own answer changes. */
export const useIsHoveredLine = (routeId) => {
  const read = useCallback(() => hovered !== null && hovered === String(routeId), [routeId]);
  return useSyncExternalStore(subscribe, read, read);
};
