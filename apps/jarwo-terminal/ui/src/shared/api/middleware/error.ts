import { errorMessage } from "@shared/helpers/error";
import { ApiError } from "../client/api-error";
import type { Middleware } from "../client/types";

/** Every failure becomes an ApiError carrying the backend's message. */
export const errorMiddleware = (): Middleware => async (req, next) => {
  try {
    return await next(req);
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError(req.method, errorMessage(error), error);
  }
};
