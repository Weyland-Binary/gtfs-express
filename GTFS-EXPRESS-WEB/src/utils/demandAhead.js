/**
 * « Demande » made ready before it is opened. Its first reading is seconds of work for the server on a large network:
 * they pass while the person reads the overview. Once the browser is idle the page's code is loaded, and the server is
 * asked to read what the page opens on. It begins nothing another person would pay for, and is then asked again for a
 * while. What it read is brought to the browser, so that the page opens on its map. Once a network, never for a draft,
 * whose data moves under the reading.
 */

import { useEffect, useRef } from "react";
import { apiUrl, pause, requestJson } from "./apiRequest";
import { getDraftSession, getSessionId } from "./sessionManager";
import { whenIdle } from "./whenIdle";

// A server with something better to do, or a page nobody looks at: asked again after that long, that many times.
const AGAIN_MS = [2000, 4000, 6000];
const MOST = 15;

const MAX_KNOWN = 24;
const asked = new Set();
const remember = (session) => {
  asked.add(session);
  while (asked.size > MAX_KNOWN) asked.delete(asked.values().next().value);
};

const preloadPage = () => import("../components/demand/DemandView").catch(() => null);

/** → whether the server has read what the page opens on, or is reading it. */
const isRead = async (signal) => {
  for (let turn = 0; turn < MOST; turn += 1) {
    if (!document.hidden) {
      const { state } = await requestJson(apiUrl("/documents/demand/warm"), { method: "POST", signal });
      if (state !== "busy") return true;
    }
    await pause(AGAIN_MS[Math.min(turn, AGAIN_MS.length - 1)], signal);
  }
  return false;
};

/** `offered`: whether the network in hand is offered the page (utils/demandAvailability); `dataVersion`: as the page reads it. */
export function useDemandAhead(offered, dataVersion) {
  const session = offered && !getDraftSession() ? getSessionId() : null;
  const version = useRef(dataVersion);
  version.current = dataVersion;
  useEffect(() => {
    if (!session || asked.has(session)) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const giveUp = whenIdle(() => {
      const loading = preloadPage();
      const ready = async () => {
        if (!(await isRead(signal))) return;
        // The community edition's page has nothing to read.
        const page = await loading;
        await page?.readTerritoryAhead?.({ network: session, dataVersion: version.current, signal });
      };
      // Refused or lost, the page reads it itself when it opens.
      ready()
        .catch(() => {})
        .then(() => !signal.aborted && remember(session));
    });
    return () => {
      controller.abort();
      giveUp();
    };
  }, [session]);
}

export const _resetDemandAhead = () => asked.clear();
