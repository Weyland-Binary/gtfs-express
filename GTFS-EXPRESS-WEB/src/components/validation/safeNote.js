// The safe repairs that settle a shape's or a trip's distances say what they do to a shape: its geometry stays.
const DISTANCE_RULES = new Set([
  "equal_shape_distance_diff_coordinates",
  "equal_shape_distance_diff_coordinates_distance_below_threshold",
  "decreasing_shape_distance",
  "decreasing_or_equal_stop_time_distance",
  "trip_distance_exceeds_shape_distance",
  "trip_distance_exceeds_shape_distance_below_threshold",
]);

/** The note a rule the safe repairs settle is shown with. */
export const safeNoteKey = (ruleCode) => (DISTANCE_RULES.has(ruleCode) ? "validation.note.safe.distances" : "validation.note.safe");
