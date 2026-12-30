/**
 * The reader's lens « Avant | Après ». Two hooks: the feed's effects read `lensKey` and are declared before the
 * draft's screen, whose state the lens's effects read in turn; `useReaderLensState` owns the state at the top of the
 * app and `useReaderLens` runs the effects after the screen's.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReaderLens from "../reader/ReaderLens";
import { projectExplorerPath } from "../../utils/routes";
import { fetchWithSession, getSessionId, setReaderLens } from "../../utils/sessionManager";
import { formatDate } from "../../utils/formatDate";
import { LENS_LOST_EVENT, NAVIGATE_EVENT, RESIMULATE_EVENT } from "../../utils/appEvents";
import { dayOnSide, deliveredPeriodOf, sourceDayOf, sourceIdOf } from "../../utils/periodDates";
import { selectInReader } from "../../utils/readerSelection";

export function useReaderLensState() {
  // `draftView`, as the Change Studio publishes it: { projectId, previewId, operations, touched: [{ route, label,
  // date }], simulating, applied }. « Après » reads that draft through the API's lens and every view again.
  const [draftView, setDraftView] = useState(null);
  const [lensSide, setLensSide] = useState("before");
  const [lensKey, setLensKey] = useState(0);
  return { draftView, setDraftView, lensSide, setLensSide, lensKey, setLensKey };
}

/** `draftScreenRef` is read inside the effects: the screen as it stands when they run. */
export default function useReaderLens({ project, projectId, route, ownsOpenNetwork, draftScreen, draftScreenRef, draftKind, setDraftViewMode, draftView, setDraftView, lensSide, setLensSide, setLensKey, selectedRoute, selectedDirection, directions = [], selectedDate, routes, baseUrl, language, editing, showToast, t, navigate, dataVersion = 0 }) {
  // The lens is offered in the project's own reader (/p/:id/voir) only.
  const lensVisible = Boolean(project?.job === "modify" && ownsOpenNetwork && route.name === "projectExplorer" && draftView?.projectId === project.id);
  const lensPreview = lensVisible && lensSide === "after" && draftView?.previewId ? draftView.previewId : null;
  const lensSetRef = useRef(null);
  useEffect(() => {
    if (lensSetRef.current === lensPreview) return;
    lensSetRef.current = lensPreview;
    setReaderLens(lensPreview);
    setLensKey((k) => k + 1);
    // The lens alone leads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lensPreview]);
  // Another project (or none): the lens is « Avant » again. Between a project's steps and its reader the side is kept.
  const lensProjectRef = useRef(projectId);
  useEffect(() => {
    if (lensProjectRef.current === projectId) return;
    lensProjectRef.current = projectId;
    setLensSide(draftScreenRef.current ? "after" : "before");
  }, [projectId, draftScreenRef, setLensSide]);
  // On « Après », at the line and on a date a change shows on when one is named.
  const openReader = useCallback(
    (pid, line = null) => {
      setLensSide("after");
      navigate(projectExplorerPath(pid, line?.route ? "horaires" : "apercu"));
      if (line?.route) setTimeout(() => window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { target: "schedule", routeId: line.route, date: line.date || null } })), 0);
    },
    [navigate, setLensSide],
  );
  // The draft is no longer simulated (expired, or the working copy changed): back to the working copy, said once per
  // draft, and the change simulated again (ChangeStudio listens).
  const lensLostRef = useRef(new Set());
  useEffect(() => {
    const handler = (e) => {
      const id = e?.detail?.previewId || null;
      if (!id || lensLostRef.current.has(id)) return;
      lensLostRef.current.add(id);
      setLensSide("before");
      setDraftView((d) => (d && d.previewId === id ? { ...d, previewId: null, simulating: false } : d));
      showToast(t(e.detail.code === "PREVIEW_STALE" ? "lens.lost.stale" : "lens.lost"), "info");
      window.dispatchEvent(new CustomEvent(RESIMULATE_EVENT));
    };
    window.addEventListener(LENS_LOST_EVENT, handler);
    return () => window.removeEventListener(LENS_LOST_EVENT, handler);
  }, [showToast, t, setDraftView, setLensSide]);
  // The trips of a line the draft changes, before → after, the new ones marked in the grid: what a map cannot show of
  // a change of service.
  const touchedSig = (draftView?.touched || []).map((l) => String(l.route)).join("|");
  const draftAfter = lensVisible && lensSide === "after" && Boolean(draftView?.draftSession);
  const comparing = Boolean(lensPreview || draftAfter);
  const draftOpen = lensVisible && Boolean(draftView?.draftSession) && !draftView?.applied;
  // A draft of one period runs on other dates than its working copy: each side opens on its own day.
  const periodSig = JSON.stringify(draftOpen ? deliveredPeriodOf(project) : null);
  const draftPeriod = useMemo(() => JSON.parse(periodSig), [periodSig]);
  const sideShownRef = useRef(null);
  useEffect(() => {
    const shown = draftPeriod ? `${draftView.draftSession}|${lensSide}` : null;
    if (sideShownRef.current === shown) return;
    sideShownRef.current = shown;
    if (!draftPeriod || !selectedDate) return;
    const day = dayOnSide(draftPeriod, lensSide, selectedDate);
    if (day !== selectedDate) selectInReader({ date: day });
    // The side and the draft's opening lead: a day the person picks afterwards stays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftPeriod, draftView?.draftSession, lensSide]);
  // An inferred direction's number is each side's own reading of the line, which a draft can swap: such a line is
  // compared whole, its trips that write no direction on both sides.
  const shownInferred = Boolean(directions.find((d) => (d.direction_id !== null ? String(d.direction_id) : "null") === String(selectedDirection))?.inferred);
  const comparedDirection = shownInferred ? "null" : selectedDirection;
  const [lensCompare, setLensCompare] = useState(null);
  useEffect(() => {
    setLensCompare(null);
    if (!comparing || !selectedRoute || !comparedDirection || !selectedDate) return undefined;
    if (!touchedSig.split("|").includes(String(selectedRoute))) return undefined;
    const controller = new AbortController();
    const read = (headers, day = selectedDate) =>
      fetchWithSession(`${baseUrl}/stops_and_times/${encodeURIComponent(selectedRoute)}/${encodeURIComponent(comparedDirection)}/${day.replace(/-/g, "")}`, { signal: controller.signal, ...(headers ? { headers } : {}) })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    const tripsOf = (body) => new Set((body?.stop_times || []).map((st) => String(st.trip_id)));
    // An explicit empty lens, or the working copy's own session while the screen works in its draft.
    const sourceDay = (draftPeriod && sourceDayOf(draftPeriod, selectedDate)) || selectedDate;
    Promise.all([read(lensPreview ? { "X-View-Preview": "" } : { "X-Session-ID": getSessionId() }, sourceDay), read(null)]).then(([base, draft]) => {
      if (controller.signal.aborted) return;
      const before = tripsOf(base);
      const after = tripsOf(draft);
      const kept = new Set([...after].map((id) => sourceIdOf(draftPeriod, id)));
      setLensCompare({ route: String(selectedRoute), before: before.size, after: after.size, added: new Set([...after].filter((id) => !before.has(sourceIdOf(draftPeriod, id)))), removed: [...before].filter((id) => !kept.has(id)).length });
    });
    return () => controller.abort();
  }, [comparing, lensPreview, selectedRoute, comparedDirection, selectedDate, touchedSig, baseUrl, draftPeriod]);
  // What the draft changes, entity by entity (GET /transform/draft/marks): the lines' states on both sides and the shown
  // line's trips and calls for the grid. Read once the draft is a session of its own; a server without them says none.
  // Asked at once on every move of the draft or of the line shown, the summary and that line in one answer; a burst of
  // edits waits behind the reading under way and is asked once it lands. What is on screen stays until the next answer.
  // `version` is the data version the answer was asked at: what the grid marked itself after it stands until it lands.
  const [marks, setMarks] = useState(null);
  const askRef = useRef({ busy: false, next: null });
  const draftRef = useRef(null);
  draftRef.current = draftOpen ? draftView.draftSession : null;
  useEffect(() => {
    if (!draftOpen) {
      setMarks(null);
      return;
    }
    const state = askRef.current;
    const ask = (params) => {
      if (state.busy) {
        state.next = params;
        return;
      }
      state.busy = true;
      fetchWithSession(`${baseUrl}/transform/draft/marks${params.route ? `?route=${encodeURIComponent(params.route)}` : ""}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => {
          if (body && body.state === "ready" && draftRef.current === params.draft) setMarks({ ...body, version: params.version, draft: params.draft });
        })
        .catch(() => {})
        .finally(() => {
          state.busy = false;
          const next = state.next;
          state.next = null;
          if (next) ask(next);
        });
    };
    ask({ draft: draftView.draftSession, route: selectedRoute ? String(selectedRoute) : "", version: dataVersion });
  }, [draftOpen, draftView?.draftSession, dataVersion, selectedRoute, baseUrl]);
  const shownMarks = marks && marks.draft === draftRef.current ? marks : null;
  const markedLine = shownMarks?.lines?.[String(selectedRoute)] ? String(selectedRoute) : null;
  const lineMarks = shownMarks?.line && shownMarks.line.route === String(selectedRoute) ? shownMarks.line : null;
  const markSide = lensSide === "after" ? "after" : "before";
  // The other side's shapes of a line the draft changes, read with that side's own session: the path it had (« Après »)
  // or will have (« Avant »), drawn under the shown one where it differs.
  const [otherShapes, setOtherShapes] = useState(null);
  const markedStatus = markedLine ? shownMarks?.lines?.[markedLine] : null;
  useEffect(() => {
    setOtherShapes(null);
    if (markedStatus !== "changed" || !selectedDirection || !draftView?.draftSession) return undefined;
    const controller = new AbortController();
    const main = getSessionId();
    const headers = markSide === "after" ? { "X-Session-ID": main } : { "X-Session-ID": draftView.draftSession, "X-Working-Copy": main };
    fetchWithSession(`${baseUrl}/shapes/${encodeURIComponent(markedLine)}/${encodeURIComponent(selectedDirection)}`, { signal: controller.signal, headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((rows) => {
        if (controller.signal.aborted || !Array.isArray(rows)) return;
        const byId = {};
        for (const p of rows) (byId[p.shape_id] = byId[p.shape_id] || []).push([Number(p.shape_pt_sequence), parseFloat(p.shape_pt_lat), parseFloat(p.shape_pt_lon)]);
        const shapes = {};
        for (const [id, pts] of Object.entries(byId)) shapes[id] = pts.sort((a, b) => a[0] - b[0]).map(([, lat, lon]) => [lat, lon]);
        setOtherShapes({ route: markedLine, direction: String(selectedDirection), side: markSide, shapes });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [markedLine, markedStatus, shownMarks?.key, selectedDirection, markSide, draftView?.draftSession, baseUrl]);
  // Whenever a draft is open on a line, even one it has not touched yet: the grid marks a retouche the moment it shows.
  const changeMarks = useMemo(() => {
    if (!draftOpen || !selectedRoute) return null;
    const route = String(selectedRoute);
    const line = lineMarks || { route, status: null, trips: {}, calls: { after: {}, before: {} } };
    const shapes = otherShapes && otherShapes.route === route && otherShapes.side === markSide && otherShapes.direction === String(selectedDirection) ? otherShapes.shapes : null;
    return { side: markSide, draft: draftView.draftSession, version: shownMarks ? shownMarks.version : -1, line, stops: shownMarks?.stops || null, otherShapes: shapes };
  }, [draftOpen, selectedRoute, lineMarks, markSide, draftView?.draftSession, shownMarks, otherShapes, selectedDirection]);
  // What the panels a person opens read of the draft (contexts/ChangeMarksContext).
  const marksContext = useMemo(() => (draftOpen && shownMarks ? { side: markSide, summary: shownMarks, draftSession: draftView.draftSession, period: draftPeriod } : null), [draftOpen, shownMarks, markSide, draftView?.draftSession, draftPeriod]);
  // A line's state on the side shown: a line added exists on « Après » only, one removed on « Avant » only.
  const routeMarks = useMemo(() => {
    if (!lensVisible) return null;
    const out = new Map();
    for (const id of touchedSig ? touchedSig.split("|") : []) out.set(id, "changed");
    for (const [id, status] of Object.entries(shownMarks?.lines || {})) out.set(id, status);
    return out.size ? out : null;
  }, [lensVisible, touchedSig, shownMarks]);
  const markedRoutes = useMemo(() => (routeMarks ? new Set(routeMarks.keys()) : null), [routeMarks]);
  const lensCompareShown = lensCompare && comparing && lensCompare.route === String(selectedRoute) ? lensCompare : null;
  const lineLabelOf = (id) => {
    const r = routes.find((x) => String(x.route_id) === String(id));
    return r ? String(r.route_short_name || r.route_long_name || id) : String(id);
  };
  // The Change Studio is not mounted in the reader: a simulation it left running is not waited for here.
  const lensDraft = draftView ? { ...draftView, simulating: false } : null;
  const readerLensBar = lensVisible ? (
    <ReaderLens
      draft={lensDraft}
      side={lensSide}
      onSide={setLensSide}
      compare={lensCompareShown ? { label: lineLabelOf(lensCompareShown.route), date: selectedDate ? formatDate(`${selectedDate}T12:00:00`, language) : "", before: lensCompareShown.before, after: lensCompareShown.after, added: lensCompareShown.added.size, removed: lensCompareShown.removed } : null}
      onLine={(line) => window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { target: "schedule", routeId: line.route, date: line.date || null } }))}
      onReport={draftScreen && draftKind === "brief" ? () => setDraftViewMode("change") : null}
      editing={editing}
      retouching={draftScreen}
      compact={draftKind === "hand"}
    />
  ) : null;
  // A draft's screen says its side in the header (transform/DraftBar), no band over the reader.
  const showLensInReader = route.name === "projectExplorer" && Boolean(readerLensBar) && Boolean(draftView?.previewId || draftView?.draftSession) && !(draftScreen && (draftKind === "hand" || draftKind === "brief"));
  return { openReader, markedRoutes, routeMarks, changeMarks, marksContext, lensCompareShown, readerLensBar, showLensInReader };
}
