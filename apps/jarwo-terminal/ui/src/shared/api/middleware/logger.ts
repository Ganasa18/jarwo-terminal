import type { Middleware } from "../client/types";

/** Turned on from the page's console: localStorage.setItem("jarwo.debug.api", "1"). */
const KEY = "jarwo.debug.api";

const enabled = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

/** Each call's method, time and outcome in the console, when debugging is on. */
export const loggerMiddleware = (): Middleware => async (req, next) => {
  if (!enabled()) return next(req);
  const started = performance.now();
  const took = () => `${Math.round(performance.now() - started)} ms`;
  try {
    const reply = await next(req);
    console.debug(`[api] ${req.method} ok ${took()}`, req.params);
    return reply;
  } catch (error) {
    console.debug(`[api] ${req.method} failed ${took()}`, req.params, error);
    throw error;
  }
};
