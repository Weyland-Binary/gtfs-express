/**
 * The validator's findings on a shape that the shape editor corrects: « Corriger » opens the Tracés tab's editor on
 * the shape, with the reported trip's stops, at the place the validator names.
 */
import { NAVIGATE_EVENT } from "../../utils/appEvents";

// A finding that names a place along the shape: the editor's kind of finding there, and the field holding the place.
const PLACED = {
  stops_match_shape_out_of_order: { kind: "out_of_order", at: "match1" },
  stop_too_far_from_shape: { kind: "off_trace", at: "match" },
  stop_too_far_from_shape_using_user_distance: { kind: "off_trace", at: "match" },
  stop_has_too_many_matches_for_shape: { kind: "off_trace", at: "match" },
};
// The other findings on a shape or on its distances: the editor opens on the shape. A shape no trip follows has its
// own correction (unused_shapes).
const ON_SHAPE = new Set([
  ...Object.keys(PLACED),
  "decreasing_or_equal_stop_time_distance",
  "decreasing_shape_distance",
  "equal_shape_distance_diff_coordinates",
  "equal_shape_distance_diff_coordinates_distance_below_threshold",
  "equal_shape_distance_same_coordinates",
  "single_shape_point",
  "trip_distance_exceeds_shape_distance",
  "trip_distance_exceeds_shape_distance_below_threshold",
  "trip_with_shape_dist_traveled_but_no_shape_distances",
]);

const number = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);

/** A place as the report carries it (« lat, lon ») or as the validator writes it ([lat, lon], the first of several). */
export const pointOf = (value) => {
  let v = value;
  const pair = typeof v === "string" ? v.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/) : null;
  if (pair) v = [Number(pair[1]), Number(pair[2])];
  else if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (Array.isArray(v) && v.length && (Array.isArray(v[0]) || (v[0] && typeof v[0] === "object"))) return pointOf(v[0]);
  const [lat, lon] = Array.isArray(v) ? [number(v[0]), number(v[1])] : v && typeof v === "object" ? [number(v.latitude ?? v.lat), number(v.longitude ?? v.lon ?? v.lng)] : [NaN, NaN];
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0) ? { lat, lon } : null;
};

/** Where the editor opens for a finding, or null when the shape editor is not its correction. */
export const shapeTargetOf = (ruleCode, context) => {
  if (!ON_SHAPE.has(ruleCode) || !context || typeof context !== "object") return null;
  const shapeId = context.shapeId ? String(context.shapeId) : null;
  const tripId = context.tripId ? String(context.tripId) : null;
  if (!shapeId && !tripId) return null;
  const placed = PLACED[ruleCode];
  const point = placed ? pointOf(context[placed.at]) : null;
  return { shapeId, tripId, lead: point ? { kind: placed.kind, ...point } : null };
};

export const isShapeRule = (ruleCode) => ON_SHAPE.has(ruleCode);

export const openShapeFinding = (target) => window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { target: "shape_studio", edit: true, ...target } }));
