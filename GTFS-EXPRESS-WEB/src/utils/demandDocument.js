/**
 * The document of « Demande » being made: one at a time, it belongs to the network it was asked of, not to its page.
 * It goes on while the person is elsewhere, and is given up once the network in hand, or what it holds, is another
 * one: the application, which no page unmounts, says which that is (`useDocumentNetwork`).
 */
import { useEffect, useSyncExternalStore } from "react";
import { useEditMode } from "../contexts/EditModeContext";
import { getDraftSession, getSessionId } from "./sessionManager";

// What is being made ({ scope, kind, share }), a file just saved ({ scope, kind, ready }), or nothing.
let shown = null;
// The one at work: { own, scope, onEnd }.
let working = null;
let inHand = null;
// The buttons on screen: what ends out of their sight is said otherwise.
let seen = 0;
const heard = new Set();

const show = (next) => {
  shown = next;
  for (const hear of [...heard]) hear();
};
const subscribe = (hear) => {
  heard.add(hear);
  return () => heard.delete(hear);
};
const stop = () => {
  const last = working;
  working = null;
  last?.own.abort();
  show(null);
  return last;
};

/**
 * Makes one, in the place of the last. `work({ signal, onProgress })` resolves to whether a file was saved. `onEnd`
 * hears « ready », a file saved while no button shows it, « failed » with the error, or « left », the network having
 * changed meanwhile; nothing when the person gives it up.
 */
export const makeDocument = async ({ scope, kind, work, onEnd }) => {
  stop();
  const mine = { own: new AbortController(), scope, onEnd };
  working = mine;
  show({ scope, kind, share: 0 });
  let end = null;
  try {
    const saved = await work({ signal: mine.own.signal, onProgress: (share) => working === mine && show({ scope, kind, share }) });
    if (working !== mine) return;
    show(saved && seen ? { scope, kind, ready: true } : null);
    if (saved && !seen) end = ["ready"];
  } catch (err) {
    if (working !== mine) return;
    show(null);
    end = ["failed", err];
  }
  working = null;
  if (end) onEnd(...end);
};

/** The one being made, or the word that it is ready, taken back. */
export const giveUpDocument = () => {
  stop();
};

/** Whether the network a document was asked of is still the one in hand, as it was. */
export const documentStands = (scope) => inHand === scope;

/** What a button of the page says of `scope`'s document; `watched`: the button is on screen. */
export function useDocument(scope, watched = true) {
  const now = useSyncExternalStore(subscribe, () => shown);
  useEffect(() => {
    if (!watched) return undefined;
    seen += 1;
    return () => {
      seen -= 1;
    };
  }, [watched]);
  return now?.scope === scope ? now : null;
}

/** The network in hand, told by the application: the document of another one, or of what it held before, is given up. */
export function useDocumentNetwork() {
  const { dataVersion } = useEditMode();
  const scope = `${getDraftSession() || getSessionId()}|${dataVersion}`;
  useEffect(() => {
    inHand = scope;
    if (shown && shown.scope !== scope) stop()?.onEnd("left");
  }, [scope]);
}
