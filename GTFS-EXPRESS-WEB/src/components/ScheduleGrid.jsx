import React, {
  useState,
  useRef,
  useCallback,
  useMemo,
  useEffect,
  memo,
} from "react";
import { DataTable } from "primereact/datatable";
import { Column } from "primereact/column";
import Tooltip from "@mui/material/Tooltip";
import Toast from "./common/Toast";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { Typography, Chip, Collapse, alpha, useTheme } from "@mui/material";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import "./GTFSApp.css";
import DirectionsBusIcon from "@mui/icons-material/DirectionsBus";
import PhoneIcon from "@mui/icons-material/Phone";
import TransferWithinAStationIcon from "@mui/icons-material/TransferWithinAStation";
import BlockIcon from "@mui/icons-material/Block";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import AddLocationAltIcon from "@mui/icons-material/AddLocationAlt";
import KeyboardArrowLeftIcon from "@mui/icons-material/KeyboardArrowLeft";
import KeyboardArrowRightIcon from "@mui/icons-material/KeyboardArrowRight";
import FirstPageIcon from "@mui/icons-material/FirstPage";
import LastPageIcon from "@mui/icons-material/LastPage";
import Stack from "@mui/material/Stack";
import { useDetailPanel } from "../contexts/DetailPanelContext";
import { useLanguage } from "../contexts/LanguageContext";
import { useExpertMode } from "../utils/expertMode";
import { useEditMode } from "../contexts/EditModeContext";
import Popover from "@mui/material/Popover";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import DeleteIcon from "@mui/icons-material/Delete";
import API_BASE_URL from "../config";
import { fetchWithSession } from "../utils/sessionManager";
import { editRefusal, editFailure } from "../utils/editRefusal";
import InsertStopDialog from "./edit/InsertStopDialog";
import EditStopTimeDialog from "./edit/EditStopTimeDialog";
import ShiftTimesDialog from "./edit/ShiftTimesDialog";
import EditTripDialog from "./edit/EditTripDialog";
import CascadePreviewDialog from "./edit/CascadePreviewDialog";
import { useClosedWhenHidden } from "./app/tabShown";
import ScheduleIcon from "@mui/icons-material/Schedule";
import { formatDuration, formatGtfsTime, gtfsTimeToSeconds, hasSeconds, timeOfParts, typedTimeParts } from "../utils/gtfsTime";
import { useFormClose } from "../contexts/DestructiveGuardContext";
import { mergeStopOrder } from "../utils/stopOrder";
import { foldText } from "../utils/searchText";
import { callMarkOf, otherTimeOf, shownChangesOf, shownEditsOf, tripMarkOf, withShownEdits } from "../utils/changeMarks";
import { countWords } from "../utils/countWords";

// ── Segmented time input (HH:MM:SS; GTFS hours may exceed 23 for next-day service)
// Its own state keeps a partial input intact: normalising it with padStart on every keystroke would destroy it.

const SEG_STYLE = {
  width: 26,
  textAlign: "center",
  fontFamily: "'Roboto Mono', 'Consolas', monospace",
  fontSize: "0.9rem",
  fontWeight: 400,
  border: "none",
  outline: "none",
  background: "transparent",
  padding: "5px 0",
  caretColor: "auto",
};

const COLON_STYLE = {
  fontFamily: "'Roboto Mono', 'Consolas', monospace",
  fontSize: "0.9rem",
  fontWeight: 400,
  opacity: 0.3,
  userSelect: "none",
  lineHeight: "32px",
};

const parseTime = (v) => {
  if (!v) return ["", "", ""];
  const parts = v.split(":");
  return [parts[0] || "", parts[1] || "", parts[2] || ""];
};

// What parts a time as a keyboard types it: « 7:05 », « 7h05 », « 7.05 ».
const SEPARATORS = new Set([":", "h", "H", ".", ",", " ", "-", "/"]);
const PART_KEYS = ["schedule.timePart.hours", "schedule.timePart.minutes", "schedule.timePart.seconds"];

/**
 * `onChange(time)`: the time its three parts make ("HH:MM:SS", "" when all are empty), or null while its hours or
 * its minutes are missing. `value` null leaves what is being typed as it is.
 */
const TimeInput = React.memo(({ label, value, onChange, onEnter, autoFocus, theme, t }) => {
  const isDark = theme.palette.mode === "dark";
  // Built once so the key handlers keep their identity.
  const refs = useMemo(() => [React.createRef(), React.createRef(), React.createRef()], []);

  const [segs, setSegs] = useState(() => parseTime(value));
  const segsRef = useRef(segs);
  // What this input last said: a value coming back from the parent that it said itself is no outside change.
  const saidRef = useRef(value);
  // The part a digit was typed in since it took the focus: only there does a separator end the part (« 07:05 » has
  // already moved on after its second digit).
  const typedRef = useRef(null);

  // Sync from the parent only on external changes (e.g. « Copy arrival → departure »).
  React.useEffect(() => {
    if (value === saidRef.current || value == null) return;
    saidRef.current = value;
    segsRef.current = parseTime(value);
    setSegs(segsRef.current);
  }, [value]);

  const write = useCallback((next) => {
    segsRef.current = next;
    setSegs(next);
    const { time } = timeOfParts(next);
    saidRef.current = time;
    onChange(time);
  }, [onChange]);

  const focusPart = useCallback((idx) => {
    refs[idx].current?.focus();
    refs[idx].current?.select();
  }, [refs]);

  const handleChange = useCallback((idx, rawVal) => {
    const next = [...segsRef.current];
    // Two digits a part; minutes and seconds stop at 59, the hours of a service day do not stop at 23.
    const partOf = (digits, at) => (at > 0 && digits.length >= 2 && parseInt(digits.slice(0, 2), 10) > 59 ? "59" : digits.slice(0, 2));
    // A separator after a digit ends its part: what follows it belongs to the next ones.
    const groups = rawVal.split(/\D+/);
    if (groups.length > 1 && groups[0] && idx < 2) {
      let last = idx;
      groups.slice(0, 3 - idx).forEach((digits, k) => {
        if (k > 0 && !digits) return;
        next[idx + k] = partOf(digits, idx + k);
        last = idx + k;
      });
      write(next);
      focusPart(Math.min(2, Math.max(last, idx + 1)));
      return;
    }
    const digits = rawVal.replace(/\D/g, "");
    next[idx] = partOf(digits, idx);
    typedRef.current = digits ? idx : null;
    write(next);
    if (digits.length >= 2 && idx < 2) focusPart(idx + 1);
  }, [write, focusPart]);

  // A whole time pasted fills its three parts, wherever it is pasted.
  const handlePaste = useCallback((e) => {
    const parts = typedTimeParts(e.clipboardData?.getData("text"));
    if (!parts) return;
    e.preventDefault();
    write(parts);
    focusPart(parts[2] ? 2 : 1);
  }, [write, focusPart]);

  const handleKeyDown = useCallback((idx, e) => {
    if (e.key === "Enter") { e.preventDefault(); onEnter?.(); return; }
    if (SEPARATORS.has(e.key)) {
      // The part just typed is over: on to the next one. Anywhere else a separator is nothing.
      e.preventDefault();
      if (typedRef.current === idx && idx < 2) focusPart(idx + 1);
      return;
    }
    // Any other character is no part of a time: it writes nothing, where it would have replaced the part selected.
    if (e.key.length === 1 && !/\d/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      return;
    }
    if (e.key === "ArrowRight" && idx < 2) {
      const input = e.target;
      if (input.selectionStart === input.value.length) {
        e.preventDefault();
        refs[idx + 1].current?.focus();
        refs[idx + 1].current?.setSelectionRange(0, 0);
      }
    }
    if (e.key === "ArrowLeft" && idx > 0) {
      const input = e.target;
      if (input.selectionStart === 0) {
        e.preventDefault();
        const prev = refs[idx - 1].current;
        prev?.focus();
        prev?.setSelectionRange(prev.value.length, prev.value.length);
      }
    }
    if (e.key === "Backspace" && idx > 0) {
      const input = e.target;
      if (input.selectionStart === 0 && input.selectionEnd === 0) {
        e.preventDefault();
        refs[idx - 1].current?.focus();
      }
    }
  }, [onEnter, refs, focusPart]);

  const handleFocus = useCallback((e) => {
    typedRef.current = null;
    e.target.select();
  }, []);

  const borderColor = isDark ? "rgba(255,255,255,0.23)" : "rgba(0,0,0,0.23)";
  const focusBorder = theme.palette.primary.main;

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
      <Typography
        variant="caption"
        sx={{ color: "text.secondary", fontSize: "0.72rem", minWidth: 28 }}
      >
        {label}
      </Typography>
      <Box
        sx={{
          display: "inline-flex",
          alignItems: "center",
          borderBottom: `1.5px solid ${borderColor}`,
          pb: "2px",
          transition: "border-color 0.15s",
          "&:focus-within": { borderColor: focusBorder },
        }}
      >
        {[0, 1, 2].map((idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <span style={COLON_STYLE}>:</span>}
            <input
              ref={refs[idx]}
              value={segs[idx]}
              onChange={(e) => handleChange(idx, e.target.value)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              onPaste={handlePaste}
              onFocus={handleFocus}
              placeholder={["HH", "MM", "SS"][idx]}
              // eslint-disable-next-line jsx-a11y/no-autofocus -- the cell the person just opened for editing
              autoFocus={autoFocus && idx === 0}
              style={{
                ...SEG_STYLE,
                color: isDark ? "rgba(255,255,255,0.87)" : "rgba(0,0,0,0.87)",
              }}
              inputMode="numeric"
              aria-label={`${label} ${t(PART_KEYS[idx])}`}
            />
          </React.Fragment>
        ))}
      </Box>
    </Box>
  );
});

// A stop without a name is known by its id.
const stopLabel = (stop) => stop.stop_name || stop.stop_id;

// What a cell shows of a call, as the stop sheets do: the departure, or the arrival where the trip ends or where no
// departure is written.
const shownTime = (call, ends) => (ends ? call.arrival_time || call.departure_time : call.departure_time || call.arrival_time) || "";

// A time written without its seconds ("7:35") still places its column.
const secondsOf = (time) => gtfsTimeToSeconds(time) ?? gtfsTimeToSeconds(`${time}:00`);
const bySeconds = (a, b) => (a === b ? 0 : a == null ? 1 : b == null ? -1 : a - b);

// The length of what every trip id starts with, cut back to a separator: past it an id tells its trip apart.
const sharedPrefixLength = (ids) => {
  if (ids.length < 2) return 0;
  let shared = ids[0].length;
  for (const id of ids) {
    let i = 0;
    while (i < shared && id[i] === ids[0][i]) i += 1;
    shared = i;
  }
  while (shared > 0 && /[\p{L}\p{N}]/u.test(ids[0][shared - 1])) shared -= 1;
  return shared;
};

const TRIP_REF_STYLE = {
  maxWidth: 72,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: "0.62rem",
  fontWeight: 500,
  letterSpacing: 0,
  textTransform: "none",
  opacity: 0.85,
};

// PrimeReact does not virtualise columns: past ~200 trip columns the grid freezes the main thread, so the trips
// are paged, and « all » is reset to the default whenever the dataset changes so it never carries to a larger line.
const TRIP_PAGE_SIZE_OPTIONS = [50, 100, 200, 500, "all"];
const TRIP_PAGE_DEFAULT_SIZE = 50;

const ScheduleGrid = ({
  stops,
  stopTimes,
  selectedRouteDetails,
  stopFilter = "",
  // route|direction|date: paging resets only when this changes, never on the silent refetch after every edit.
  datasetKey = "",
  // The trips a simulated draft adds, a column of their own: a stable Set (the grid is memoised), or null.
  highlightTripIds = null,
  // A draft's marks of this line and the side shown (utils/changeMarks): { side: "after" | "before", line } or null.
  changeMarks = null,
  // No editing whatever the edit mode (a draft read only on « Après »).
  readOnly = false,
  // frequencies.txt windows: [{ headway_mins, start_time, end_time }], or null.
  frequencyInfo = null,
}) => {
  const [openSnackbar, setOpenSnackbar] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState("");
  const [editCell, setEditCell] = useState(null);
  const [saving, setSaving] = useState(false);
  // { anchorEl, tripId } | null
  const [colMenu, setColMenu] = useState(null);
  // { tripId, tripLabel } | null
  const [insertDialogTrip, setInsertDialogTrip] = useState(null);
  const [stopTimeDetail, setStopTimeDetail] = useState(null);
  const [shiftDialogTrip, setShiftDialogTrip] = useState(null);
  // { kind: "duplicate"|"delete", tripId, trip }
  const [tripAction, setTripAction] = useState(null);
  useClosedWhenHidden(() => {
    setEditCell(null);
    setColMenu(null);
    setInsertDialogTrip(null);
    setStopTimeDetail(null);
    setShiftDialogTrip(null);
    setTripAction(null);
  });

  const [tripPageSize, setTripPageSize] = useState(TRIP_PAGE_DEFAULT_SIZE);
  const [tripPage, setTripPage] = useState(0);
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const { openPanel } = useDetailPanel();
  const { t } = useLanguage();
  const { editing: editingInContext, stopOverrides, recordEdit, showToast, dataVersion } = useEditMode();
  const editing = editingInContext && !readOnly;

  // No early return here: every hook below runs on every render (#18).
  const isEmpty =
    !stops || stops.length === 0 || !stopTimes || stopTimes.length === 0;

  // The derivations below are memoised: a parent re-render (theme, snackbar, the heartbeat bumping dataVersion)
  // would otherwise re-iterate tens of thousands of stop_times on a large line.

  // With the edit mode's live overrides applied (e.g. a renamed stop).
  const stopsMap = useMemo(() => {
    const m = {};
    stops.forEach((stop) => {
      const override = stopOverrides && stopOverrides[stop.stop_id];
      m[stop.stop_id] = override ? { ...stop, ...override } : stop;
    });
    return m;
  }, [stops, stopOverrides]);

  // A row a stop, and one more wherever a trip calls at it again: `times` holds the call each trip makes on the row.
  const masterRows = useMemo(() => mergeStopOrder(stopTimes).map(({ stop_id, calls }) => ({ stop_id, times: calls })), [stopTimes]);

  // `at` is the row's place among them all, whatever the stop filter hides (computeInsertSequence reads on from it).
  const gridRows = useMemo(
    () => masterRows.filter((row) => stopsMap[row.stop_id]).map((row, at) => ({ ...row, at, stop_name: stopLabel(stopsMap[row.stop_id]) })),
    [masterRows, stopsMap],
  );

  // Hot path while typing: must stay fast with thousands of stops. A new array on every render would defeat
  // PrimeReact's diff and repaint the whole table.
  const tableValue = useMemo(() => {
    const q = foldText(stopFilter).trim();
    if (!q) return gridRows;
    return gridRows.filter((row) => foldText(row.stop_name).includes(q));
  }, [gridRows, stopFilter]);

  const markSide = changeMarks?.side || null;
  // A retouche is marked the moment the grid shows it: the line read before it and after it, set side by side on the
  // marks then shown, until the server's marks asked after it land and say the same (or otherwise: theirs stand).
  const editScope = markSide === "after" && changeMarks?.draft ? `${changeMarks.draft}|${datasetKey}` : null;
  const [shownEdits, setShownEdits] = useState({ scope: null, trips: new Map() });
  const lastShown = useRef({ scope: null, stopTimes: null });
  const shownLineRef = useRef(null);
  useEffect(() => {
    const prev = lastShown.current;
    lastShown.current = { scope: editScope, stopTimes };
    if (!editScope) return;
    if (prev.scope !== editScope) {
      setShownEdits({ scope: editScope, trips: new Map() });
      return;
    }
    if (!prev.stopTimes || prev.stopTimes === stopTimes) return;
    const moved = shownEditsOf(prev.stopTimes, stopTimes, shownLineRef.current);
    if (!moved.size) return;
    setShownEdits((o) => {
      const trips = new Map(o.scope === editScope ? o.trips : []);
      for (const [trip, e] of moved) trips.set(trip, { ...e, version: dataVersion });
      return { scope: editScope, trips };
    });
    // The readings lead; the version is the one they were read at.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopTimes, editScope]);
  const markLine = useMemo(
    () => (editScope && shownEdits.scope === editScope ? withShownEdits(changeMarks?.line || null, shownEdits.trips, changeMarks?.version ?? -1) : changeMarks?.line || null),
    [editScope, shownEdits, changeMarks],
  );
  shownLineRef.current = markLine;
  // PrimeReact draws a cell again only when its row's content changes, compared deeply: the marks moved, each row says
  // so in a revision of its own and every cell reads them at once (tableValue stays the grid's own reference).
  const marksRev = useRef(0);
  const shownRows = useMemo(() => {
    if (!markLine && !highlightTripIds) return tableValue;
    marksRev.current += 1;
    const rev = marksRev.current;
    return tableValue.map((row) => ({ ...row, gxMarks: rev }));
  }, [tableValue, markLine, highlightTripIds]);
  // A trip a column of its own on this side: added on « Après » (by the draft's marks or the simulation's), removed on « Avant ».
  const tripMark = useCallback(
    (tripId) => (markLine ? tripMarkOf(markLine, markSide, tripId) : null) || (highlightTripIds?.has(tripId) && markSide !== "before" ? "added" : null),
    [markLine, markSide, highlightTripIds],
  );
  const callMark = useCallback((tripId, seq) => (markLine ? callMarkOf(markLine, markSide, tripId, seq) : null), [markLine, markSide]);
  // A row whose every call shown is one the draft adds (« Après ») or removes (« Avant »): the stop itself comes or goes.
  const rowMarked = useCallback(
    (rowData) => {
      if (!markLine || !rowData?.times?.size) return false;
      for (const [tripId, call] of rowData.times) {
        const mark = callMark(tripId, call.stop_sequence);
        if (!mark || mark.k === "changed") return false;
      }
      return true;
    },
    [markLine, callMark],
  );

  const showSeconds = useMemo(
    () =>
      hasSeconds(
        stopTimes.flatMap((st) =>
          [st.arrival_time, st.departure_time].filter(Boolean),
        ),
      ),
    [stopTimes],
  );

  const [expert] = useExpertMode();
  // The sort keys computed once: a comparator reading the grid on every call is the costliest path here.
  const { tripIds, firstDepartureByTrip, lastSequenceByTrip, templateByTrip } = useMemo(() => {
    const firstCalls = new Map();
    const lastSequences = new Map();
    // A column generated from frequencies.txt (« freq_n ») is no trip of the feed: the trip it repeats.
    const templates = new Map();
    for (const st of stopTimes) {
      if (st.template_trip_id) templates.set(st.trip_id, st.template_trip_id);
      const seq = Number(st.stop_sequence);
      if (!(lastSequences.get(st.trip_id) >= seq)) lastSequences.set(st.trip_id, seq);
      const time = st.departure_time || st.arrival_time || "";
      const first = firstCalls.get(st.trip_id);
      if (!first) firstCalls.set(st.trip_id, { seq, time });
      else if (time && (!first.time || seq < first.seq)) {
        first.seq = seq;
        first.time = time;
      }
    }
    const ids = Array.from(firstCalls.keys());
    const secondsAt = (row, tripId) => {
      const call = row.times.get(tripId);
      return call ? secondsOf(shownTime(call, Number(call.stop_sequence) === lastSequences.get(tripId))) : null;
    };
    // The first row where every trip shows a time places the columns, so that row and the rows after it read in time
    // order when some trips start further down the line; without one, the first departures do.
    const sharedRow = masterRows.find((row) => ids.every((tripId) => secondsAt(row, tripId) != null));
    const keys = new Map(ids.map((tripId) => [tripId, { shared: sharedRow === undefined ? null : secondsAt(sharedRow, tripId), first: secondsOf(firstCalls.get(tripId).time) }]));
    ids.sort((a, b) => bySeconds(keys.get(a).shared, keys.get(b).shared) || bySeconds(keys.get(a).first, keys.get(b).first));
    return { tripIds: ids, firstDepartureByTrip: new Map(ids.map((tripId) => [tripId, firstCalls.get(tripId).time])), lastSequenceByTrip: lastSequences, templateByTrip: templates };
  }, [stopTimes, masterRows]);

  const tripRefStart = useMemo(() => (expert ? sharedPrefixLength([...new Set(tripIds.map((id) => templateByTrip.get(id) || id))]) : 0), [expert, tripIds, templateByTrip]);

  const frequencyWindows = useMemo(
    () =>
      (frequencyInfo || [])
        .map((w) => ({ from: w.start_time, to: w.end_time, headway: Number(w.headway_secs) > 0 ? Number(w.headway_secs) : Number(w.headway_mins) * 60 }))
        .filter((w) => w.headway > 0)
        .sort((a, b) => bySeconds(secondsOf(a.from), secondsOf(b.from)) || bySeconds(secondsOf(a.to), secondsOf(b.to))),
    [frequencyInfo],
  );

  const totalTripCount = tripIds.length;
  const effectivePageSize =
    tripPageSize === "all" ? Math.max(totalTripCount, 1) : tripPageSize;
  const totalPages = Math.max(
    1,
    Math.ceil(totalTripCount / effectivePageSize),
  );
  const safePage = Math.min(tripPage, totalPages - 1);
  const visibleTripIds = useMemo(() => {
    if (tripPageSize === "all") return tripIds;
    const start = safePage * effectivePageSize;
    return tripIds.slice(start, start + effectivePageSize);
  }, [tripIds, safePage, effectivePageSize, tripPageSize]);

  // What the draft changes among the trips of the day shown, in the grid's order, and the one in sight.
  const sequencesByTrip = useMemo(() => {
    const m = new Map();
    for (const st of stopTimes || []) {
      const id = String(st.trip_id);
      if (!m.has(id)) m.set(id, []);
      m.get(id).push(st.stop_sequence);
    }
    return m;
  }, [stopTimes]);
  const changes = useMemo(() => (markLine ? shownChangesOf(markLine, markSide, tripIds, (id) => sequencesByTrip.get(String(id)) || []) : null), [markLine, markSide, tripIds, sequencesByTrip]);
  const changesShown = Boolean(changes && changes.list.length > 0);
  const lastStrip = useRef(null);
  if (changesShown) lastStrip.current = changes;
  const strip = changesShown ? changes : lastStrip.current;
  const [changeAt, setChangeAt] = useState(-1);
  const [changeAsked, setChangeAsked] = useState(null);
  useEffect(() => setChangeAt(-1), [datasetKey, markLine, markSide]);
  const goToChange = (step) => {
    const list = changes?.list || [];
    if (!list.length) return;
    const next = changeAt < 0 ? (step > 0 ? 0 : list.length - 1) : (changeAt + step + list.length) % list.length;
    setChangeAt(next);
    const item = list[next];
    const index = tripIds.indexOf(item.tripId);
    if (tripPageSize !== "all" && index >= 0) setTripPage(Math.floor(index / effectivePageSize));
    setChangeAsked({ ...item, n: next });
  };
  // Brought into view once its page is drawn, and pointed at for a moment.
  useEffect(() => {
    if (!changeAsked) return undefined;
    const frame = requestAnimationFrame(() => {
      const root = gridRef.current;
      const escape = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'));
      const target = changeAsked.seq === null ? root?.querySelector(`[data-change-trip="${escape(changeAsked.tripId)}"]`) : root?.querySelector(`[data-change="${escape(`${changeAsked.tripId}|${changeAsked.seq}`)}"]`);
      const cell = target?.closest("td, th");
      if (cell) {
        const still = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        cell.scrollIntoView?.({ block: "center", inline: "center", behavior: still ? "auto" : "smooth" });
        cell.classList.add("gx-flash");
        setTimeout(() => cell.classList.remove("gx-flash"), 1400);
      }
      setChangeAsked(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [changeAsked, visibleTripIds]);

  // On a new dataset: back to the default page size, and to the first page, or to the window of the first trip a
  // draft adds so the change is in sight.
  useEffect(() => {
    const firstNew = highlightTripIds ? tripIds.findIndex((id) => highlightTripIds.has(id)) : -1;
    setTripPage(firstNew > 0 ? Math.floor(firstNew / TRIP_PAGE_DEFAULT_SIZE) : 0);
    setTripPageSize(TRIP_PAGE_DEFAULT_SIZE);
    // Keyed on the dataset identity, not the stopTimes reference, so the refetch after an edit keeps the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetKey]);

  const lineColor = selectedRouteDetails.route_color
    ? `#${selectedRouteDetails.route_color}`
    : "#2781BB";

  const renderStopName = useCallback((rowData, options) => (
    <div className="timeline-container">
      <div className="timeline-circle" style={{ borderColor: lineColor }}></div>
      {options.rowIndex !== 0 && (
        <div
          className="timeline-line"
          style={{ top: "-50%", backgroundColor: lineColor }}
        ></div>
      )}
      {options.rowIndex !== tableValue.length - 1 && (
        <div
          className="timeline-line"
          style={{ backgroundColor: lineColor }}
        ></div>
      )}
      <span
        style={{ fontWeight: "bold", cursor: "pointer" }}
        role="button"
        tabIndex={0}
        onClick={() => openPanel("stop", rowData.stop_id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openPanel("stop", rowData.stop_id);
          }
        }}
        title={t("schedule.viewStopDetails")}
        data-testid="schedule-stop-name"
      >
        {rowData.stop_name}
      </span>
    </div>
  ), [tableValue.length, lineColor, openPanel, t]);

  const renderScheduleTime = useCallback((rowData, tripId) => {
    const timeInfo = rowData.times.get(tripId);
    if (!timeInfo) return "";
    const {
      arrival_time: arrival,
      departure_time: departure,
      pickup_type,
      start_pickup_drop_off_window,
      end_pickup_drop_off_window,
    } = timeInfo;
    const pickupTypeStr =
      pickup_type !== undefined && pickup_type !== null
        ? pickup_type.toString()
        : "";
    let showIcon = false;
    let iconComponent = null;
    if (pickupTypeStr === "1") {
      showIcon = true;
      iconComponent = <BlockIcon className="schedule-icon" titleAccess={t("schedule.mark.noPickup")} />;
    } else if (pickupTypeStr === "2") {
      showIcon = true;
      iconComponent = <PhoneIcon className="schedule-icon" titleAccess={t("schedule.mark.phone")} />;
    } else if (pickupTypeStr === "3") {
      if (!start_pickup_drop_off_window && !end_pickup_drop_off_window) {
        showIcon = true;
        iconComponent = (
          <TransferWithinAStationIcon className="schedule-icon" titleAccess={t("schedule.mark.driver")} />
        );
      }
    } else if (pickupTypeStr === "0" || pickupTypeStr === "") {
      if (start_pickup_drop_off_window || end_pickup_drop_off_window) {
        showIcon = true;
        iconComponent = <DirectionsBusIcon className="schedule-icon" titleAccess={t("schedule.mark.window")} />;
      }
    }
    const ends = Number(timeInfo.stop_sequence) === lastSequenceByTrip.get(tripId);
    const waits = Boolean(arrival) && Boolean(departure) && arrival !== departure && secondsOf(arrival) !== secondsOf(departure);
    const shown = (time) => formatGtfsTime(time, { seconds: showSeconds });
    // What the draft does to this call, said in the tooltip and to a screen reader: the colour is never alone.
    const mark = callMark(tripId, timeInfo.stop_sequence);
    const other = mark?.k === "changed" ? otherTimeOf(mark) : null;
    const said = !mark
      ? null
      : mark.k === "added"
        ? t("lens.call.added")
        : mark.k === "removed"
          ? t("lens.call.removed")
          : t(markSide === "after" ? "lens.call.before" : "lens.call.after", { time: other && other.value ? shown(other.value) : t("lens.call.noTime") });
    const waitSaid = waits ? `${t("schedule.arrivalTime")} ${shown(arrival)} → ${t("schedule.departureTime")} ${shown(departure)}` : null;
    return (
      <div
        className="schedule-cell"
        title={[said, waitSaid].filter(Boolean).join(" · ") || undefined}
        {...(mark ? { "data-change": `${tripId}|${timeInfo.stop_sequence}`, "data-change-kind": mark.k } : {})}
      >
        <span className="schedule-time">
          {shown(shownTime(timeInfo, ends))}
        </span>
        {showIcon && iconComponent}
        {said && <span className="visually-hidden">{` ${said}`}</span>}
      </div>
    );
  }, [showSeconds, lastSequenceByTrip, t, callMark, markSide]);

  // ── Edit mode
  // POST /edit/stop_times/insert shifts every sequence >= the one asked: take the sequence of the next call the trip
  // makes down the rows, so the new one lands between its neighbours (after the last one otherwise).
  const computeInsertSequence = (row, tripId) => {
    for (let i = row.at + 1; i < gridRows.length; i++) {
      const next = gridRows[i].times.get(tripId);
      if (next && next.stop_sequence != null) return next.stop_sequence;
    }
    const last = lastSequenceByTrip.get(tripId);
    return Number.isFinite(last) ? last + 1 : 0;
  };

  const handleCellClick = useCallback(
    (e, rowData, tripId) => {
      if (!editing) return;
      // A column generated from frequencies.txt is no trip of the database.
      if (templateByTrip.has(tripId)) return;
      const stopId = rowData.stop_id;
      const info = rowData.times.get(tripId);
      if (info) {
        setEditCell({
          stopId,
          tripId,
          anchorEl: e.currentTarget,
          mode: "edit",
          arrival: info.arrival_time || "",
          departure: info.departure_time || "",
          originalArrival: info.arrival_time || "",
          originalDeparture: info.departure_time || "",
          stopSequence: info.stop_sequence,
        });
      } else {
        setEditCell({
          stopId,
          tripId,
          anchorEl: e.currentTarget,
          mode: "create",
          arrival: "",
          departure: "",
          stopSequence: computeInsertSequence(rowData, tripId),
        });
      }
    },
    // The rows are memoised on stopTimes; the popover snapshot is taken at click time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editing, gridRows, lastSequenceByTrip, templateByTrip],
  );

  // The editor's two times as typed: a whole time, "" for none, null while its hours or its minutes are missing.
  const typeArrival = useCallback((time) => setEditCell((prev) => (prev ? { ...prev, arrival: time, problem: null } : prev)), []);
  const typeDeparture = useCallback((time) => setEditCell((prev) => (prev ? { ...prev, departure: time, problem: null } : prev)), []);
  const editorDirty = Boolean(editCell) && (editCell.arrival !== (editCell.originalArrival || "") || editCell.departure !== (editCell.originalDeparture || ""));
  const closeEditor = useCallback(() => setEditCell(null), []);
  // With a time typed, a click outside leaves the editor open and Escape asks first, as a form dialog does.
  const handleEditorClose = useFormClose("schedule_time", { dirty: editorDirty, busy: saving, onClose: closeEditor });

  const handleSaveStopTime = async () => {
    if (!editCell || saving) return;
    if (editCell.arrival === null || editCell.departure === null) {
      // Said, and nothing sent: a missing part is never read as zero.
      setEditCell((prev) => (prev ? { ...prev, problem: "schedule.timeIncomplete" } : prev));
      return;
    }
    setSaving(true);
    const {
      mode,
      tripId,
      stopId,
      arrival,
      departure,
      stopSequence,
      originalArrival,
      originalDeparture,
    } = editCell;
    try {
      if (mode === "edit") {
        // Only the fields that changed; an empty string lets the backend set a cleared time to NULL.
        const patchBody = {};
        if (arrival !== originalArrival) {
          patchBody.arrival_time = arrival || "";
        }
        if (departure !== originalDeparture) {
          patchBody.departure_time = departure || "";
        }
        if (Object.keys(patchBody).length === 0) {
          setEditCell(null);
          return;
        }
        const res = await fetchWithSession(
          `${API_BASE_URL}/edit/stop_times/${encodeURIComponent(tripId)}/${stopSequence}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patchBody),
          },
        );
        if (!res.ok) {
          showToast((await editRefusal(res, t)).text, "error");
          setSaving(false);
          return;
        }
        const body = await res.json().catch(() => ({}));
        recordEdit(t("schedule.timeUpdated"), body.validation, {
          entity: "stop_time",
          entityId: `${tripId}:${stopSequence}`,
          changed: body.changed,
        });
      } else {
        // Insert with renumbering: a plain POST would append the stop at the end of the trip whenever the numbering
        // has no gap, whatever row was clicked.
        const seq = stopSequence;
        if (seq == null) {
          showToast(t("schedule.editError"), "error");
          setSaving(false);
          return;
        }
        const postBody = {
          trip_id: tripId,
          stop_id: stopId,
          stop_sequence: seq,
        };
        if (arrival) postBody.arrival_time = arrival;
        if (departure) postBody.departure_time = departure;
        const res = await fetchWithSession(
          `${API_BASE_URL}/edit/stop_times/insert`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(postBody),
          },
        );
        if (!res.ok) {
          showToast((await editRefusal(res, t)).text, "error");
          return;
        }
        const postRespBody = await res.json().catch(() => ({}));
        recordEdit(t("schedule.timeAdded"), postRespBody.validation, {
          entity: "stop_time",
          entityId: `${tripId}:${seq}`,
        });
      }
      setEditCell(null);
    } catch (err) {
      console.error("handleSaveStopTime:", err);
      showToast(editFailure(err, t), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStopTime = async () => {
    if (!editCell || editCell.mode !== "edit" || saving) return;
    setSaving(true);
    try {
      const res = await fetchWithSession(
        `${API_BASE_URL}/edit/stop_times/${encodeURIComponent(editCell.tripId)}/${editCell.stopSequence}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        showToast((await editRefusal(res, t)).text, "error");
        return;
      }
      const delBody = await res.json().catch(() => ({}));
      recordEdit(t("schedule.timeDeleted"), delBody.validation, {
        entity: "stop_time",
        entityId: `${editCell.tripId}:${editCell.stopSequence}`,
      });
      setEditCell(null);
    } catch (err) {
      console.error("handleDeleteStopTime:", err);
      showToast(editFailure(err, t), "error");
    } finally {
      setSaving(false);
    }
  };

  // Arrows move between editable cells, Enter / F2 / Space open the editor, Home / End jump along the row.
  const gridRef = useRef(null);
  const focusCell = useCallback((row, col) => {
    const el = gridRef.current?.querySelector(
      `[data-cell="${row}:${col}"]`,
    );
    if (el) {
      el.focus();
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      return true;
    }
    return false;
  }, []);

  const handleCellKeyDown = useCallback(
    (e, rowData, tripId, row, col) => {
      let handled = true;
      switch (e.key) {
        case "Enter":
        case "F2":
        case " ":
          handleCellClick(e, rowData, tripId);
          break;
        case "ArrowDown":
          focusCell(row + 1, col);
          break;
        case "ArrowUp":
          focusCell(row - 1, col);
          break;
        case "ArrowRight":
          focusCell(row, col + 1);
          break;
        case "ArrowLeft":
          focusCell(row, col - 1);
          break;
        case "Home":
          focusCell(row, 0);
          break;
        case "End": {
          let c = col;
          while (focusCell(row, c + 1)) c += 1;
          break;
        }
        default:
          handled = false;
      }
      if (handled) e.preventDefault();
    },
    [handleCellClick, focusCell],
  );

  const renderEditableCell = useCallback(
    (rowData, tripId, row, col) => {
      const timeInfo = rowData.times.get(tripId);
      const stopName = stopsMap[rowData.stop_id]?.stop_name || rowData.stop_id;
      // Named as the screen shows it: the stop, the column's first departure, the time. Inside a table's cell it is a
      // button, a gridcell being one only in a row of a grid.
      const trip = formatGtfsTime(firstDepartureByTrip.get(tripId) || "") || tripId;
      const time = timeInfo ? formatGtfsTime(shownTime(timeInfo, Number(timeInfo.stop_sequence) === lastSequenceByTrip.get(tripId)), { seconds: showSeconds }) : "";
      return (
        <div
          className="schedule-editable-cell"
          role="button"
          tabIndex={0}
          data-cell={`${row}:${col}`}
          aria-label={time ? t("schedule.cellName", { stop: stopName, trip, time }) : t("schedule.cellNameEmpty", { stop: stopName, trip })}
          onClick={(e) => handleCellClick(e, rowData, tripId)}
          onKeyDown={(e) => handleCellKeyDown(e, rowData, tripId, row, col)}
          style={{
            cursor: "pointer",
            minHeight: 24,
            width: "100%",
            borderRadius: 4,
            transition: "background-color 0.15s",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = isDark
              ? "rgba(255,255,255,0.08)"
              : "rgba(0,0,0,0.04)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = "transparent";
          }}
        >
          {timeInfo ? (
            renderScheduleTime(rowData, tripId)
          ) : (
            <span style={{ opacity: 0.3, fontSize: 16, fontWeight: "bold" }}>
              +
            </span>
          )}
        </div>
      );
    },
    [isDark, renderScheduleTime, handleCellClick, handleCellKeyDown, stopsMap, firstDepartureByTrip, lastSequenceByTrip, showSeconds, t],
  );

  // Duplicate keeps every attribute and the cascade preview wants the headsign: fetch the trip row once.
  const openTripAction = useCallback(
    async (tripId, kind) => {
      try {
        const res = await fetchWithSession(
          `${API_BASE_URL}/trip_detail/${encodeURIComponent(tripId)}`,
        );
        const data = res.ok ? await res.json() : null;
        const trip = data?.trip || null;
        if (kind === "duplicate" && !trip) {
          showToast(t("schedule.editError"), "error");
          return;
        }
        setTripAction({ kind, tripId, trip });
      } catch (err) {
        showToast(editFailure(err, t), "error");
      }
    },
    [showToast, t],
  );

  const handleDeleteTrip = useCallback(async () => {
    const tripId = tripAction?.tripId;
    if (!tripId) return;
    try {
      const res = await fetchWithSession(
        `${API_BASE_URL}/edit/trips/${encodeURIComponent(tripId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        showToast((await editRefusal(res, t)).text, "error");
        return;
      }
      const body = await res.json().catch(() => ({}));
      recordEdit(
        t("edit.trip.deletedToast", {
          id: tripId,
          stopTimes: body.cascade?.stop_times || 0,
        }),
        body.validation,
        { entity: "trip", entityId: tripId },
      );
    } catch (err) {
      showToast(editFailure(err, t), "error");
    } finally {
      setTripAction(null);
    }
  }, [tripAction, recordEdit, showToast, t]);

  const handleRightClick = useCallback(
    (event, tripId) => {
      event.preventDefault();
      navigator.clipboard
        .writeText(tripId)
        .then(() => {
          setSnackbarMessage(t("schedule.tripCopied", { tripId }));
          setOpenSnackbar(true);
          setTimeout(() => setOpenSnackbar(false), 2000);
        })
        .catch((err) => {
          console.error("Failed to copy trip ID:", err);
        });
    },
    [t],
  );

  // Up to 1 500 columns: rebuilt on every render they would all be reconciled.
  const tripColumns = useMemo(
    () =>
      visibleTripIds.map((tripId, colIdx) => {
        const isFreq = templateByTrip.has(tripId);
        // A column is named by its first departure, as a printed timetable (the trip in the tooltip, and under the
        // name with « Expert » on); a frequency trip keeps its F label.
        const display = isFreq ? `F${tripId.split("freq_")[1]}` : formatGtfsTime(firstDepartureByTrip.get(tripId) || "") || tripId.substring(0, 10);
        // The trip a person opens, copies and reads from a column: the template of a generated one.
        const feedTripId = templateByTrip.get(tripId) || tripId;
        const tripTail = feedTripId.slice(tripRefStart);
        const tripRef = expert ? (tripRefStart && tripTail ? `…${tripTail}` : feedTripId) : null;
        return (
          <Column
            key={tripId}
            field={`times[${tripId}]`}
            header={
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 0.25,
                }}
              >
                {tripMark(tripId) && (
                  // The column's tint says it on screen; a screen reader hears it with the trip's name.
                  <span className="visually-hidden" data-testid="schedule-trip-mark" data-mark={tripMark(tripId)} data-change-trip={tripId}>
                    {t(tripMark(tripId) === "added" ? "lens.trip.added" : "lens.trip.removed")}
                  </span>
                )}
                <Tooltip title={t("schedule.tripTooltip", { tripId: feedTripId })} describeChild>
                  <span
                    onContextMenu={(e) => handleRightClick(e, feedTripId)}
                    role="button"
                    tabIndex={0}
                    aria-label={t("schedule.tripColumn", { name: display })}
                    onClick={() => openPanel("trip", feedTripId)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openPanel("trip", feedTripId);
                      }
                    }}
                    style={{
                      color: "white",
                      fontStyle: isFreq ? "italic" : "normal",
                      cursor: "pointer",
                      display: "inline-flex",
                      flexDirection: "column",
                      alignItems: "center",
                      lineHeight: 1.15,
                    }}
                  >
                    <span data-testid="schedule-trip-id">{display}</span>
                    {tripRef && (
                      <span data-testid="schedule-trip-ref" style={TRIP_REF_STYLE}>
                        {tripRef}
                      </span>
                    )}
                  </span>
                </Tooltip>
                {editing && !isFreq && (
                  <Tooltip
                    title={t("schedule.colMenu.tooltip")}
                    placement="top"
                    arrow
                  >
                    <IconButton
                      size="small"
                      data-testid="trip-col-menu"
                      aria-label={t("schedule.colMenu.tooltip")}
                      onClick={(e) => {
                        e.stopPropagation();
                        setColMenu({ anchorEl: e.currentTarget, tripId });
                      }}
                      sx={{
                        color: "rgba(255,255,255,0.7)",
                        p: 0.25,
                        ml: 0.25,
                        "&:hover": {
                          color: "white",
                          background: "rgba(255,255,255,0.12)",
                        },
                      }}
                    >
                      <MoreVertIcon sx={{ fontSize: 14 }} />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            }
            body={(rowData, options) =>
              // Frequency-generated columns do not exist in the database: no editable cell.
              editing && !isFreq
                ? renderEditableCell(rowData, tripId, options.rowIndex, colIdx)
                : renderScheduleTime(rowData, tripId)
            }
            className="schedule-time"
            headerClassName={tripMark(tripId) ? `schedule-time gx-trip-${tripMark(tripId) === "added" ? "after" : "before"}` : "schedule-time"}
            bodyClassName={(rowData) => {
              const column = tripMark(tripId);
              if (column) return `gx-trip-${column === "added" ? "after" : "before"}`;
              const call = rowData.times.get(tripId);
              const mark = call ? callMark(tripId, call.stop_sequence) : null;
              return mark ? `gx-cell-${markSide === "after" ? "after" : "before"}` : "";
            }}
            headerStyle={{ position: "relative" }}
            style={{ minWidth: "80px", width: "80px" }}
          />
        );
      }),
    [
      visibleTripIds,
      expert,
      tripRefStart,
      firstDepartureByTrip,
      templateByTrip,
      editing,
      renderEditableCell,
      renderScheduleTime,
      handleRightClick,
      openPanel,
      t,
      tripMark,
      callMark,
      markSide,
    ],
  );

  const tripWindowStart =
    tripPageSize === "all" ? 1 : safePage * effectivePageSize + 1;
  const tripWindowEnd =
    tripPageSize === "all"
      ? totalTripCount
      : Math.min(totalTripCount, (safePage + 1) * effectivePageSize);
  const showPaginator = tripPageSize !== "all" && totalTripCount > tripPageSize;

  if (isEmpty) {
    return (
      <Box
        display="flex"
        justifyContent="center"
        alignItems="center"
        height="100%"
      >
        <Alert severity="info" style={{ textAlign: "center" }}>
          <Typography variant="h7">{t("schedule.noSchedule")}</Typography>
        </Alert>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      {/* Outside the scrolling container so it stays visible while the grid scrolls sideways. */}
      {totalTripCount > 0 && (
        <Stack
          direction="row"
          alignItems="center"
          spacing={1}
          sx={{
            flexShrink: 0,
            px: 1.25,
            py: 0.75,
            borderBottom: `1px solid ${theme.palette.divider}`,
            background: isDark
              ? "rgba(255,255,255,0.02)"
              : "rgba(15,23,42,0.02)",
            fontSize: "0.78rem",
          }}
        >
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              fontVariantNumeric: "tabular-nums",
              fontSize: "0.74rem",
            }}
          >
            {t("schedule.tripPage.range", {
              start: tripWindowStart,
              end: tripWindowEnd,
              total: totalTripCount,
            })}
          </Typography>
          {showPaginator && (
            <>
              <Box sx={{ flex: 1 }} />
              <Tooltip title={t("schedule.tripPage.first")} describeChild>
                <span>
                  <IconButton
                    size="small"
                    aria-label={t("schedule.tripPage.first")}
                    disabled={safePage === 0}
                    onClick={() => setTripPage(0)}
                  >
                    <FirstPageIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title={t("schedule.tripPage.prev")} describeChild>
                <span>
                  <IconButton
                    size="small"
                    aria-label={t("schedule.tripPage.prev")}
                    disabled={safePage === 0}
                    onClick={() => setTripPage((p) => Math.max(0, p - 1))}
                  >
                    <KeyboardArrowLeftIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </span>
              </Tooltip>
              <Typography
                variant="caption"
                sx={{
                  color: "text.secondary",
                  fontSize: "0.7rem",
                  fontVariantNumeric: "tabular-nums",
                  minWidth: 60,
                  textAlign: "center",
                }}
              >
                {t("schedule.tripPage.page", {
                  page: safePage + 1,
                  total: totalPages,
                })}
              </Typography>
              <Tooltip title={t("schedule.tripPage.next")} describeChild>
                <span>
                  <IconButton
                    size="small"
                    aria-label={t("schedule.tripPage.next")}
                    disabled={safePage >= totalPages - 1}
                    onClick={() =>
                      setTripPage((p) => Math.min(totalPages - 1, p + 1))
                    }
                  >
                    <KeyboardArrowRightIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title={t("schedule.tripPage.last")} describeChild>
                <span>
                  <IconButton
                    size="small"
                    aria-label={t("schedule.tripPage.last")}
                    disabled={safePage >= totalPages - 1}
                    onClick={() => setTripPage(totalPages - 1)}
                  >
                    <LastPageIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </span>
              </Tooltip>
            </>
          )}
          {!showPaginator && <Box sx={{ flex: 1 }} />}
          {totalTripCount > TRIP_PAGE_DEFAULT_SIZE && (
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Typography
              variant="caption"
              sx={{ color: "text.secondary", fontSize: "0.72rem" }}
            >
              {t("schedule.tripPage.size")}
            </Typography>
            {TRIP_PAGE_SIZE_OPTIONS.map((size) => (
              <Chip
                key={size}
                size="small"
                label={
                  size === "all" ? t("schedule.tripPage.all") : String(size)
                }
                onClick={() => {
                  setTripPageSize(size);
                  setTripPage(0);
                }}
                color={tripPageSize === size ? "primary" : "default"}
                variant={tripPageSize === size ? "filled" : "outlined"}
                sx={{
                  height: 22,
                  fontSize: "0.7rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              />
            ))}
          </Stack>
          )}
        </Stack>
      )}
      {/* A row of their own: a day's windows wrap across the grid's width, never squeezing the counts above. */}
      {frequencyWindows.length > 0 && (
        <Box
          data-testid="schedule-frequency"
          sx={{
            flexShrink: 0,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 0.5,
            px: 1.25,
            py: 0.75,
            borderBottom: `1px solid ${theme.palette.divider}`,
            background: isDark ? "rgba(255,255,255,0.02)" : "rgba(15,23,42,0.02)",
          }}
        >
          <Chip
            icon={<ScheduleRoundedIcon sx={{ fontSize: 14 }} />}
            label={t("schedule.frequencyBased")}
            size="small"
            sx={{ height: 22, fontSize: "0.72rem", fontWeight: 500, color: theme.palette.info.main, backgroundColor: alpha(theme.palette.info.main, isDark ? 0.16 : 0.08), "& .MuiChip-icon": { color: theme.palette.info.main } }}
          />
          {frequencyWindows.map((w) => (
            <Chip
              key={`${w.from}|${w.to}|${w.headway}`}
              data-testid="schedule-frequency-window"
              label={t("schedule.frequencyWindow", { from: formatGtfsTime(w.from), to: formatGtfsTime(w.to), headway: formatDuration(w.headway, t) })}
              size="small"
              variant="outlined"
              sx={{ height: 22, fontSize: "0.72rem", fontWeight: 500, fontVariantNumeric: "tabular-nums" }}
            />
          ))}
        </Box>
      )}
      {/* Opened and closed in a breath: the grid below slides rather than jumps. Its words stay while it closes. */}
      <Collapse in={changesShown} timeout={160} unmountOnExit sx={{ flexShrink: 0 }}>
        {strip && (
        <Box
          data-testid="schedule-changes"
          data-side={markSide}
          role="group"
          aria-label={t(markSide === "after" ? "lens.changes.label.after" : "lens.changes.label.before")}
          sx={{ flexShrink: 0, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, px: 1.25, py: 0.5, borderBottom: `1px solid ${theme.palette.divider}`, background: isDark ? "rgba(255,255,255,0.02)" : "rgba(15,23,42,0.02)" }}
        >
          <Box aria-hidden sx={{ width: 10, height: 10, borderRadius: "3px", flexShrink: 0, backgroundColor: alpha(markSide === "after" ? theme.palette.success.main : theme.palette.error.main, isDark ? 0.45 : 0.3), boxShadow: `inset 2px 0 0 ${markSide === "after" ? theme.palette.success.main : theme.palette.error.main}` }} />
          <Typography data-testid="schedule-changes-said" sx={{ fontSize: "0.76rem", fontWeight: 600, color: "text.primary", fontVariantNumeric: "tabular-nums" }}>
            {[
              strip.cells ? countWords(t, "lens.changes.cells", strip.cells) : null,
              strip.calls ? countWords(t, markSide === "after" ? "lens.changes.callsAdded" : "lens.changes.callsRemoved", strip.calls) : null,
              strip.trips ? countWords(t, markSide === "after" ? "lens.changes.tripsAdded" : "lens.changes.tripsRemoved", strip.trips) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Typography>
          <Box sx={{ display: "inline-flex", alignItems: "center", ml: "auto" }}>
            {changeAt >= 0 && (
              <Typography sx={{ fontSize: "0.72rem", color: "text.secondary", mr: 0.5, fontVariantNumeric: "tabular-nums" }}>
                {t("lens.changes.position", { n: changeAt + 1, count: strip.list.length })}
              </Typography>
            )}
            <Tooltip title={t("lens.changes.previous")} describeChild>
              <IconButton size="small" aria-label={t("lens.changes.previous")} onClick={() => goToChange(-1)} data-testid="schedule-changes-previous">
                <KeyboardArrowLeftIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
            <Tooltip title={t("lens.changes.next")} describeChild>
              <IconButton size="small" aria-label={t("lens.changes.next")} onClick={() => goToChange(1)} data-testid="schedule-changes-next">
                <KeyboardArrowRightIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
        )}
      </Collapse>
      <Box
        ref={gridRef}
        className="schedule-grid-container"
        data-testid="schedule-grid"
        sx={{
          flex: 1,
          minHeight: 0,
          overflow: "auto",
          ...(changeMarks || highlightTripIds
            ? {
                "--gx-after": theme.palette.success.main,
                "--gx-after-bg": alpha(theme.palette.success.main, isDark ? 0.22 : 0.13),
                "--gx-before": theme.palette.error.main,
                "--gx-before-bg": alpha(theme.palette.error.main, isDark ? 0.2 : 0.1),
                // Inset shadows: drawn over the stripes and under the text, and they fade in and out with the marks.
                "& td.schedule-time, & th.schedule-time, & td.gx-row-after, & td.gx-row-before": { transition: "box-shadow 180ms ease-out" },
                "@media (prefers-reduced-motion: reduce)": { "& td.schedule-time, & th.schedule-time, & td.gx-row-after, & td.gx-row-before": { transition: "none" } },
                "& td.gx-trip-after": { boxShadow: "inset 0 0 0 999px var(--gx-after-bg)" },
                "& td.gx-trip-before": { boxShadow: "inset 0 0 0 999px var(--gx-before-bg)" },
                "& td.gx-cell-after, & td.gx-row-after": { boxShadow: "inset 3px 0 0 var(--gx-after), inset 0 0 0 999px var(--gx-after-bg)" },
                "& td.gx-cell-before, & td.gx-row-before": { boxShadow: "inset 3px 0 0 var(--gx-before), inset 0 0 0 999px var(--gx-before-bg)" },
                "& th.gx-trip-after": { boxShadow: "inset 0 -3px 0 var(--gx-after), inset 0 0 0 999px var(--gx-after-bg)" },
                "& th.gx-trip-before": { boxShadow: "inset 0 -3px 0 var(--gx-before), inset 0 0 0 999px var(--gx-before-bg)" },
                "& .gx-flash": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: "-2px" },
              }
            : {}),
        }}
      >
      <DataTable
        value={shownRows}
        className="DataTable"
        showGridlines
        stripedRows
        scrollable
        emptyMessage={
          // The cell spans every trip column: kept at the left of what is in sight.
          <div style={{ textAlign: "left" }}>
            <span style={{ position: "sticky", left: 16 }}>{t("schedule.noStopMatch")}</span>
          </div>
        }
      >
        <Column
          field="stop_name"
          header={t("schedule.stopsTrips")}
          body={renderStopName}
          bodyClassName={(rowData) => (rowMarked(rowData) ? `gx-row-${markSide === "after" ? "after" : "before"}` : "")}
          pt={{ bodyCell: { role: "rowheader" } }}
          style={{
            width: "250px",
            position: "sticky",
            left: 0,
            zIndex: 1,
          }}
          headerStyle={{
            width: "250px",
            position: "sticky",
            left: 0,
            top: 0,
            zIndex: 3,
          }}
          className="p-datatable-column fixed-column"
        />
        {tripColumns}
      </DataTable>
      </Box>

      <Popover
        open={Boolean(editCell)}
        anchorEl={editCell?.anchorEl}
        onClose={handleEditorClose}
        // The focus goes back to the cell so the arrows keep working after Enter / Esc.
        TransitionProps={{
          onExited: () => {
            const el = editCell?.anchorEl;
            if (el && typeof el.focus === "function") el.focus();
          },
        }}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        transformOrigin={{ vertical: "top", horizontal: "center" }}
        slotProps={{
          paper: {
            sx: {
              mt: 0.75,
              borderRadius: 2,
              overflow: "hidden",
              boxShadow: isDark
                ? "0 8px 32px rgba(0,0,0,0.55), 0 2px 6px rgba(0,0,0,0.4)"
                : "0 8px 32px rgba(15,23,42,0.12), 0 2px 6px rgba(15,23,42,0.06)",
              borderTop: `3px solid ${
                editCell?.mode === "edit"
                  ? theme.palette.warning.main
                  : theme.palette.success.main
              }`,
              backgroundImage: "none",
              backgroundColor: isDark ? "#1a1f2e" : "#ffffff",
            },
          },
        }}
      >
        {editCell && (() => {
          const isCreate = editCell.mode !== "edit";
          const accent = isCreate
            ? theme.palette.success.main
            : theme.palette.warning.main;
          const accentBg = isCreate
            ? (isDark ? "rgba(16,185,129,0.12)" : "rgba(16,185,129,0.10)")
            : (isDark ? "rgba(237,108,2,0.14)" : "rgba(237,108,2,0.10)");
          const stopName =
            stopsMap[editCell.stopId]?.stop_name || editCell.stopId;
          return (
            <Box
              sx={{ minWidth: 280, maxWidth: 340 }}
              data-testid="schedule-edit-popover"
            >
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  px: 1.75,
                  py: 1,
                  borderBottom: `1px solid ${isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.06)"}`,
                  backgroundColor: accentBg,
                  borderLeft: `3px solid ${accent}`,
                }}
              >
                <Box
                  sx={{
                    fontSize: "0.62rem",
                    fontWeight: 700,
                    letterSpacing: "0.06em",
                    color: accent,
                    textTransform: "uppercase",
                  }}
                >
                  {isCreate ? t("schedule.createTime") || "New" : t("schedule.editTime") || "Edit"}
                </Box>
                <Box
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: "0.78rem",
                    fontWeight: 600,
                    color: "text.primary",
                  }}
                  title={stopName}
                >
                  {stopName}
                </Box>
                <Chip
                  label={
                    editCell.stopSequence != null
                      ? `#${editCell.stopSequence}`
                      : "#?"
                  }
                  size="small"
                  sx={{
                    height: 18,
                    fontSize: "0.65rem",
                    fontFamily: "'Roboto Mono', monospace",
                    fontWeight: 600,
                    backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.06)",
                    color: "text.secondary",
                    "& .MuiChip-label": { px: 0.75 },
                  }}
                />
              </Box>

              <Box sx={{ px: 2, pt: 1.75, pb: 1.25 }}>
                <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>
                  <TimeInput
                    label={t("schedule.arrivalTime")}
                    value={editCell.arrival}
                    onChange={typeArrival}
                    onEnter={handleSaveStopTime}
                    autoFocus
                    theme={theme}
                    t={t}
                  />

                  <Box sx={{ display: "flex", alignItems: "center", gap: 0 }}>
                    <TimeInput
                      label={t("schedule.departureTime")}
                      value={editCell.departure}
                      onChange={typeDeparture}
                      onEnter={handleSaveStopTime}
                      theme={theme}
                      t={t}
                    />
                    <Tooltip title={t("schedule.copyArrival")} placement="right" arrow describeChild>
                      <span>
                        <IconButton
                          size="small"
                          aria-label={t("schedule.copyArrival")}
                          onClick={() =>
                            setEditCell((prev) => ({
                              ...prev,
                              departure: prev.arrival,
                              problem: null,
                            }))
                          }
                          disabled={!editCell.arrival || saving}
                          sx={{
                            ml: 0.75,
                            width: 24,
                            height: 24,
                            color: "text.secondary",
                            opacity: 0.5,
                            transition: "opacity 0.15s, color 0.15s",
                            "&:hover": {
                              opacity: 1,
                              color: theme.palette.primary.main,
                              backgroundColor: "transparent",
                            },
                          }}
                        >
                          <ContentCopyIcon sx={{ fontSize: 13 }} />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </Box>
                </Box>
                {editCell.problem && (
                  <Typography role="alert" data-testid="schedule-time-problem" sx={{ mt: 1, fontSize: "0.74rem", lineHeight: 1.35, color: "error.main" }}>
                    {t(editCell.problem)}
                  </Typography>
                )}
              </Box>

              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.5,
                  px: 1.5,
                  py: 1,
                  borderTop: `1px solid ${isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.05)"}`,
                  backgroundColor: isDark ? "rgba(255,255,255,0.015)" : "rgba(15,23,42,0.015)",
                }}
              >
                {editCell.mode === "edit" && (
                  <Tooltip title={t("schedule.deleteTime")} placement="top" arrow describeChild>
                    <span>
                      <IconButton
                        size="small"
                        aria-label={t("schedule.deleteTime")}
                        onClick={handleDeleteStopTime}
                        disabled={saving}
                        sx={{
                          color: "error.main",
                          opacity: 0.55,
                          width: 28,
                          height: 28,
                          transition: "opacity 0.15s, background-color 0.15s",
                          "&:hover": {
                            opacity: 1,
                            backgroundColor: isDark
                              ? "rgba(244,67,54,0.12)"
                              : "rgba(244,67,54,0.08)",
                          },
                        }}
                      >
                        <DeleteIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    </span>
                  </Tooltip>
                )}
                {editCell.mode === "edit" && (
                  <Tooltip title={t("editStopTime.detailsBtn")} placement="top" arrow>
                    <Button
                      size="small"
                      onClick={() => {
                        const info = editCell;
                        setEditCell(null);
                        setStopTimeDetail({
                          trip_id: info.tripId,
                          stop_sequence: info.stopSequence,
                          stop_id: info.stopId,
                          stop_name:
                            stopsMap[info.stopId]?.stop_name || info.stopId,
                        });
                      }}
                      disabled={saving}
                      sx={{
                        textTransform: "none",
                        fontWeight: 500,
                        fontSize: "0.72rem",
                        minWidth: 0,
                        px: 1,
                        py: 0.25,
                        height: 26,
                        color: "text.secondary",
                        "&:hover": {
                          backgroundColor: isDark
                            ? "rgba(255,255,255,0.05)"
                            : "rgba(15,23,42,0.04)",
                          color: "text.primary",
                        },
                      }}
                    >
                      {t("editStopTime.detailsBtn")}
                    </Button>
                  </Tooltip>
                )}
                <Box sx={{ flex: 1 }} />
                <Box
                  sx={{
                    display: { xs: "none", sm: "flex" },
                    alignItems: "center",
                    gap: 0.5,
                    fontSize: "0.62rem",
                    color: "text.secondary",
                    fontFamily: "'Roboto Mono', monospace",
                    mr: 0.5,
                  }}
                >
                  <Box
                    component="span"
                    sx={{
                      px: 0.5,
                      borderRadius: 0.5,
                      border: `1px solid ${isDark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.12)"}`,
                      lineHeight: 1.4,
                    }}
                  >
                    Esc
                  </Box>
                  <Box
                    component="span"
                    sx={{
                      px: 0.5,
                      borderRadius: 0.5,
                      border: `1px solid ${isDark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.12)"}`,
                      lineHeight: 1.4,
                    }}
                  >
                    ↵
                  </Box>
                </Box>
                <Button
                  size="small"
                  onClick={closeEditor}
                  disabled={saving}
                  sx={{
                    textTransform: "none",
                    fontWeight: 500,
                    fontSize: "0.78rem",
                    minWidth: 0,
                    px: 1.25,
                    py: 0.25,
                    height: 28,
                    color: "text.secondary",
                  }}
                >
                  {t("app.cancel")}
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  onClick={handleSaveStopTime}
                  disabled={saving}
                  disableElevation
                  sx={{
                    textTransform: "none",
                    fontWeight: 600,
                    fontSize: "0.78rem",
                    minWidth: 60,
                    px: 1.5,
                    py: 0.25,
                    height: 28,
                    borderRadius: 1.25,
                    backgroundColor: accent,
                    color: theme.palette.getContrastText(accent),
                    boxShadow: "none",
                    "&:hover": {
                      backgroundColor: accent,
                      filter: "brightness(0.92)",
                      boxShadow: "none",
                    },
                  }}
                >
                  {saving ? "…" : t("app.save")}
                </Button>
              </Box>
            </Box>
          );
        })()}
      </Popover>

      <Toast open={openSnackbar} message={snackbarMessage} severity="success" autoHideDuration={2000} onClose={() => setOpenSnackbar(false)} />

      <Menu
        anchorEl={colMenu?.anchorEl}
        open={Boolean(colMenu)}
        onClose={() => setColMenu(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { sx: { minWidth: 200 } } }}
      >
        <MenuItem
          onClick={() => {
            const tid = colMenu.tripId;
            setColMenu(null);
            setInsertDialogTrip({ tripId: tid, tripLabel: tid });
          }}
          dense
        >
          <AddLocationAltIcon sx={{ fontSize: 16, mr: 1.5, color: "success.main" }} />
          <Typography variant="body2">
            {t("schedule.insertStop.tooltip")}
          </Typography>
        </MenuItem>
        <MenuItem
          onClick={() => {
            const tid = colMenu.tripId;
            setColMenu(null);
            setShiftDialogTrip(tid);
          }}
          dense
          data-testid="col-menu-shift"
        >
          <ScheduleIcon sx={{ fontSize: 16, mr: 1.5, color: "primary.main" }} />
          <Typography variant="body2">{t("schedule.colMenu.shift")}</Typography>
        </MenuItem>
        <MenuItem
          onClick={() => {
            const tid = colMenu.tripId;
            setColMenu(null);
            openTripAction(tid, "duplicate");
          }}
          dense
        >
          <ContentCopyIcon sx={{ fontSize: 16, mr: 1.5, color: "info.main" }} />
          <Typography variant="body2">{t("schedule.colMenu.duplicate")}</Typography>
        </MenuItem>
        <MenuItem
          onClick={() => {
            const tid = colMenu.tripId;
            setColMenu(null);
            openTripAction(tid, "delete");
          }}
          dense
        >
          <DeleteIcon sx={{ fontSize: 16, mr: 1.5, color: "error.main" }} />
          <Typography variant="body2">{t("schedule.colMenu.delete")}</Typography>
        </MenuItem>
      </Menu>

      <ShiftTimesDialog
        open={Boolean(shiftDialogTrip)}
        tripIds={shiftDialogTrip ? [shiftDialogTrip] : []}
        tripLabel={shiftDialogTrip || ""}
        onClose={() => setShiftDialogTrip(null)}
      />

      {tripAction?.kind === "duplicate" && tripAction.trip && (
        <EditTripDialog
          open
          trip={tripAction.trip}
          mode="duplicate"
          routeId={tripAction.trip.route_id}
          serviceId={tripAction.trip.service_id}
          onClose={() => setTripAction(null)}
          onCreated={(created) => {
            if (created?.trip_id) openPanel("trip", created.trip_id);
          }}
        />
      )}

      {tripAction?.kind === "delete" && (
        <CascadePreviewDialog
          open
          entity="trip"
          entityId={tripAction.tripId}
          entityLabel={tripAction.trip?.trip_headsign || tripAction.tripId}
          onCancel={() => setTripAction(null)}
          onConfirm={handleDeleteTrip}
        />
      )}

      {insertDialogTrip && (
        <InsertStopDialog
          open={Boolean(insertDialogTrip)}
          onClose={() => setInsertDialogTrip(null)}
          tripId={insertDialogTrip.tripId}
          tripLabel={insertDialogTrip.tripLabel}
          existingStopTimes={stopTimes
            .filter((st) => st.trip_id === insertDialogTrip.tripId)
            .sort((a, b) => a.stop_sequence - b.stop_sequence)}
          stopsMap={stopsMap}
        />
      )}

      <EditStopTimeDialog
        open={Boolean(stopTimeDetail)}
        stopTime={stopTimeDetail}
        onClose={() => setStopTimeDetail(null)}
      />
    </Box>
  );
};

// Memoised: GTFSApp re-renders often and the grid's render costs more than a shallow prop compare.
export default memo(ScheduleGrid);
