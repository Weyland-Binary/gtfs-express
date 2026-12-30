/** What can wait for the browser to have nothing better to do. */

const AT_MOST_MS = 3000;
// Where the browser has no idle callback.
const SHORTLY_MS = 800;
// An idle moment this long has no picture to come: nothing moves on the screen.
const AT_REST_MS = 30;

/** Runs `start` once the browser is idle, within three seconds. → what gives it up. */
export const whenIdle = (start) => {
  if (typeof window.requestIdleCallback === "function") {
    const idle = window.requestIdleCallback(() => start(), { timeout: AT_MOST_MS });
    return () => window.cancelIdleCallback?.(idle);
  }
  const later = setTimeout(start, SHORTLY_MS);
  return () => clearTimeout(later);
};

/** Runs `start`, which would hold a picture or two, once nothing moves on the screen. → what gives it up. */
export const whenAtRest = (start) => {
  if (typeof window.requestIdleCallback !== "function") return whenIdle(start);
  let idle = null;
  const look = (moment) => {
    if (moment.timeRemaining() >= AT_REST_MS) start();
    else idle = window.requestIdleCallback(look);
  };
  idle = window.requestIdleCallback(look);
  return () => window.cancelIdleCallback?.(idle);
};
