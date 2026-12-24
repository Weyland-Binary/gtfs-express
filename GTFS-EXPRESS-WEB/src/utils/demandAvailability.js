/**
 * Whether the reader offers « Demande » for the network in hand. The server says if it can read that network's
 * territory: it holds the statistics, and the network stands where they are published. Unknown reads as no, as does
 * a server without that read (the community edition): the tab comes once the server says yes.
 */

import { useEffect, useState } from "react";
import { apiUrl, requestJson } from "./apiRequest";
import { getDraftSession, getSessionId } from "./sessionManager";

const MAX_KNOWN = 12;
const known = new Map();
const asking = new Map();

const remember = (session, offered) => {
  known.delete(session);
  known.set(session, offered);
  while (known.size > MAX_KNOWN) known.delete(known.keys().next().value);
};

const ask = (session) => {
  if (!asking.has(session)) {
    asking.set(
      session,
      requestJson(apiUrl("/documents/demand/available"))
        .then((answer) => remember(session, answer?.available === true))
        // A refusal is the server's answer and is kept; a request that never reached it is asked again later.
        .catch((err) => (err?.status ? remember(session, false) : undefined))
        .finally(() => asking.delete(session)),
    );
  }
  return asking.get(session);
};

export function useDemandAvailable(enabled) {
  const session = enabled ? getDraftSession() || getSessionId() : null;
  const [, setAnswered] = useState(0);
  useEffect(() => {
    if (!session || known.has(session)) return undefined;
    let mounted = true;
    ask(session).then(() => mounted && setAnswered((n) => n + 1));
    return () => {
      mounted = false;
    };
  }, [session]);
  return Boolean(session && known.get(session));
}

export const _resetDemandAvailability = () => {
  known.clear();
  asking.clear();
};
