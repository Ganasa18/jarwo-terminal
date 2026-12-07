/** What went wrong, in words for the owner: an Error's message, or the
 *  backend's own message (it rejects with a plain string). */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : String(error);
}
