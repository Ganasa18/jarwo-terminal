/** A failed call. The backend answers with a plain message (Rust's `Err(String)`). */
export class ApiError extends Error {
  constructor(
    readonly method: string,
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = "ApiError";
  }

  /** Just the message: views show `String(error)` and compare it ("konflik"). */
  override toString(): string {
    return this.message;
  }
}
