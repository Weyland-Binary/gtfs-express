import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  lazy,
  Suspense,
} from "react";
import "./GTFSApp.css";
import Header from "./Header/Header";
import { phoneContinued, useOnArrival, usePhone, useSmallTouch } from "../utils/layout";
import AppShell from "./AppShell";
import EditModeToggle, { DeliverButton } from "./edit/EditModeToggle";
import DetailPanel from "./DetailPanel";
import {
  Typography,
  Box,
  Alert,
} from "@mui/material";
import CircularProgress from "@mui/material/CircularProgress";
import DirectionsBusIcon from "@mui/icons-material/DirectionsBus";
import LinearProgress from "@mui/material/LinearProgress";
import StudioScope from "./studio/StudioScope";
import StudioTopBar from "./studio/StudioTopBar";
import Home from "./home/Home";
import CommandPalette from "./CommandPalette";
import ShortcutsHelpDialog from "./ShortcutsHelpDialog";
import ChatAssistantFAB from "./chat/ChatAssistantFAB";
import { openModifyProject } from "../utils/modifyProject";
import useReaderLens, { useReaderLensState } from "./app/useReaderLens";
import { ChangeMarksProvider } from "../contexts/ChangeMarksContext";
import useAppRoutes, { TAB_SLUG, useExplorerView } from "./app/useAppRoutes";
import { networkSourceOf, rememberNetworkSource } from "./app/networkSource";
import useWorkingCopyClock from "./app/useWorkingCopyClock";
import useBackgroundValidation from "./app/useBackgroundValidation";
import { useReportWarm } from "../utils/reportWarm";
import useDraftScreen from "./app/useDraftScreen";
import useProjectHolding from "./app/useProjectHolding";
import useAppChrome from "./app/useAppChrome";
import useFeedLoading from "./app/useFeedLoading";
import ReaderBody from "./app/ReaderBody";
import Deferred from "./app/Deferred";
import ErrorBoundary from "./ErrorBoundary";
import StepNav, { stepFor } from "./steps/StepNav";
import { Rail } from "./AppShell";
import { useRoute, useNavigate, resolveRoute, explorerPath, getNetworkId, newNetworkId, projectPath, projectExplorerPath, MODIFY_PATH, sharePath } from "../utils/routes";
import { createProject, getProject, listProjects, removeProject, uniqueProjectName, updateProject, useProject, withJournal, withReference, configureRemote, remoteEnabled, refreshProjects, deliveryOf, withDelivery, setDeliveryResolver, whenOnServer } from "../utils/projectStore";
import { isEmptyWork, letGoIfEmpty } from "../utils/emptyWork";
import { modifyProjectsOf } from "../utils/changeStates";
import { noteCatalogOpening, projectsOfFiles } from "../utils/networkRecognition";
import { askAboutKnownProjects, askResume, resumeHere } from "../utils/knownProject";
import { answerAsHolding } from "../utils/tabPresence";
import KnownProjectDialog from "./app/KnownProjectDialog";
import WaySwitchDialog from "./app/WaySwitchDialog";
import { withWay } from "../utils/waySwitch";
import { listWorkspaceProjects, getWorkspaceProject, createWorkspaceProject, patchWorkspaceProject, deleteWorkspaceProject, freezeWorkspaceVersion, deleteWorkspaceVersion, takeWorkspaceProject, openWorkspaceNetworkFromVersion, setProjectReady } from "../utils/projectApi";
import { licenceLockOf, openPaywall, useFeatures } from "../utils/featuresApi";
import { needsAdoption } from "../utils/aggregateApi";
import PricingDialog from "./PricingDialog";
import { trackUi, trackVisit } from "../utils/uiTelemetry";
import WorksDialog from "./home/WorksDialog";
import ImmersionLayer from "./app/ImmersionLayer";
import { homeGroundOf } from "./home/inkGround";
import { arrive, hasScreen, zoomIn } from "../utils/immersion";
import { beginOpening, endOpening } from "../utils/networkOpening";
import { noteImport } from "../utils/importNotes";
import { useAccount } from "../contexts/AccountContext";

import Accessibility from "./Accessibility";
// What the first screen never needs loads on demand, behind a loader (Deferred). The comparison and the accessibility
// statement stay in the bundle: StepDelivery and the footer import parts of them.
const SharedFeedLanding = lazy(() => import("./share/SharedFeedLanding"));
const InspectLanding = lazy(() => import("./admin/InspectLanding"));
const ValidationErrorsPage = lazy(() => import("./ValidationErrorsPage"));
const ProjectPage = lazy(() => import("./steps/ProjectPage"));
const LegalPage = lazy(() => import("./legal/LegalPage"));
const ValidationRulesPage = lazy(() => import("./rules/ValidationRulesPage"));
// A phone's own Home and the screen that hands the application over to a computer (utils/layout).
const MobileHome = lazy(() => import("./home/MobileHome"));
const MobileRelay = lazy(() => import("./app/MobileRelay"));
const MobileBar = lazy(() => import("./home/MobileBar"));
// While a phone's page loads, its ground and its bar's place: no white page, nothing moving down once it is there.
const phoneGround = <Box sx={(theme) => ({ minHeight: "100dvh", backgroundColor: homeGroundOf(theme) })} />;
const phoneBarPlace = (
  <Box sx={(theme) => ({ display: "flex", alignItems: "center", minHeight: 60, pt: "env(safe-area-inset-top)", backgroundColor: theme.palette.background.paper, borderBottom: `1px solid ${theme.palette.divider}` })}>
    <Box sx={{ height: 44 }} />
  </Box>
);
import API_BASE_URL from "../config";
import {
  getSessionId,
  fetchWithSession,
  newSessionId,
  setSessionId,
  validatedSession,
} from "../utils/sessionManager";
import { rememberedName } from "./common/AcknowledgementForm";
import { approvalOf, approvalRequired } from "../utils/deliverablesApi";
import { summarizeReport } from "../utils/validationSummary";
import { reportStaleness } from "../utils/reportStaleness";
import { humanError } from "../utils/humanError";
import { writtenDirectionOf } from "../utils/readerSelection";
import { useLanguage } from "../contexts/LanguageContext";
import { useThemeMode } from "../contexts/ThemeContext";
import { useEditMode } from "../contexts/EditModeContext";
import { useDetailPanel } from "../contexts/DetailPanelContext";
import { useDestructiveGuard } from "../contexts/DestructiveGuardContext";
import { CHAT_OPEN_EVENT, CLOSE_VALIDATION_REPORT_EVENT, DELIVERED_EVENT, FIND_NETWORK_EVENT, OPEN_CHANGE_STUDIO_EVENT, OPEN_OFFER_EVENT, OPEN_SHEETS_EVENT, PAYWALL_EVENT, PRICING_EVENT, REVIEW_ERRORS_EVENT, TIMETABLES_FAILED_EVENT, TIMETABLES_WHOLE_EVENT, VALIDATION_REFRESHED_EVENT } from "../utils/appEvents";
import { endTimetables, getTimetablesLoading } from "../utils/timetablesLoading";

// The loader's rotating messages, by their i18n keys: their count is the rotation's period, read by an effect
// that must not depend on the translated strings.
const LOADING_MESSAGE_KEYS = Object.freeze(["app.loadingStep1", "app.loadingStep2", "app.loadingStep3"]);

function GTFSApp() {
  const baseUrl = API_BASE_URL;
  const { t, language } = useLanguage();
  const { mode: themeMode } = useThemeMode();
  const phone = usePhone();
  const smallTouch = useSmallTouch();
  const [phoneGoesOn, setPhoneGoesOn] = useState(phoneContinued);
  // The share each network of this tab was opened from: its link is the one address of it a computer can open.
  const sharedFromRef = useRef({});
  const {
    dataVersion,
    editing,
    statusReady,
    exitEditMode,
    resetEditStateLocal,
    markDataChanged,
    refreshStatus,
    showToast,
    touchedEntities,
    clearTouchedEntities,
    pendingEdits,
    holdEditing,
    releaseEditing,
    enterEditMode,
    editHold,
  } = useEditMode();
  const { openPanel, closePanel, entity, sqlConsoleVisible, showSqlConsole, hideSqlConsole } = useDetailPanel();
  const { guard, isViewDirty } = useDestructiveGuard();
  const LOADING_MESSAGES = LOADING_MESSAGE_KEYS.map((key) => t(key));
  const [feedEpoch, setFeedEpoch] = useState(0);
  // A new network gets a new epoch for the feed-bound views and a new handle for its URLs (/r/:id/…). `source`
  // (catalogue | upload | sample | version, null for a shared copy) becomes a modify project's reference origin.
  const openedNewNetwork = (source = null, { fingerprint = null } = {}) => {
    // The stop times of the network shown before, if they were still loading, are no longer this screen's to follow.
    if (getTimetablesLoading() && getTimetablesLoading().sessionId !== getSessionId()) endTimetables();
    networkIdRef.current = newNetworkId();
    rememberNetworkSource(networkIdRef.current, source, { fingerprint });
    setFeedEpoch((e) => e + 1);
  };
  // The URL leads the explorer's view: a tab click, Back, a reload or a sent link land on the same view. `:id` is
  // this tab's handle of the open network, never the session id.
  const route = useRoute();
  const navigate = useNavigate();
  const routeRef = useRef(route);
  routeRef.current = route;
  const inExplorer = route.name === "explorer" || route.name === "projectExplorer";
  const view = inExplorer ? route.params.tab : null;
  const projectId = route.name === "project" || route.name === "projectExplorer" ? route.params.id : null;
  const [project, updateOpenProject] = useProject(projectId);
  const networkIdRef = useRef(getNetworkId());
  // ── The reader's lens: « Avant | Après » (components/reader/ReaderLens) ──
  const { draftView, setDraftView, lensSide, setLensSide, lensKey, setLensKey } = useReaderLensState();
  // Bumped when a plan is handed over to the project already open, so the page reads the hand-over again.
  const [, setHandoverTick] = useState(0);
  const handoverMoved = useCallback(() => setHandoverTick((n) => n + 1), []);
  const { selectedMainTab, setSelectedMainTabState, selectedMainTabRef, goToView, setSelectedMainTab, showValidationReport, setShowValidationReport, closeValidationPage } = useExplorerView({ view, navigate, networkIdRef, guard, isViewDirty });
  // ── The feed: its lists, their loading and the reader's navigation events (app/useFeedLoading) ──
  const feed = useFeedLoading({ baseUrl, t, dataVersion, lensKey, entity, editing, showToast, networkIdRef, selectedMainTab, setSelectedMainTab, setShowValidationReport });
  const { agencies, setAgencies, routes, setRoutes, selectedRoute, setSelectedRoute, selectedDirection, directions, selectedDate, setSelectedAgency, selectedRouteDetails, setSelectedRouteDetails, error, setError, chosenRouteRef, fetchAgencies, fetchAgenciesRef } = feed;
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [validationReport, setValidationReport] = useState(null);
  // A fresh report clears the "modified since report" markers of the edits made before `startedAt` (when its request
  // was issued); a report older than the one adopted (two overlapping runs) is ignored.
  const lastReportStartedAtRef = useRef(0);
  // The copy the report checked: a draft resumed with its corrections, or « Avant » and « Après » swapped, puts another
  // copy on screen than the one its report says, and it is checked again as after an edit.
  const reportSessionRef = useRef(null);
  // A network opened before its verdict: the first report that comes is the one of the network as opened.
  const firstVerdictAwaitedRef = useRef(false);
  const adoptReport = useCallback(
    (report, startedAt = Date.now(), session = validatedSession()) => {
      if (startedAt < lastReportStartedAtRef.current) return;
      lastReportStartedAtRef.current = startedAt;
      reportSessionRef.current = session;
      setValidationReport(report);
      if (firstVerdictAwaitedRef.current && report && !report.unverified) {
        firstVerdictAwaitedRef.current = false;
        setValidationBaseline(summarizeReport(report));
      }
      clearTouchedEntities(startedAt);
    },
    [clearTouchedEntities],
  );
  const { stale: validationStale, reason: staleReason } = reportStaleness({
    hasReport: Boolean(validationReport?.errors),
    touchedCount: Object.keys(touchedEntities || {}).length,
    reportSession: reportSessionRef.current,
    shownSession: validatedSession(),
    mainSession: getSessionId(),
    draftSession: draftView?.draftSession || null,
    draftEdits: Number(draftView?.edits) || 0,
  });
  // The counts at feed load: the repair banner measures progress against them, never updated by re-validation.
  const [validationBaseline, setValidationBaseline] = useState(null);
  // Rows the tolerant loader dropped at upload ({table: droppedCount}): the AI context says those duplicate-key
  // findings are already resolved.
  const [importAdjustments, setImportAdjustments] = useState(null);
  // A network just opened takes its own verdict or none (an "unverified" report, the validator not run, is no
  // verdict): the previous network's report, baseline and import adjustments never pass to it, and without a
  // verdict the background validator runs for it.
  const takeNetworkReport = (report, dropped = null) => {
    const verdict = report && typeof report === "object" && !report.unverified ? report : null;
    firstVerdictAwaitedRef.current = !verdict;
    lastReportStartedAtRef.current = 0;
    reportSessionRef.current = verdict ? getSessionId() : null;
    setValidationReport(verdict);
    // The repair banner's baseline uses the same weighted tally as every other screen (utils/validationSummary.js),
    // else « X of Y fixed » drifts from what the page shows.
    setValidationBaseline(verdict ? summarizeReport(verdict) : null);
    setImportAdjustments(dropped);
  };
  // A large network was read before its stop times were in. Once they are, everything is read again on the whole
  // network, with what its import folded; if they could not be loaded, the server closed the network: said, and Home.
  useEffect(() => {
    const whole = (event) => {
      if (event.detail?.sessionId !== getSessionId()) return;
      const dropped = event.detail.importAdjustments || {};
      const total = Object.values(dropped).reduce((sum, n) => sum + (Number(n) || 0), 0);
      if (total > 0) {
        setImportAdjustments(dropped);
        showToast(t("upload.duplicatesDropped", { count: total }), "warning");
      }
      markDataChanged();
    };
    const failed = (event) => {
      if (event.detail?.sessionId !== getSessionId()) return;
      const said = humanError({ status: event.detail.status, body: event.detail.refusal || {} }, t);
      showToast(t("timetables.failed", { reason: said?.message || "" }), "error");
      setValidationReport(null);
      setValidationBaseline(null);
      setImportAdjustments(null);
      setAgencies([]);
      setRoutes([]);
      setSelectedAgency("");
      setSelectedRoute(null);
      setSelectedRouteDetails(null);
      navigate("/");
    };
    window.addEventListener(TIMETABLES_WHOLE_EVENT, whole);
    window.addEventListener(TIMETABLES_FAILED_EVENT, failed);
    return () => {
      window.removeEventListener(TIMETABLES_WHOLE_EVENT, whole);
      window.removeEventListener(TIMETABLES_FAILED_EVENT, failed);
    };
    // The setters and the route's navigate are stable; the texts follow the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markDataChanged, showToast, t, navigate]);

  // The shared landing (/partage/:token; `?share=` redirects there).
  const shareToken = route.name === "share" ? route.params.token : null;
  const { me } = useAccount();
  const { features, loaded: featuresLoaded } = useFeatures();
  // With the server's workspace on, the browser store is its cache; a version is frozen from this tab's working
  // copy only when the project's network is the one open here.
  const workspaceOn = Boolean(features?.workspace?.enabled);
  // Read by the store when the server does not list a project of this browser's token: such a project is kept until
  // attached, never forgotten because the person signed in.
  const signedInRef = useRef(false);
  signedInRef.current = Boolean(me);
  useEffect(() => {
    if (!workspaceOn) return undefined;
    configureRemote({
      signedIn: () => signedInRef.current,
      list: listWorkspaceProjects,
      get: getWorkspaceProject,
      create: createWorkspaceProject,
      patch: patchWorkspaceProject,
      remove: deleteWorkspaceProject,
      freeze: freezeWorkspaceVersion,
      deleteVersion: deleteWorkspaceVersion,
      sessionOf: (p) => (p?.network?.network_id && p.network.network_id === networkIdRef.current ? getSessionId() : null),
    });
    // A project's own acts wait until it is on the server (a project made a moment ago is saved a tick later).
    setProjectReady(whenOnServer);
    return () => {
      setProjectReady(null);
      configureRemote(null);
    };
  }, [workspaceOn]);
  // Signing in or out changes whose projects the server lists: the works are read again.
  const signedIn = Boolean(me);
  const signedInSeen = useRef(signedIn);
  useEffect(() => {
    if (signedInSeen.current === signedIn) return;
    signedInSeen.current = signedIn;
    if (remoteEnabled()) refreshProjects();
  }, [signedIn]);
  // What a modify project receives when it opens, by project id: { brief, focus, kind } (a brief from the assistant).
  const handoverRef = useRef({});
  useEffect(() => {
    const handler = () => navigate(MODIFY_PATH);
    window.addEventListener(FIND_NETWORK_EVENT, handler);
    return () => window.removeEventListener(FIND_NETWORK_EVENT, handler);
  }, [navigate]);
  const feedLoadedRef = useRef(false);
  const pendingHandoverRef = useRef(null);
  // The project maker of useAppRoutes, declared later: reached through this ref by the « Modifier » handler above it.
  const createModifyLateRef = useRef(null);
  const readerFocusRef = useRef(null);
  readerFocusRef.current = entity?.type === "route" && entity.id ? String(entity.id) : chosenRouteRef.current && chosenRouteRef.current.network === networkIdRef.current ? chosenRouteRef.current.route : null;
  // Back to a modify project's change (`step` null: the step it was left at), the reader's line in focus there.
  // A work left holding nothing is let go (and the empty draft opened for it): « Mes travaux » keeps only what the
  // person made. The server's own count of the draft's retouches decides, never a count the browser may not have yet.
  const leftProjectRef = useRef(null);
  useEffect(() => {
    const left = leftProjectRef.current;
    leftProjectRef.current = projectId;
    if (!left || left === projectId) return;
    letGoIfEmpty(left, { handle: networkIdRef.current, t });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  useEffect(() => {
    // Empty works left behind (a tab closed, another device) go once they have been idle half a day.
    const idle = Date.now() - 12 * 60 * 60 * 1000;
    for (const p of listProjects()) if (isEmptyWork(p, t) && Date.parse(p.updated_at || "") < idle && p.network?.network_id !== networkIdRef.current) removeProject(p.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toChange = useCallback(
    (pid, step = 3) => {
      const focus = readerFocusRef.current;
      if (focus) handoverRef.current[pid] = { brief: null, ...(handoverRef.current[pid] || {}), focus };
      navigate(projectPath(pid, step));
    },
    [navigate],
  );
  useEffect(() => {
    const handler = (e) => {
      const brief = typeof e?.detail?.brief === "string" && e.detail.brief.trim() ? e.detail.brief : null;
      // The way chosen at « Modifier » (« hand » | « brief »): a draft of the other way holding work is abandoned for it
      // only when the person says so (utils/waySwitch).
      const kind = e?.detail?.kind === "hand" || e?.detail?.kind === "brief" ? e.detail.kind : brief ? "brief" : null;
      // Every change of the network open here happens in ONE project: the one on screen, else this browser's modify
      // project that already works on it; never a second project bound to the same working copy.
      const current = routeRef.current;
      const handle = networkIdRef.current;
      const onScreen = current.name === "projectExplorer" || current.name === "project" ? getProject(current.params.id) : null;
      // `fresh` asks for a new project (« Nouveau projet »).
      const fresh = Boolean(e?.detail?.fresh);
      const own = !feedLoadedRef.current ? null : onScreen?.job === "modify" && onScreen.network?.network_id === handle ? onScreen : fresh ? null : modifyProjectsOf(listProjects(), handle)[0] || null;
      if (own) {
        const focus = readerFocusRef.current;
        withWay(own, kind, (way) => {
          if (way.kind) handoverRef.current[own.id] = { brief, focus, ...way };
          toChange(own.id);
          setHandoverTick((n) => n + 1);
        });
        return;
      }
      if (feedLoadedRef.current) {
        // The network is open: its draft opens in place, on the tab shown, with no address in between.
        const lock = licenceLockOf(accessRef.current);
        if (lock === "sign_in_required" || lock === "subscription_required") {
          openPaywall("studio", lock, () => window.dispatchEvent(new CustomEvent(OPEN_CHANGE_STUDIO_EVENT, { detail: e?.detail || {} })), "brief");
          return;
        }
        const focus = readerFocusRef.current;
        // The screen the person is on stays the screen they work on (the validation report included).
        const tab = current.name === "explorer" && current.params.tab ? current.params.tab : TAB_SLUG[selectedMainTabRef.current] || "apercu";
        const start = () => {
          const created = createModifyLateRef.current?.();
          if (!created) return;
          if (brief || focus || kind) handoverRef.current[created.id] = { brief, focus, kind };
          navigate(projectExplorerPath(created.id, tab));
        };
        // These very files already in a project of this browser: the person resumes it or starts another. The demo is
        // a sandbox: each try a fresh draft.
        const origin = networkSourceOf(handle);
        const known = fresh || origin.source === "sample" ? [] : projectsOfFiles(listProjects(), origin.fingerprint);
        if (!known.length) return start();
        askAboutKnownProjects(known).then((answer) => {
          if (answer?.fresh) return start();
          const chosen = answer?.resume;
          if (!chosen) return;
          withWay(chosen, kind, (way) => {
            if (way.kind) handoverRef.current[chosen.id] = { brief, focus, ...way };
            if (resumeHere(chosen, known, handle)) {
              navigate(projectExplorerPath(chosen.id, tab));
              setHandoverTick((n) => n + 1);
              return;
            }
            askResume(chosen.id);
            toChange(chosen.id);
            setHandoverTick((n) => n + 1);
          });
        });
        return;
      }
      pendingHandoverRef.current = brief || kind ? { brief, focus: null, kind } : null;
      navigate(MODIFY_PATH);
    };
    window.addEventListener(OPEN_CHANGE_STUDIO_EVENT, handler);
    return () => window.removeEventListener(OPEN_CHANGE_STUDIO_EVENT, handler);
  }, [navigate, toChange, showToast, t, selectedMainTabRef]);
  useEffect(() => {
    feedLoadedRef.current = agencies.length > 0;
  }, [agencies]);
  // The other tabs ask which network this one holds: a project bound to it is open here.
  useEffect(() => answerAsHolding(() => (feedLoadedRef.current ? networkIdRef.current : null)), []);
  const [pricing, setPricing] = useState(null);
  // The act asked without the licence, carried out once the licence runs, forgotten when the offer closes without it.
  const pendingModifyRef = useRef(null);
  const pricingClosedAtRef = useRef(0);
  // One visit per browser tab, for the operator's console (utils/uiTelemetry).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the visit is the arrival's: its language and theme then
  useEffect(() => trackVisit({ language, theme: themeMode }), []);
  // A screen of the reader opened on a network (utils/uiTelemetry: one row a day per screen, a use each time).
  const networkShown = agencies.length > 0;
  useEffect(() => {
    if (view && networkShown) trackUi("screen.open", view);
  }, [view, networkShown]);
  useEffect(() => {
    const handler = (e) => {
      trackUi("offer.asked", "pricing");
      trackUi("offer.shown", "pricing");
      setPricing({ reason: e?.detail?.reason || null, way: e?.detail?.way || null });
    };
    // A server refusal coming back just after the person closed the offer (an autosave retrying) does not reopen it;
    // an action of the person always does.
    const paywall = (e) => {
      if (!e?.detail?.explicit && Date.now() - pricingClosedAtRef.current < 60000) return;
      if (typeof e?.detail?.resume === "function") pendingModifyRef.current = e.detail.resume;
      const entitlement = e?.detail?.entitlement;
      const reason = entitlement === "edit" || entitlement === "deliver" ? entitlement : "studio";
      // Counted for the console: what was asked, or the server's refusal when no click of the person opened it.
      trackUi("offer.asked", e?.detail?.explicit ? e.detail.act || (reason === "deliver" ? "deliver" : "other") : "refusal");
      trackUi("offer.shown", e?.detail?.explicit ? reason : "refusal");
      const trial = e?.detail?.act === "trial_button";
      setPricing({ reason: trial ? null : reason, way: trial ? "trial" : null });
    };
    window.addEventListener(PRICING_EVENT, handler);
    window.addEventListener(PAYWALL_EVENT, paywall);
    return () => {
      window.removeEventListener(PRICING_EVENT, handler);
      window.removeEventListener(PAYWALL_EVENT, paywall);
    };
  }, []);
  // Which version a download delivers, asked before the export so the file is named after it: with
  // retouches since the last frozen version, a new one frozen from the working copy; else the version the working copy
  // is, or the last one. A shared project's version is delivered only approved (`blocked` says why).
  useEffect(() => {
    setDeliveryResolver(async () => {
      const current = resolveRoute(window.location.pathname);
      const pid = current.name === "project" || current.name === "projectExplorer" ? current.params.id : null;
      const record = pid ? getProject(pid) : null;
      if (!record || record.network?.network_id !== networkIdRef.current) return null;
      let edits = null;
      let base = null;
      try {
        // The working copy's state, a draft open or not: a download is the working copy.
        const res = await fetchWithSession(`${baseUrl}/session/status`, { cache: "no-store", headers: { "X-Session-ID": getSessionId() } });
        if (res.ok) {
          const snapshot = (await res.json())?.snapshot || null;
          edits = snapshot?.edits_since_version ?? null;
          base = snapshot?.version_id || null;
        }
      } catch {
        edits = null;
      }
      const delivery = deliveryOf(record, edits, base);
      if (!delivery) return null;
      const status = delivery.fresh ? "none" : approvalOf(record, delivery.version_id);
      const blocked = approvalRequired(record) && status !== "approved" ? { code: "NOT_APPROVED", n: delivery.n, status } : null;
      return { ...delivery, project_id: pid, blocked };
    });
    return () => setDeliveryResolver(null);
  }, [baseUrl]);
  // A delivery downloaded in a project that owns the network open here marks its version delivered (kept as long as
  // the project, never purged over the caps) and is recorded; a shared project's unapproved version records nothing.
  useEffect(() => {
    const handler = (e) => {
      const current = resolveRoute(window.location.pathname);
      const pid = current.name === "project" || current.name === "projectExplorer" ? current.params.id : null;
      const record = pid ? getProject(pid) : null;
      if (!record || record.network?.network_id !== networkIdRef.current) return;
      const said = e?.detail && "delivery" in e.detail;
      const resolved = said ? (e.detail.delivery && e.detail.delivery.project_id === pid ? e.detail.delivery : null) : deliveryOf(record, null);
      if (!resolved || resolved.blocked) return;
      if (approvalRequired(record) && (resolved.fresh || approvalOf(record, resolved.version_id) !== "approved")) return;
      const by = rememberedName() || null;
      const files = [e?.detail?.filename].filter(Boolean);
      updateProject(pid, (p) => withDelivery(p, { ...resolved, by, files }));
    };
    window.addEventListener(DELIVERED_EVENT, handler);
    return () => window.removeEventListener(DELIVERED_EVENT, handler);
  }, []);
  const [dataLoading, setDataLoading] = useState(false);
  // Set at once, before the state's render: a second click on the demo while a network loads starts nothing.
  const dataLoadingRef = useRef(false);
  dataLoadingRef.current = dataLoading;
  // The demo opening in Home's screen sets no dataLoading until it zooms: its own guard against a second click.
  const sampleBusyRef = useRef(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [showSelectorGuide, setShowSelectorGuide] = useState(false);

  useEffect(() => {
    const handler = () => setShowValidationReport(true);
    window.addEventListener(REVIEW_ERRORS_EVENT, handler);
    return () => window.removeEventListener(REVIEW_ERRORS_EVENT, handler);
  }, [setShowValidationReport]);

  // A guided chat repair broadcasts its fresh report: adopted so the header badge, the validation page and the chat
  // context stay in sync.
  useEffect(() => {
    const handler = (e) => {
      const report = e?.detail?.report;
      if (report && typeof report === "object") {
        adoptReport(report, e.detail.startedAt || Date.now());
      }
    };
    window.addEventListener(VALIDATION_REFRESHED_EVENT, handler);
    return () =>
      window.removeEventListener(VALIDATION_REFRESHED_EVENT, handler);
  }, [adoptReport]);

  // The SQL console and the validation page are two routes: showing one leaves the other.

  // A fix that opens the SQL console pushes its route over the validation page, so Back returns to the report; a page
  // still showing after that is closed, so a sender that navigates nowhere never leaves the person stuck on it.
  useEffect(() => {
    const handler = () => setTimeout(() => setShowValidationReport(false), 0);
    window.addEventListener(CLOSE_VALIDATION_REPORT_EVENT, handler);
    return () =>
      window.removeEventListener(CLOSE_VALIDATION_REPORT_EVENT, handler);
  }, [setShowValidationReport]);

  useEffect(() => {
    if (!dataLoading) {
      setLoadingStep(0);
      return;
    }
    const interval = setInterval(() => {
      setLoadingStep((prev) => (prev + 1) % LOADING_MESSAGE_KEYS.length);
    }, 2500);
    return () => clearInterval(interval);
  }, [dataLoading]);

  // Boot: an edit session the server still holds (/edit/status, disk truth) with nothing loaded here is hydrated,
  // else the person would be stuck on the uploader with their data still on the server.
  const hydratedFromEditRef = useRef(false);
  // True while a boot hydration runs: the route guard below waits for it
  // before deciding that an explorer URL has no network behind it.
  const hydratingRef = useRef(false);
  useEffect(() => {
    if (!statusReady) return;
    if (hydratedFromEditRef.current) return;
    // Whether a network is loaded is read as it stands when the status arrives (feedLoadedRef follows `agencies`
    // in the effect above): a list emptied later must not start a hydration.
    if (editing && !feedLoadedRef.current) {
      hydratedFromEditRef.current = true;
      hydratingRef.current = true;
      if (!networkIdRef.current) networkIdRef.current = newNetworkId();
      setDataLoading(true);
      // Reloaded on an explorer URL: stay on its view.
      fetchAgenciesRef.current({ keepView: ["explorer", "project", "projectExplorer"].includes(routeRef.current.name) }).finally(() => {
        hydratingRef.current = false;
        setDataLoading(false);
        setShowSelectorGuide(false);
      });
    }
  }, [statusReady, editing, fetchAgenciesRef]);

  // A reload or Back on /r/:id/… of this tab's network brings it back while the server holds its session; once the
  // heartbeat answers 404, or for another tab's handle, the page says the network is not open here and returns Home.
  // The boot route is the one the URL leads to, so a short form being redirected keeps its network.
  const bootRef = useRef({ route: route.redirect ? resolveRoute(route.redirect) : route, networkId: networkIdRef.current, tried: false });
  useEffect(() => {
    const boot = bootRef.current;
    if (!statusReady || boot.tried) return;
    boot.tried = true;
    if (editing) return;
    // A project names its network by the handle of the tab it was opened in: the same tab brings it back.
    const inProjectBoot = boot.route.name === "project" || boot.route.name === "projectExplorer";
    if (boot.route.name !== "explorer" && !inProjectBoot) return;
    const wanted = inProjectBoot ? getProject(boot.route.params.id)?.network?.network_id || null : boot.route.params.id;
    if (!boot.networkId || wanted !== boot.networkId) {
      if (!inProjectBoot) setError(t("explorer.notOpen"));
      return;
    }
    hydratingRef.current = true;
    setDataLoading(true);
    (async () => {
      try {
        const res = await fetchWithSession(`${baseUrl}/session/heartbeat`, { method: "POST" });
        if (!res.ok) {
          // Inside a project, the working copy that expired is said by the project's own notice, with « Reprendre ».
          if (inProjectBoot && res.status === 404) setSessionLost(true);
          else setError(t("explorer.notOpen"));
          return;
        }
        await fetchAgencies({ keepView: true });
        await refreshStatus();
      } catch {
        setError(t("explorer.notOpen"));
      } finally {
        hydratingRef.current = false;
        setDataLoading(false);
      }
    })();
    // Runs once, when the edit status is known; the rest are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusReady, editing]);

  // ── New projects (/modifier), the route guard, the SQL console's route (app/useAppRoutes) ──
  const { createModifyRef } = useAppRoutes({ route, navigate, agencies, features, featuresLoaded, t, validationReport, statusReady, dataLoading, editing, bootRef, hydratingRef, goToView, selectedMainTabRef, networkIdRef, handoverRef, pendingHandoverRef, inExplorer, view, sqlConsoleVisible, showSqlConsole, hideSqlConsole });
  createModifyLateRef.current = () => createModifyRef.current();


  // Live-session snapshot sent with every chat turn so the assistant can help repair THIS feed; the backend
  // re-sanitizes everything (best-effort context, not API).
  // The shell's aside, where the assistant docks beside the reader.
  const [assistantHost, setAssistantHost] = useState(null);
  const chatSessionContext = useMemo(() => {
    const tab = showValidationReport
      ? "validation"
      : { 0: "home", 1: "schedules", 3: "studio", 4: "compare", 5: "sheets", 6: "offer" }[selectedMainTab] || "home";
    // Real identifiers ground the generated SQL in this feed (the backend re-sanitizes and caps them). Array.isArray:
    // an error envelope can reach the agencies state (a failed upload-time migration) and must not crash the app.
    const agencyList = Array.isArray(agencies) ? agencies : [];
    const agencyIds = agencyList
      .map((a) => a.agency_id)
      .filter(Boolean)
      .slice(0, 10);
    const feed = agencyIds.length > 0 ? { agencyIds } : null;

    const adjustments =
      importAdjustments && Object.keys(importAdjustments).length > 0
        ? importAdjustments
        : null;

    // What is on screen: "this route" / "this stop" in a question resolves
    // to it (Ctrl+K → ask the assistant).
    const routeId =
      typeof selectedRoute === "string" ? selectedRoute : selectedRoute?.route_id || null;
    // A direction the feed does not write is no direction_id a query of the assistant could find.
    const writtenDirection = writtenDirectionOf(directions, selectedDirection);
    const focusParts = {
      ...(routeId ? { routeId: String(routeId) } : {}),
      ...(selectedRouteDetails?.route_short_name ? { routeName: String(selectedRouteDetails.route_short_name) } : {}),
      ...(writtenDirection ? { directionId: writtenDirection } : {}),
      ...(selectedDate ? { date: String(selectedDate).replace(/-/g, "") } : {}),
      ...(entity && entity.type && entity.id != null ? { panel: { type: String(entity.type), id: String(entity.id) } } : {}),
    };
    const focus = Object.keys(focusParts).length > 0 ? focusParts : null;

    const summary = summarizeReport(validationReport);
    if (!summary.validated) {
      if (!feed && !adjustments && !focus) return null;
      return {
        ...(feed ? { feed } : {}),
        ...(adjustments ? { importAdjustments: adjustments } : {}),
        ...(focus ? { focus } : {}),
        tab,
      };
    }
    // Import-resolved findings are excluded by summarizeReport, so the model
    // never drafts repairs for rows the tolerant loader already dropped.
    return {
      validation: {
        errors: summary.errors,
        warnings: summary.warnings,
        infos: summary.infos,
        topRules: summary.byRule.slice(0, 5),
      },
      feed,
      ...(adjustments ? { importAdjustments: adjustments } : {}),
      ...(focus ? { focus } : {}),
      tab,
    };
  }, [
    validationReport,
    showValidationReport,
    selectedMainTab,
    agencies,
    importAdjustments,
    selectedRoute,
    selectedRouteDetails,
    selectedDirection,
    directions,
    selectedDate,
    entity,
  ]);

  // ── The working copy's clock (app/useWorkingCopyClock) ──────────────────
  const { sessionClock, sessionLost, setSessionLost, pollSession } = useWorkingCopyClock({ baseUrl, agencies, feedEpoch });

  // ── Background re-validation (app/useBackgroundValidation) ─────────────
  // A report that counts something will be read: it is made ready while the person reads the network.
  useReportWarm(validationReport, dataVersion, { enabled: !sessionLost, editing: validationStale });
  const { backgroundValidating, validatingSeconds, reportAt, vouchedValidation } = useBackgroundValidation({ baseUrl, adoptReport, agencies, validationReport, validationStale, sessionLost, features, featuresLoaded, feedEpoch, dataVersion });

  // From Home, the computer's screen grows into the reader before the network is taken (utils/immersion); a project's
  // file and a refused one never zoom.
  const handleUploadSuccess = async (data, validationReport, meta = {}) => {
    if (!meta.projectId && !meta.migrationFailed && !validationReport?.structural) await zoomIn();
    try {
      await adoptUpload(data, validationReport, meta);
    } finally {
      arrive();
    }
  };
  const adoptUpload = async (data, validationReport, meta = {}) => {
    // The backend already ended the edit session atomically: reset local state only, without a second /edit/exit
    // (it would race the upload).
    if (meta.editSessionDropped || editing) {
      resetEditStateLocal();
      if (meta.pendingEditsLost > 0) {
        showToast(
          t("upload.editSessionDropped", { count: meta.pendingEditsLost }),
          "warning",
        );
      }
    }
    if (meta.migrationFailed) {
      // Accepted but gtfs.db could not be built, so every read fails: say it once and stop here.
      console.error("Upload migration failed:", meta.migrationError);
      showToast(t("upload.migrationFailed2"), "error");
      setDataLoading(false);
      return;
    }
    // Rescue tolerance: exact-key duplicate rows were skipped at import
    // (first occurrence kept) so the broken feed could load at all.
    const droppedTotal = Object.values(meta.importAdjustments || {}).reduce(
      (acc, n) => acc + n,
      0,
    );
    if (droppedTotal > 0) {
      showToast(
        t("upload.duplicatesDropped", { count: droppedTotal }),
        "warning",
      );
    }
    setUploadSuccess(true);
    setTimeout(() => setUploadSuccess(false), 3000);
    openedNewNetwork("upload", { fingerprint: meta.fingerprint });
    takeNetworkReport(validationReport, droppedTotal > 0 ? meta.importAdjustments : null);
    // A structural rejection has no backend session: only the full-screen report with re-upload. Everything else, a
    // feed with canonical errors included, has a live session. `meta.projectId`: the file becomes that modify project's
    // reference and the person stays on the step.
    const projectId = meta.projectId || null;
    if (!validationReport?.structural) {
      setDataLoading(true);
      // Row counts for the SQL console's file chips in read mode.
      refreshStatus();
      return fetchAgencies({ keepView: Boolean(projectId) })
        .then((loaded) => {
          if (projectId && loaded) adoptForProject(projectId, { name: loaded[0]?.agency_name || loaded[0]?.agency_id || meta.fileName || "", source: "upload", report: validationReport });
          // A warning said at the upload stays in sight.
          else if (loaded && !droppedTotal && !meta.pendingEditsLost) sayKnownNetwork({ fingerprint: meta.fingerprint });
        })
        .finally(() => {
          setDataLoading(false);
          setShowSelectorGuide(false);
          if (projectId) return;
          // The network is what opens, errors or not: its quality card says them and leads to the report.
          setSelectedMainTab(0);
        });
    }
  };

  // The person's own file chosen in a modify project's first step, adopted as its reference (source "upload").
  const projectUploadRef = useRef(null);
  const uploadTargetRef = useRef(null);
  const uploadForProject = async (file, projectId) => {
    setDataLoading(true);
    setError("");
    let adopted = false;
    try {
      const form = new FormData();
      form.append("gtfsZip", file);
      // The project's network is uploaded under a session of its own, adopted once the server holds it: the working
      // copy open in this tab (another project's, often) is never replaced by it.
      const fresh = newSessionId();
      const res = await fetchWithSession(`${baseUrl}/upload`, { method: "POST", body: form, headers: { "X-Session-ID": fresh } });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || body.validationReport?.structural) {
        const rows = Array.isArray(body?.errors) ? body.errors : null;
        if (rows && (body.type === "REQUIRED_FIELDS_MISSING" || !body.error)) showToast(t("upload.rejectedTitle", { count: body.summary?.totalErrors ?? rows.length }), "error");
        else showToast(humanError(Object.assign(new Error(body?.message || `HTTP ${res.status}`), { code: body?.error || null, status: res.status, body: body || {} }), t).message, "error");
        return;
      }
      adopted = true;
      setSessionId(fresh);
      noteImport(fresh, body.meta);
      await handleUploadSuccess(null, body.validationReport, { fingerprint: body.fingerprint || null, editSessionDropped: Boolean(body.editSessionDropped), pendingEditsLost: body.pendingEditsLost || 0, migrationFailed: Boolean(body.migrationFailed), migrationError: body.migrationError || null, importAdjustments: body.importAdjustments || {}, projectId, fileName: String(file.name || "").replace(/\.zip$/i, "") });
    } catch (err) {
      showToast(humanError(err, t).message, "error");
    } finally {
      // Once adopted, the load that follows ends the wait (handleUploadSuccess).
      if (!adopted) setDataLoading(false);
    }
  };
  const pickFileForProject = (projectId) => {
    uploadTargetRef.current = projectId;
    projectUploadRef.current?.click();
  };
  // The licence, read through a ref: an act resumed after the offer (below) runs a closure of an earlier render, and
  // must see the licence the server grants now, not the one of that render.
  const accessRef = useRef(null);
  accessRef.current = features?.access || null;
  const studioLockedNow = () => {
    const lock = licenceLockOf(accessRef.current);
    return lock === "sign_in_required" || lock === "subscription_required" ? lock : null;
  };
  useEffect(() => {
    if (!pendingModifyRef.current || studioLockedNow()) return;
    const resume = pendingModifyRef.current;
    pendingModifyRef.current = null;
    setPricing(null);
    resume();
  }, [features?.access]);
  // Home's showcase opens the demo on the screen a tab shows: a view of the reader, the assistant, or a draft (behind
  // the licence's gate, which opens the offer).
  // « modify » opens the draft without a way, so the person chooses by hand or with a brief.
  const SHOWCASE_TARGETS = { reader: { view: "horaires" }, shapes: { view: "traces" }, modify: { modify: true }, sheets: { view: "fiches" }, sql: { view: "sql" } };
  const handleLoadSample = async (options = null) => {
    const target = typeof options?.show === "string" ? SHOWCASE_TARGETS[options.show] : null;
    if (dataLoadingRef.current || sampleBusyRef.current) return;
    // From Home the demo opens in the computer's screen, which then grows into the reader; another network opening
    // there keeps the screen and the demo waits.
    const onHome = hasScreen();
    const shown = onHome ? beginOpening({ kind: "demo" }) : null;
    if (onHome && !shown) return;
    dataLoadingRef.current = true;
    sampleBusyRef.current = true;
    try {
      if (!shown) setDataLoading(true);
      setError("");
      // The sample gets a new backend session: the current edit DB is released first, else it stays orphaned until
      // TTL cleanup and `editing` stays true on the new session.
      if (editing) {
        await exitEditMode();
      }
      const response = await fetchWithSession(`${baseUrl}/load-sample`, shown ? { headers: shown.headers } : {});
      if (!response.ok) {
        // The server's words never reach the page as they are: a full server, the demo's own limit, else the generic sentence.
        await response.json().catch(() => null);
        setError(response.status === 503 ? t("error.human.busy") : response.status === 429 ? t("app.rateLimitSample") : t("app.errorAgencies"));
        return;
      }
      const result = await response.json();
      if (!result.sessionId) {
        setError(t("app.errorAgencies"));
        return;
      }
      if (shown) {
        result.validationReport = (await shown.finish(result.sessionId, { report: result.validationReport || null })).report || result.validationReport;
        await zoomIn();
        setDataLoading(true);
      }
      setSessionId(result.sessionId);
      openedNewNetwork("sample", { fingerprint: result.fingerprint });
      // The demo feed may carry deliberate validator findings: its report is shown now, not as a surprise at export.
      takeNetworkReport(result.validationReport);
      await fetchAgencies();
      // Row counts for the SQL console's chips in read mode.
      await refreshStatus();
      if (target) {
        // After the reader has taken the demo's overview as its view.
        setTimeout(() => {
          if (target.view) goToView(target.view);
          if (target.chat) window.dispatchEvent(new CustomEvent(CHAT_OPEN_EVENT));
          if (target.modify) openModifyProject(typeof target.modify === "string" ? { kind: target.modify } : {});
        }, 0);
      }
    } catch (err) {
      console.error("Failed to load sample:", err);
      setError(
        err.isRateLimit ? t("app.rateLimitSample") : t("app.errorAgencies"),
      );
    } finally {
      setDataLoading(false);
      sampleBusyRef.current = false;
      if (shown) arrive();
    }
  };

  // A share link: the server built the visitor's own session from the snapshot, adopted like the sample.
  const handleShareOpened = (result) => {
    if (!result?.sessionId) return;
    guard(() => adoptShare(result), { reason: "openShare" });
  };
  const adoptShare = async (result) => {
    try {
      setDataLoading(true);
      setError("");
      if (editing) await exitEditMode();
      setSessionId(result.sessionId);
      openedNewNetwork(null);
      if (shareToken) sharedFromRef.current[networkIdRef.current] = shareToken;
      takeNetworkReport(result.validationReport);
      setShowValidationReport(false);
      await fetchAgencies();
      await refreshStatus();
      setSelectedMainTab(0);
      showToast(t("share.opened", { title: result.share?.title || "" }), "success");
    } catch (err) {
      console.error("Failed to open the shared feed:", err);
      setError(t("app.errorAgencies"));
    } finally {
      setDataLoading(false);
    }
  };

  // A network opened from the catalogue or a file in a new server session, adopted like the sample. `target`:
  // { projectId, stay } makes it that modify project's reference (name, origin, opening, validation); { explore } reads it.
  const adoptForProject = (projectId, { name = "", source = null, report = null } = {}) => {
    const handle = networkIdRef.current;
    const summary = report && !report.unverified ? summarizeReport(report) : null;
    const origin = networkSourceOf(handle);
    // A project still named by default is named after the network chosen (« Modification — libéA Urbain »); a name
    // the person typed is theirs and stays.
    const unnamed = (p) => !String(p.name ?? "").trim() || p.name === t("step.defaultName.modifyNone");
    updateProject(projectId, (p) => withJournal({ ...withReference(p, { name: name || p.network?.name || "", source, network_id: handle, opened_at: origin.at, fingerprint: origin.fingerprint, baseline_validation: summary?.validated ? { errors: summary.errors, warnings: summary.warnings } : null }), ...(name && p.job === "modify" && unnamed(p) ? { name: uniqueProjectName(t("step.defaultName.modify", { name }), listProjects().filter((x) => x.id !== p.id)) } : {}) }, { action: "network", object: source }));
  };
  const handleNetworkOpened = (result, target = {}) => {
    if (!result?.sessionId) return;
    // The network replaces the one on screen: unsaved edits go through the guard first. Kept, Home's screen goes
    // back to what it showed.
    guard(() => adoptNetwork(result, target), { onCancel: endOpening });
  };
  const adoptNetwork = async (result, target = {}) => {
    // Opened to be read from Home: its screen grows into the reader first.
    if (target.explore) await zoomIn();
    try {
      setDataLoading(true);
      setError("");
      if (editing) await exitEditMode();
      setSessionId(result.sessionId);
      openedNewNetwork("catalogue", { fingerprint: result.fingerprint });
      takeNetworkReport(result.validationReport);
      setShowValidationReport(false);
      // The project's route leads: the overview is not forced over it.
      await fetchAgencies({ keepView: true });
      await refreshStatus();
      setSelectedMainTabState(0);
      const name = result.openedFeed?.name || "";
      const known = target.projectId ? false : sayKnownNetwork({ fingerprint: result.fingerprint, url: result.source?.url, name });
      if (name && !known) showToast(t("status.message.networkOpened", { name, routes: (result.counts?.routes ?? 0).toLocaleString(language), trips: (result.counts?.trips ?? 0).toLocaleString(language) }), "success");
      if (target.projectId) {
        adoptForProject(target.projectId, { name, source: "catalogue", report: result.validationReport });
        return;
      }
      // Opened to be read (Home, without the studio's offer): the reader, its overview first.
      goToView("apercu");
    } catch (err) {
      console.error("Failed to open the network:", err);
      setError(t("app.errorAgencies"));
    } finally {
      setDataLoading(false);
      if (target.explore) arrive();
    }
  };

  // A published feed opened again to be read: whether it changed since this browser last opened it, said once; false
  // when there is nothing to say. Reading asks nothing: a project is the question of « Modifier ».
  const sayKnownNetwork = ({ fingerprint = null, url = null, name = "" }) => {
    const seen = url ? noteCatalogOpening(url, fingerprint) : null;
    if (!seen) return false;
    const date = new Date(seen.since).toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric" });
    showToast(t(seen.same ? "network.seen.unchanged" : "network.seen.changed", { name: name || t("network.seen.thisNetwork"), date }), "info");
    return true;
  };

  // « Reprendre »: an expired working copy comes back from the project's last frozen zip, never a new download.
  // Resolves once the network is back; throws the server's refusal otherwise.
  // A working copy the server holds becomes this tab's network: a version restored, an aggregate opened.
  const adoptWorkingCopy = async (projectRecord, { sessionId, validationReport = null, source = "version" }) => {
    setDataLoading(true);
    setError("");
    try {
      if (editing) await exitEditMode();
      setSessionId(sessionId);
      openedNewNetwork(source);
      setSessionLost(false);
      takeNetworkReport(validationReport);
      setShowValidationReport(false);
      await fetchAgencies({ keepView: true });
      await refreshStatus();
      setSelectedMainTabState(0);
      const handle = networkIdRef.current;
      updateProject(projectRecord.id, (p) => ({ ...p, network: { ...(p.network || {}), name: p.network?.name || p.name || "", source: p.network?.source || source, network_id: handle } }));
    } finally {
      setDataLoading(false);
    }
  };
  // The project as it was left wherever it was open (its live copy, its draft with it), else its version's zip.
  const resumeProject = async (projectRecord, version) => {
    const taken = await takeWorkspaceProject(projectRecord.id, version?.id || null);
    await adoptWorkingCopy(projectRecord, { sessionId: taken.sessionId, validationReport: taken.validationReport, source: "version" });
    return taken;
  };
  // The aggregate opened by its panel (its first build, or found open on the server) is read here.
  const adoptAggregate = (projectRecord, opened) => {
    // The panel mounted again on the draft's screen names the session already open here: the project is bound to
    // it and nothing is reloaded, else the reader would open it again at every mount.
    if (!needsAdoption(opened?.session, { openSession: getSessionId(), loaded: feedLoadedRef.current })) {
      const handle = networkIdRef.current;
      updateProject(projectRecord.id, (p) => (p.network?.network_id === handle ? p : { ...p, network: { ...(p.network || {}), name: p.network?.name || p.name || "", source: p.network?.source || "aggregate", network_id: handle } }));
      return Promise.resolve();
    }
    return adoptWorkingCopy(projectRecord, { sessionId: opened.session, validationReport: opened.validationReport || null, source: "aggregate" });
  };
  // « Modifier ce réseau » on a published aggregate: a modify project of its own opens the aggregate's version as
  // its working copy, with the whole editor (the shapes included); the aggregate keeps its sources only, so a new
  // delivery folds again without losing anything.
  const modifyFromAggregate = async (projectRecord) => {
    const n = projectRecord.context?.aggregate?.published_n || null;
    const version = (projectRecord.versions || []).find((v) => v.n === n) || null;
    if (!version) throw Object.assign(new Error("No published version to modify."), { code: "VERSION_NOT_FOUND" });
    const created = createProject({ job: "modify", name: projectRecord.network?.name || projectRecord.name || "" });
    if (!created) throw Object.assign(new Error("The project could not be kept."), { code: "STORAGE_FULL" });
    trackUi("aggregate.modify", "network");
    const opened = await openWorkspaceNetworkFromVersion(created.id, { project: projectRecord.id, version: version.id });
    await adoptWorkingCopy(created, { sessionId: opened.sessionId, validationReport: opened.validationReport || null, source: "version" });
    navigate(projectExplorerPath(created.id, "apercu"));
    return created;
  };
  // « Agréger plusieurs GTFS »: a project of its own, behind the licence; its sources are dropped on its page.
  const startAggregate = () => {
    const lock = licenceLockOf(accessRef.current);
    if (lock === "sign_in_required" || lock === "subscription_required") {
      openPaywall("studio", lock, startAggregate, "aggregate");
      return;
    }
    trackUi("aggregate.start", "home");
    const created = createProject({ job: "aggregate", name: t("step.defaultName.aggregate") });
    if (created) navigate(projectPath(created.id, 1));
  };

  // The previous report is dropped only once the person confirmed: dropped earlier, with the dashboard still on
  // screen, it would look like a lost feed.
  const handleReupload = () => {
    guard(
      async () => {
        if (editing) await exitEditMode();
        lastReportStartedAtRef.current = 0;
        setValidationReport(null);
        setValidationBaseline(null);
        setImportAdjustments(null);
        setAgencies([]);
        setRoutes([]);
        setSelectedAgency("");
        setSelectedRoute(null);
        setSelectedRouteDetails(null);
        setSelectedMainTabState(0);
        // Home, the upload screen: the network is no longer open here.
        navigate("/");
      },
      { reason: "upload" },
    );
  };


  // ── The project on screen and its network: the draft's screen, then the lens ──
  // The project on screen owns the network open here (its handle) and its working copy is alive.
  const ownsOpenNetwork = Boolean(project?.network?.network_id && project.network.network_id === networkIdRef.current && agencies.length > 0 && !sessionLost);
  // Taken by another tab or device: this tab lets its network go at once, so it no longer passes for the project's and
  // its page says where the project is now.
  const [, setLetGo] = useState(0);
  const letProjectGo = useCallback(() => {
    networkIdRef.current = newNetworkId();
    setLetGo((n) => n + 1);
  }, []);
  useProjectHolding({ projectId: project?.id || null, holds: ownsOpenNetwork && (project?.job === "modify" || project?.job === "aggregate"), onLost: letProjectGo });
  // ── One screen for a modification: the project's reader with its panel
  const { draftScreen, draftKind, draftScreenRef, draftSessionId, draftViewMode, draftViewShown, setDraftViewMode, readerDraftKind, readerDraftHoldsWork, draftBarHost, setDraftBarHost, draftHeaderHost, setDraftHeaderHost, draftSideHost, setDraftSideHost, panelAsked } = useDraftScreen({ route, routeRef, project, ownsOpenNetwork, draftView, lensSide, setLensSide, setLensKey, editing, editHold, holdEditing, releaseEditing, enterEditMode, exitEditMode, resetEditStateLocal, markDataChanged, closePanel, dataLoading, agencies, navigate, selectedMainTabRef, networkIdRef, feedLoadedRef, features, createModifyRef, handoverRef, onHandover: handoverMoved, showToast, t });
  // After the draft's screen, whose hold on edit mode comes first.
  const { openReader, markedRoutes, routeMarks, changeMarks, marksContext, lensCompareShown, readerLensBar, showLensInReader } = useReaderLens({ project, projectId, route, ownsOpenNetwork, draftScreen, draftScreenRef, draftKind, setDraftViewMode, draftView, setDraftView, lensSide, setLensSide, setLensKey, selectedRoute, selectedDirection, directions, selectedDate, routes, baseUrl, language, editing, showToast, t, navigate, dataVersion });

  // ── The chrome: title, top bar, status bar ──────────────────────────────
  const { networkName, pageTitle, routeKey, work, homeShown, statusBar, legal } = useAppChrome({ route, project, inExplorer, view, agencies, t, networkIdRef, sessionClock, sessionLost, navigate, updateOpenProject, editing, pendingEdits, dataVersion, backgroundValidating, validatingSeconds, validationStale, reportAt, features, vouchedValidation, dataLoading, validationReport, shareToken, draftScreen, openPanel, setShowValidationReport, pollSession });

  // A stop's « print » (its detail panel) opens the sheets on that stop (sheets/sheetPrefs holds which).
  useEffect(() => {
    const handler = () => {
      if (draftScreen) setDraftViewMode("network");
      goToView("fiches");
    };
    window.addEventListener(OPEN_SHEETS_EVENT, handler);
    return () => window.removeEventListener(OPEN_SHEETS_EVENT, handler);
  }, [draftScreen, setDraftViewMode, goToView]);
  // A line's « offer » (its detail panel) opens the offer on that line (utils/offerAsk holds which).
  useEffect(() => {
    const handler = () => {
      if (draftScreen) setDraftViewMode("network");
      goToView("offre");
    };
    window.addEventListener(OPEN_OFFER_EVENT, handler);
    return () => window.removeEventListener(OPEN_OFFER_EVENT, handler);
  }, [draftScreen, setDraftViewMode, goToView]);
  const validationShown = Boolean(showValidationReport && validationReport);
  // The validation page stands in the reader's place, the reader kept mounted and hidden under it (`covered`).
  const readerBody = <ReaderBody feed={feed} sessionLost={sessionLost} route={route} sqlConsoleVisible={sqlConsoleVisible} selectedMainTab={selectedMainTab} setShowValidationReport={setShowValidationReport} lensKey={lensKey} validationReport={validationReport} importAdjustments={importAdjustments} backgroundValidating={backgroundValidating} validatingSeconds={validatingSeconds} features={features} showSelectorGuide={showSelectorGuide} setShowSelectorGuide={setShowSelectorGuide} openPanel={openPanel} markedRoutes={markedRoutes} routeMarks={routeMarks} changeMarks={changeMarks} lensSide={lensSide} lensCompareShown={lensCompareShown} covered={validationShown} />;
  // Inside a draft the repair station is one of the draft's views, its fixes written in the draft, never a page over
  // the draft's screen.
  const validationPage = validationShown ? (
    <Deferred>
      <ValidationErrorsPage report={validationReport} networkName={networkName} onReupload={handleReupload} onBack={closeValidationPage} onReportRefreshed={adoptReport} baselineCounts={validationBaseline} stale={validationStale} staleReason={staleReason} backgroundValidating={backgroundValidating} importAdjustments={importAdjustments} />
    </Deferred>
  ) : null;

  // A project's steps have the studio's own look (StudioScope) and its own bar, which holds the steps and the
  // step's actions; the explorer of a project, like the rest of the app, keeps the app's header.
  const studio = route.name === "project";
  // The reader's overview, its lines, its shapes, the SQL console and the validation report draw their own ground edge to edge: no
  // side padding around them (their bands and panes carry their own inner spacing).
  const networkHidden = draftScreen && draftViewShown !== "network";
  const readerFlush = agencies.length > 0 && !dataLoading && (sqlConsoleVisible || selectedMainTab === 0 || selectedMainTab === 1 || selectedMainTab === 3 || selectedMainTab === 5 || selectedMainTab === 6 || selectedMainTab === 7 || Boolean(showValidationReport && validationReport)) && !["legal", "rules", "accessibility"].includes(route.name);
  // On a phone, Home is a page of its own, the application is handed over to a computer unless this tab goes on
  // anyway, and the pages that read (the legal ones, the rules, a share) take the phone's top bar.
  const phoneHome = phone && route.name === "home";
  const relayOnArrival = useOnArrival(route.name, smallTouch);
  const phoneRelay = relayOnArrival && !phoneGoesOn && ["explorer", "projectExplorer", "project", "modify"].includes(route.name);
  const phonePage = phone && ["legal", "rules", "accessibility", "share"].includes(route.name);
  const relayShare = phoneRelay && route.name === "explorer" ? sharedFromRef.current[route.params.id] : null;

  return (
    <ChangeMarksProvider value={marksContext}>
      {phoneHome ? (
        <ErrorBoundary>
          <Suspense fallback={phoneGround}>
            <MobileHome title={pageTitle} />
          </Suspense>
        </ErrorBoundary>
      ) : phoneRelay ? (
        <ErrorBoundary>
          <Suspense fallback={phoneGround}>
            <MobileRelay title={pageTitle} link={relayShare ? new URL(sharePath(relayShare), window.location.origin).href : null} onContinue={() => setPhoneGoesOn(true)} />
          </Suspense>
        </ErrorBoundary>
      ) : (
      <StudioScope active={studio}>
      {/* Home draws its own ground edge to edge: no side padding of the shell around it (as the studio's workbench). */}
      <AppShell
        title={pageTitle}
        routeKey={routeKey}
        header={phonePage ? <Suspense fallback={phoneBarPlace}><MobileBar /></Suspense> : studio ? <StudioTopBar agenciesLoaded={agencies.length > 0} project={project} onRename={project ? (name) => updateOpenProject({ name }) : null} work={work} /> : <Header agenciesLoaded={agencies.length > 0} toolbar={!["accessibility", "legal", "rules"].includes(route.name) && (!projectId || route.name === "projectExplorer")} activeTab={view === "validation" ? false : view} onSelectTab={(slug) => {
          // In the draft's screen a tab of the reader is the reader's view.
          if (draftScreen) setDraftViewMode("network");
          goToView(slug);
        }} work={["accessibility", "legal", "rules"].includes(route.name) ? null : work} draft={draftScreen} tabsShown={!draftScreen || draftViewShown === "network"} draftInProgress={readerDraftKind} draftHoldsWork={readerDraftHoldsWork} draftSlot={draftScreen ? setDraftHeaderHost : null} />}
        statusBar={phonePage ? null : statusBar}
        legal={phonePage ? null : legal}
        railSlot={Boolean(projectId) && !draftScreen}
        railInHeader
        flush={studio || homeShown || draftScreen || readerFlush || (route.name === "project" && project?.job === "aggregate")}
        asideRef={setAssistantHost}
      >
      {/* The explorer inside a project: the rail folds into "← Retour à l'étape N". */}
      {route.name === "projectExplorer" && project && !draftScreen && (
        <Rail compact>
          <StepNav folded current={stepFor(project.step || 1)} onSelect={(n) => navigate(projectPath(project.id, n))} />
        </Rail>
      )}
      {route.name === "legal" ? (
        <Deferred>
          <LegalPage tab={route.params.tab} />
        </Deferred>
      ) : route.name === "rules" ? (
        <Deferred>
          <ValidationRulesPage />
        </Deferred>
      ) : route.name === "accessibility" ? (
        <Accessibility />
      ) : (
        <>
          {dataLoading ? (
            <Box
              display="flex"
              justifyContent="center"
              alignItems="center"
              flexGrow={1}
              flexDirection="column"
              gap={3}
            >
              <Box
                sx={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <CircularProgress
                  size={80}
                  thickness={1.5}
                  sx={{ color: "primary.main" }}
                />
                <DirectionsBusIcon
                  sx={{
                    position: "absolute",
                    fontSize: 36,
                    color: "primary.main",
                  }}
                />
              </Box>
              <Box textAlign="center">
                <Typography variant="h6" fontWeight={600} gutterBottom>
                  {t("app.loadingData")}
                </Typography>
                <Typography
                  key={loadingStep}
                  variant="body2"
                  color="text.secondary"
                  sx={{
                    minHeight: 24,
                    animation: "fadeInUp 0.5s ease-out",
                    "@keyframes fadeInUp": {
                      from: { opacity: 0, transform: "translateY(4px)" },
                      to: { opacity: 1, transform: "translateY(0)" },
                    },
                  }}
                >
                  {LOADING_MESSAGES[loadingStep]}
                </Typography>
              </Box>
              <LinearProgress
                sx={{
                  width: 280,
                  borderRadius: 4,
                  height: 6,
                  "& .MuiLinearProgress-bar": {
                    borderRadius: 4,
                  },
                }}
              />
            </Box>
          ) : route.name === "project" && (project?.job === "modify" || project?.job === "aggregate") && ownsOpenNetwork ? (
            /* The address is being replaced by the draft's screen. */
            null
          ) : route.name === "project" ? (
            <Deferred>
              <ProjectPage
                id={route.params.id}
                step={route.params.step}
                networkLoaded={agencies.length > 0}
                networkHandle={networkIdRef.current}
                sessionLost={sessionLost}
                unfrozenEdits={sessionClock ? sessionClock.edits : null}
                onNetworkOpened={(result) => handleNetworkOpened(result, { projectId: route.params.id, stay: true })}
                onPickFile={() => pickFileForProject(route.params.id)}
                onDropFile={(file) => guard(() => uploadForProject(file, route.params.id), { reason: "upload" })}
                onResume={resumeProject}
                onAdoptNetwork={adoptAggregate}
                onModifyNetwork={modifyFromAggregate}
                actor={me?.display_name || rememberedName() || null}
                handover={handoverRef.current[route.params.id] || null}
                onOpenReader={openReader}
                onDraft={(d) => setDraftView(d ? { ...d, projectId: route.params.id } : null)}
                onHandoverTaken={(id) => {
                  // Taken once: a later visit of the step (after "Voir le réseau", a reload) never hands it over again.
                  delete handoverRef.current[id];
                }}
              />
            </Deferred>
          ) : route.name === "modify" ? null : validationReport?.valid === false &&
            validationReport?.structural ? (
            /* No backend session: re-upload is the only way forward. */
            <Deferred>
              <ValidationErrorsPage report={validationReport} networkName={networkName} onReupload={handleReupload} />
            </Deferred>
          ) : route.name === "inspect" && !agencies.length ? (
            <Deferred>
              <InspectLanding projectId={route.params.project} target={route.params.target} onOpened={handleNetworkOpened} navigate={navigate} />
            </Deferred>
          ) : route.name === "home" || (!agencies.length && !shareToken) ? (
            <Box flexGrow={1} sx={{ overflowY: "auto", display: "flex" }}>
              <Home
                onUploadSuccess={handleUploadSuccess}
                onLoadSample={handleLoadSample}
                onModifyNetwork={() => navigate(MODIFY_PATH)}
                onNetworkConsult={(result) => result?.sessionId && handleNetworkOpened(result, { explore: true })}
                sampleError={error}
                sessionLost={sessionLost && !agencies.length}
                onOpenProject={(p) => navigate(projectPath(p.id))}
                onAggregate={features?.aggregate?.enabled ? startAggregate : null}
              />
            </Box>
          ) : validationShown && !draftScreen && !agencies.length ? (
            validationPage
          ) : !agencies.length && shareToken ? (
            <Box flexGrow={1} sx={{ overflowY: "auto", px: 2 }}>
              <Deferred>
                <SharedFeedLanding token={shareToken} onOpened={handleShareOpened} onCancel={() => navigate("/", { replace: true })} />
              </Deferred>
            </Box>
          ) : (
            // One tree for the reader, with or without a draft: the draft's bar, change view and side panel are empty places
            // otherwise, so the reader (its map, its grid, its scroll) keeps its state when a draft opens or closes. The
            // draft's two views stay mounted one over the other, the hidden one out of sight and of the keyboard.
            <Box data-testid={draftScreen ? "draft-screen" : "reader-screen"} data-draft-session={draftScreen ? (draftSessionId ? "on" : "off") : undefined} data-view={draftScreen ? draftViewShown : undefined} sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
              {draftScreen ? <EditModeToggle silent /> : null}
              {draftScreen ? <DeliverButton silent /> : null}
              <Box ref={setDraftBarHost} sx={{ flexShrink: 0 }} />
              <Box sx={{ flex: 1, minHeight: 0, display: "flex" }}>
                <Box sx={{ position: "relative", flex: 1, minWidth: 0, minHeight: 0 }}>
                  <Box data-testid="draft-network" aria-hidden={networkHidden ? "true" : undefined} inert={networkHidden ? "" : undefined} sx={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", overflowY: "auto", px: readerFlush ? 0 : 2, visibility: networkHidden ? "hidden" : "visible" }}>
                    {showLensInReader && (draftScreen || !validationShown) && readerLensBar}
                    {validationPage}
                    {readerBody}
                  </Box>
                  {draftScreen ? (
                <Box data-testid="draft-change" aria-hidden={draftViewShown !== "change" ? "true" : undefined} inert={draftViewShown !== "change" ? "" : undefined} sx={{ position: "absolute", inset: 0, display: "flex", visibility: draftViewShown === "change" ? "visible" : "hidden" }}>
                  <Deferred>
                    <ProjectPage
                      panel
                      view={draftViewMode}
                      onView={setDraftViewMode}
                      barHost={draftBarHost}
                      headerHost={draftHeaderHost}
                      sideHost={draftSideHost}
                      panelOpen={panelAsked}
                      onPanelOpened={() => navigate(projectExplorerPath(project.id, view || "apercu"), { replace: true })}
                      onLeave={() => navigate(explorerPath(networkIdRef.current, view || "apercu"))}
                      id={project.id}
                      networkLoaded={agencies.length > 0}
                      networkHandle={networkIdRef.current}
                      sessionLost={sessionLost}
                      unfrozenEdits={sessionClock ? sessionClock.edits : null}
                      onResume={resumeProject}
                      onAdoptNetwork={adoptAggregate}
                      onModifyNetwork={modifyFromAggregate}
                      actor={me?.display_name || rememberedName() || null}
                      handover={handoverRef.current[project.id] || null}
                      onOpenReader={openReader}
                      onDraft={(d) => setDraftView(d ? { ...d, projectId: project.id } : null)}
                      lens={{ side: lensSide, onSide: setLensSide }}
                      onHandoverTaken={(id) => {
                        delete handoverRef.current[id];
                      }}
                    />
                  </Deferred>
                    </Box>
    
                  ) : null}
                </Box>
                {/* Beside the views: a brief draft's report, while the reader shows its network. */}
                <Box ref={setDraftSideHost} data-testid="draft-side" sx={{ flexShrink: 0, display: "flex", minHeight: 0 }} />
              </Box>
            </Box>
          )}
          {uploadSuccess && (
            <Alert severity="success" style={{ marginTop: "auto" }}>
              {t("app.uploadSuccess")}
            </Alert>
          )}
        </>
      )}
      </AppShell>
      </StudioScope>
      )}
      <DetailPanel />
      <ImmersionLayer />
      <CommandPalette feedLoaded={agencies.length > 0} />
      <ShortcutsHelpDialog />
      {/* The person's own GTFS file for a modify project: the step stays on screen. */}
      <input
        ref={projectUploadRef}
        type="file"
        hidden
        accept=".zip,application/zip"
        data-testid="project-upload-input"
        onChange={(e) => {
          const file = e.target.files?.[0] || null;
          const target = uploadTargetRef.current;
          e.target.value = "";
          uploadTargetRef.current = null;
          if (!file || !target) return;
          guard(() => uploadForProject(file, target), { reason: "upload" });
        }}
      />
      <WorksDialog onOpenProject={(p) => navigate(projectPath(p.id))} />
      <KnownProjectDialog />
      <WaySwitchDialog />
      <PricingDialog
        open={Boolean(pricing)}
        reason={pricing?.reason || null}
        way={pricing?.way || null}
        onClose={() => {
          pricingClosedAtRef.current = Date.now();
          // Closed without the licence: the « Modifier » it was opened for is given up.
          if (studioLockedNow()) pendingModifyRef.current = null;
          setPricing(null);
        }}
      />
      <ChatAssistantFAB
        host={assistantHost}
        feedLoaded={agencies.length > 0 && !studio}
        feedEpoch={feedEpoch}
        language={language}
        sessionContext={chatSessionContext}
      />
    </ChangeMarksProvider>
  );
}

export default GTFSApp;
