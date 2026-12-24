import { LENS_LOST_EVENT, PAYWALL_EVENT, PROJECT_TAKEN_EVENT, SESSION_LOST_EVENT } from "./appEvents";
import { setTimetablesAsk, whenTimetablesWhole } from "./timetablesLoading";
const SESSION_KEY = "gtfs_session_id";

// The session id is a bearer credential: CSPRNG only, never Math.random.
const generateUUID = () => {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const randomBytes = new Uint8Array(1);
    crypto.getRandomValues(randomBytes);
    const r = randomBytes[0] % 16;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

// With the tab's storage blocked (site data refused), the id lives in memory for this page: the app still opens.
let memorySessionId = null;
const readStoredSession = () => {
  try {
    return sessionStorage.getItem(SESSION_KEY);
  } catch {
    return memorySessionId;
  }
};
const writeStoredSession = (id) => {
  memorySessionId = id;
  try {
    if (id) sessionStorage.setItem(SESSION_KEY, id);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage blocked: kept in memory */
  }
};

export const getSessionId = () => {
  let sessionId = readStoredSession();

  if (!sessionId) {
    sessionId = generateUUID();
    writeStoredSession(sessionId);
  }

  return sessionId;
};

export const resetSession = () => {
  const newSessionId = generateUUID();
  writeStoredSession(newSessionId);
  return newSessionId;
};

/**
 * A session id not adopted yet: a new network is uploaded under it and adopted with setSessionId once the
 * server holds it, so the working copy open in the tab is never replaced by another network.
 */
export const newSessionId = () => generateUUID();

export const setSessionId = (id) => {
  writeStoredSession(id);
};

export const clearSession = () => {
  writeStoredSession(null);
};

// ── The browser's workspace token
// Owns the projects this browser keeps without an account. Shared by every tab (localStorage), sent only
// in X-Client-Token on workspace calls, never in a URL; the server keeps only its hash.
const CLIENT_TOKEN_KEY = "gtfs_client_token";
const CLIENT_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export const getClientToken = () => {
  try {
    const token = localStorage.getItem(CLIENT_TOKEN_KEY);
    return token && CLIENT_TOKEN_RE.test(token) ? token : null;
  } catch {
    return null;
  }
};

/** False when the storage refuses. */
export const setClientToken = (token) => {
  if (!CLIENT_TOKEN_RE.test(String(token || ""))) return false;
  try {
    localStorage.setItem(CLIENT_TOKEN_KEY, token);
    return true;
  } catch {
    return false;
  }
};

export const clearClientToken = () => {
  try {
    localStorage.removeItem(CLIENT_TOKEN_KEY);
  } catch {
    /* storage disabled */
  }
};

// A token the server stopped knowing is kept aside, never thrown away: its projects may come back (a server
// secret restored), and attaching the workspace to an account presents it too.
const PREVIOUS_CLIENT_TOKEN_KEY = "gtfs_client_token_prev";

export const retireClientToken = () => {
  const token = getClientToken();
  try {
    if (token) localStorage.setItem(PREVIOUS_CLIENT_TOKEN_KEY, token);
  } catch {
    /* storage disabled */
  }
  clearClientToken();
};

export const getPreviousClientToken = () => {
  try {
    const token = localStorage.getItem(PREVIOUS_CLIENT_TOKEN_KEY);
    return token && CLIENT_TOKEN_RE.test(token) ? token : null;
  } catch {
    return null;
  }
};

export const clearPreviousClientToken = () => {
  try {
    localStorage.removeItem(PREVIOUS_CLIENT_TOKEN_KEY);
  } catch {
    /* storage disabled */
  }
};

// A beta access code an older version kept in this browser is forgotten, never sent again.
try {
  localStorage.removeItem("gtfs_beta_code");
} catch {
  /* storage disabled */
}

// Off until accounts are enabled: an API without accounts answers no Access-Control-Allow-Credentials,
// and a credentialed cross-origin fetch would then fail.
let includeCredentials = false;

export const setIncludeCredentials = (on) => {
  includeCredentials = Boolean(on);
};

/** For calls made without fetchWithSession (a stream, a form upload). */
export const credentialsOption = () => (includeCredentials ? { credentials: "include" } : {});

// Every paid-offer refusal, whoever asked, opens the same offer, so nobody meets a bare error where the
// product asks to subscribe.
export const notifyPaywall = async (response) => {
  if (!response || (response.status !== 402 && response.status !== 401)) return;
  try {
    const body = await response.clone().json();
    const paid = body?.error === "SUBSCRIPTION_REQUIRED" || (body?.error === "NOT_SIGNED_IN" && body?.paid === true);
    if (!paid) return;
    const state = body.error === "SUBSCRIPTION_REQUIRED" ? "subscription_required" : "sign_in_required";
    window.dispatchEvent(new CustomEvent(PAYWALL_EVENT, { detail: { entitlement: body.entitlement === "edit" ? "edit" : "studio", state } }));
  } catch {
    /* not JSON: not the paid offer's answer */
  }
};

// An edit answered 404 SESSION_NOT_FOUND: the working copy was swept. Said at once (useWorkingCopyClock sets
// sessionLost on it), not at the clock's next minute.
export const notifySessionLost = (code = "SESSION_NOT_FOUND") => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SESSION_LOST_EVENT, { detail: { code } }));
};

// The name typed in the acknowledgements, sent URI-encoded in X-Actor-Name so the edit log names who made each
// edit; a signed-in account's own name wins on the server.
const ACTOR_KEY = "gtfs:ack-name";
export const actorName = () => {
  try {
    const name = (localStorage.getItem(ACTOR_KEY) || "").trim();
    return name.length >= 2 && name.length <= 120 ? name : "";
  } catch {
    return "";
  }
};

// The reader's lens on a simulated draft: its reads carry X-View-Preview and the API answers them from the
// feed the draft would produce. A caller that names its own session or its own lens ("" for the working
// copy) is left as it is.
let readerLens = null;
/** Null reads the working copy again. */
export const setReaderLens = (previewId) => {
  readerLens = typeof previewId === "string" && /^[a-f0-9]{18}$/.test(previewId) ? previewId : null;
};
export const getReaderLens = () => readerLens;
const pathOf = (url) => {
  try {
    return new URL(String(url), "http://localhost").pathname;
  } catch {
    return String(url || "");
  }
};
// Must match the API's previewLens list: every other read stays on the working copy and never gets the header.
const LENS_READS = /\/gtfs\/(agencies|routes\/[^/]+|directions\/[^/]+\/[^/]+|stops_and_times\/.+|stops\/all|shapes\/[^/]+\/[^/]+|all_shapes|shapes_for_route\/[^/]+|route_patterns\/[^/]+|shape_coverage\/[^/]+|shapes_unused|calendar(_dates)?\/[^/]+|calendar(_dates)?_service\/[^/]+|statistics|quality_audit|search|(stop|route|trip|shape)_detail\/[^/]+|sql\/schema)$/;
/** A reader GET or HEAD, or the read-only SQL console (its query, its CSV). */
export const readsThroughLens = (url, options = {}) => {
  const method = String(options.method || "GET").toUpperCase();
  const path = pathOf(url);
  if (method === "POST") return /\/gtfs\/sql(\/export\.csv)?$/.test(path);
  return (method === "GET" || method === "HEAD") && LENS_READS.test(path);
};

// While a draft is worked in, every request, reads and writes alike, goes to the draft's session so what an
// editor saves shows at once; the draft's own routes and the workspace's name the working copy.
let draftSession = null;
const SESSION_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
/** Null works in the working copy again. */
export const setDraftSession = (id) => {
  draftSession = typeof id === "string" && SESSION_RE.test(id) ? id : null;
};
export const getDraftSession = () => draftSession;
/** The session a validation asked now checks: the draft's while it is worked in, else the working copy. */
export const validatedSession = () => draftSession || getSessionId();
// A stored preview's reads go to the session it was simulated on: the working copy's. So does a download: the working
// copy is the last version applied, and a draft leaves only once applied.
const MAIN_ONLY = /\/gtfs\/(transform\/draft(\/[a-z]+)?|transform\/preview\/[a-f0-9]{18}\/.+|workspace\/.*|edit\/export)$/;
export const sessionFor = (url) => (draftSession && !MAIN_ONLY.test(pathOf(url)) ? draftSession : getSessionId());

/**
 * A caller's own X-Session-ID is kept (a second feed may be uploaded into its own session). An account's
 * rights ride on the cookie, never on a header. `withSession: false` sends no session at all, for the calls that
 * belong to no working copy (a share's page, the workspace token, the catalogue, the brief's documents).
 */
export const addSessionHeader = (input = {}, url = null) => {
  const { withSession = true, ...options } = input;
  const headerNames = Object.keys(options.headers || {}).map((h) =>
    h.toLowerCase(),
  );
  const headers = { ...options.headers };
  // A caller-provided credentials mode always wins.
  const credentials = options.credentials || (includeCredentials ? "include" : undefined);

  if (withSession && !headerNames.includes("x-session-id")) {
    const session = sessionFor(url);
    headers["X-Session-ID"] = session;
    // The draft's requests say which copy they work for: a copy that lost its project is refused, never mixed in.
    if (draftSession && session === draftSession) headers["X-Working-Copy"] = getSessionId();
  }
  if (!headerNames.includes("x-actor-name")) {
    const name = actorName();
    if (name) headers["X-Actor-Name"] = encodeURIComponent(name);
  }
  if (withSession && readerLens && !headerNames.includes("x-view-preview") && !headerNames.includes("x-session-id") && readsThroughLens(url, options)) {
    headers["X-View-Preview"] = readerLens;
  }

  return credentials ? { ...options, credentials, headers } : { ...options, headers };
};

const notifyLensLost = async (response, previewId) => {
  try {
    const body = await response.clone().json();
    if (body?.error !== "PREVIEW_NOT_FOUND" && body?.error !== "PREVIEW_STALE") return;
    window.dispatchEvent(new CustomEvent(LENS_LOST_EVENT, { detail: { code: body.error, previewId } }));
  } catch {
    /* not the lens's answer */
  }
};

// A network opened under an account answers that account only: once it is no longer signed in here (signed out, its
// sign-in expired), every request carrying the tab's session is refused, Home's included. The tab forgets it; the
// guard refused before any handler ran, so the request may be asked again under the fresh id.
const forgetForeignSession = async (response, sent) => {
  if (response.status !== 403) return false;
  const id = sent.headers?.["X-Session-ID"];
  if (!id || id !== readStoredSession()) return false;
  try {
    const body = await response.clone().json();
    if (body?.error !== "SESSION_NOT_YOURS") return false;
  } catch {
    return false;
  }
  resetSession();
  notifySessionLost("SESSION_NOT_YOURS");
  return true;
};

const notifyProjectTaken = async (response) => {
  try {
    const body = await response.clone().json();
    if (body?.error === "PROJECT_TAKEN") window.dispatchEvent(new CustomEvent(PROJECT_TAKEN_EVENT, { detail: { holder: body.holder || null } }));
  } catch {
    /* not the holder's answer */
  }
};

// What every answer goes through, whatever sent the request: the offer, a lost lens, a project taken elsewhere, a 429
// as a typed error.
const answered = async (response, sent) => {
  if (response.status === 402 || response.status === 401) notifyPaywall(response);
  if (response.status === 409) notifyProjectTaken(response);
  // The previewed draft expired or went stale: the reader goes back to the working copy.
  if ((response.status === 404 || response.status === 409) && sent.headers?.["X-View-Preview"]) notifyLensLost(response, sent.headers["X-View-Preview"]);

  if (response.status === 429) {
    const errorData = await response
      .json()
      .catch(() => ({ message: "Too many requests" }));

    const error = new Error(
      errorData.message || "Request limit reached. Please wait.",
    );
    error.isRateLimit = true;
    error.status = 429;
    // Some limiters answer a sentence in `error`: only a CODE is a code.
    error.code = /^[A-Z][A-Z0-9_]+$/.test(String(errorData.error || "")) ? errorData.error : "RATE_LIMITED";
    error.body = errorData;
    const retry = Number(errorData.retryAfterSec ?? response.headers?.get?.("retry-after"));
    if (Number.isFinite(retry) && retry > 0) error.retryAfterSec = retry;
    throw error;
  }

  return response;
};

// A request refused because its network's stop times are still loading is asked again once they are in, this many
// times at most: a server that goes on refusing is answered as it answers.
const TIMETABLES_RETRIES = 3;
const waitsForTimetables = async (response) => {
  if (response.status !== 425) return false;
  const body = await response.clone().json().catch(() => null);
  return body?.error === "TIMETABLES_LOADING";
};
// A write refused because another task writes its network (503 NETWORK_BUSY) was refused before anything was written:
// it is sent again after the wait the server says, for NETWORK_BUSY_WAIT_MS at most, then answered as the server answers.
const NETWORK_BUSY_WAIT_MS = 30_000;
const waitForNetwork = async (response) => {
  if (response.status !== 503) return 0;
  const body = await response.clone().json().catch(() => null);
  if (body?.error !== "NETWORK_BUSY") return 0;
  const seconds = Number(body.retryAfterSec ?? response.headers?.get?.("retry-after"));
  return Math.min(5, Math.max(1, Number.isFinite(seconds) ? seconds : 1)) * 1000;
};
const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("The request was aborted.", "AbortError"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("The request was aborted.", "AbortError"));
      },
      { once: true },
    );
    return undefined;
  });
setTimetablesAsk(async (url, sessionId) => {
  const response = await fetch(url, addSessionHeader({ headers: { "X-Session-ID": sessionId } }, url));
  return response.ok ? response.json() : null;
});

export const fetchWithSession = async (url, options = {}) => {
  try {
    let sent = addSessionHeader(options, url);
    let response = await fetch(url, sent);
    if (await forgetForeignSession(response, sent)) {
      sent = addSessionHeader(options, url);
      response = await fetch(url, sent);
    }
    // A network read before its stop times are in: what needs them waits for them, then is asked again. Asked again,
    // a request keeps the session it was asked for: a write of a draft left meanwhile never reaches the working copy.
    for (let again = 0; again < TIMETABLES_RETRIES && (await waitsForTimetables(response)); again += 1) {
      await whenTimetablesWhole(sent.headers?.["X-Session-ID"], options.signal || null);
      response = await fetch(url, sent);
    }
    for (let waited = 0; waited < NETWORK_BUSY_WAIT_MS; ) {
      const wait = await waitForNetwork(response);
      if (!wait) break;
      await pause(wait, options.signal || null);
      waited += wait;
      response = await fetch(url, sent);
    }
    return await answered(response, sent);
  } catch (error) {
    // A request its page cancelled is no failure to report.
    if (error.isRateLimit || error.name === "AbortError") {
      throw error;
    }

    console.error("Fetch error:", error);
    throw error;
  }
};

const headersOf = (raw) => {
  const headers = new Headers();
  for (const line of String(raw || "").trim().split(/[\r\n]+/)) {
    const at = line.indexOf(":");
    if (at > 0) headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  return headers;
};

/**
 * fetchWithSession for a body whose sending is shown: fetch says nothing of the bytes sent, so this goes through
 * XMLHttpRequest, with the same headers and the same answers. `onSent(fraction)` while the body leaves.
 */
export const sendWithSession = (url, { method = "POST", body = null, signal = null, onSent = null, ...options } = {}) =>
  new Promise((resolve, reject) => {
    const sent = addSessionHeader(options, url);
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.withCredentials = sent.credentials === "include";
    for (const [name, value] of Object.entries(sent.headers || {})) xhr.setRequestHeader(name, value);
    if (onSent && xhr.upload) xhr.upload.onprogress = (e) => e.lengthComputable && e.total > 0 && onSent(e.loaded / e.total);
    xhr.onload = () => {
      // A body-less status (1xx, 204, 304) cannot carry one in a Response.
      const empty = xhr.status === 204 || xhr.status === 304;
      const response = new Response(empty ? null : xhr.responseText, { status: xhr.status, headers: headersOf(xhr.getAllResponseHeaders()) });
      forgetForeignSession(response, sent).then(() => answered(response, sent)).then(resolve, reject);
    };
    xhr.onerror = () => reject(new TypeError("Failed to fetch"));
    xhr.onabort = () => reject(new DOMException("The request was aborted.", "AbortError"));
    if (signal) {
      // Nothing was sent, and a request not sent fires no abort event to settle this on.
      if (signal.aborted) return reject(new DOMException("The request was aborted.", "AbortError"));
      signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }
    xhr.send(body);
  });
