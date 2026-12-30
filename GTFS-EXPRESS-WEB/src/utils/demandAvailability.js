/**
 * Whether the reader offers « Demande » for the network in hand. The server says if it can read that network's
 * territory: it holds the statistics, and the network stands where they are published. Unknown reads as no, as does
 * a server without that read (the community edition): the tab comes once the server says yes. A server that does not
 * answer is asked again for as long as the network is in hand.
 */

import { useEffect, useState } from "react";
import { apiUrl, askAgain, passing, requestJson } from "./apiRequest";
import { getDraftSession, getSessionId } from "./sessionManager";

const MAX_KNOWN = 12;
// Between two series of questions to a server that did not answer.
const AGAIN_MS = 60_000;
// The network that was asked about is no longer the one in hand.
const LEFT = Symbol("left");
const known = new Map();
const asking = new Map();

const remember = (session, offered) => {
  known.delete(session);
  known.set(session, offered);
  while (known.size > MAX_KNOWN) known.delete(known.keys().next().value);
};

const inHand = () => getDraftSession() || getSessionId();

const ask = (session) => {
  if (!asking.has(session)) {
    // A request goes out under the network in hand: a question asked again after another one opened would be answered for that one.
    const question = async () => {
      if (inHand() !== session) throw LEFT;
      return requestJson(apiUrl("/documents/demand/available"));
    };
    asking.set(
      session,
      askAgain(question)
        .then((answer) => remember(session, answer?.available === true))
        // A refusal is the server's answer and is kept; a failure that may pass is asked again later.
        .catch((err) => (err === LEFT || passing(err) ? undefined : remember(session, false)))
        .finally(() => asking.delete(session)),
    );
  }
  return asking.get(session);
};

export function useDemandAvailable(enabled) {
  const session = enabled ? inHand() : null;
  const [, setAnswered] = useState(0);
  useEffect(() => {
    if (!session || known.has(session)) return undefined;
    let mounted = true;
    let later = null;
    const learn = async () => {
      await ask(session);
      if (!mounted) return;
      if (known.has(session)) setAnswered((n) => n + 1);
      else later = setTimeout(learn, AGAIN_MS);
    };
    learn();
    return () => {
      mounted = false;
      clearTimeout(later);
    };
  }, [session]);
  return Boolean(session && known.get(session));
}

export const _resetDemandAvailability = () => {
  known.clear();
  asking.clear();
};
