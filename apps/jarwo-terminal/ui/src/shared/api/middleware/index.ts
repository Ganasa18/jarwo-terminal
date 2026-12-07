import type { Middleware } from "../client/types";
import { dedupeMiddleware } from "./dedupe";
import { errorMiddleware } from "./error";
import { loggerMiddleware } from "./logger";

export { dedupeMiddleware, errorMiddleware, loggerMiddleware };

/** The chain every call runs through, outermost first. */
export const defaultMiddleware = (): Middleware[] => [errorMiddleware(), loggerMiddleware(), dedupeMiddleware()];
