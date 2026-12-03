// One ordered stream per session, owned by the backend rather than a tab's
// renderer. Evicting a hidden xterm must not discard input already accepted.
const MAX_PENDING = 1024 * 1024;
const MAX_REQUESTS = 2048;
const CHUNK = 16 * 1024;
interface Pending { tail: Promise<void>; length: number; requests: number; cancelled: boolean }

export class InputQueue {
  private sessions = new Map<string, Pending>();

  constructor(private send: (id: string, data: string) => Promise<void>, private sendPrompt?: (id: string, text: string) => Promise<void>) {}

  write(id: string, data: string): Promise<void> {
    return this.enqueue(id, data, false);
  }

  submit(id: string, text: string): Promise<void> {
    if (!this.sendPrompt) return Promise.reject(new Error("Pengiriman prompt tidak tersedia."));
    return this.enqueue(id, text, true);
  }

  private enqueue(id: string, data: string, prompt: boolean): Promise<void> {
    let pending = this.sessions.get(id);
    if ((pending?.length ?? 0) + data.length > MAX_PENDING || (pending?.requests ?? 0) >= MAX_REQUESTS) {
      return Promise.reject(new Error("Antrean input penuh; tunggu terminal merespons."));
    }
    if (!pending) {
      pending = { tail: Promise.resolve(), length: 0, requests: 0, cancelled: false };
      this.sessions.set(id, pending);
    }
    const state = pending;
    state.length += data.length;
    state.requests++;
    const operation = state.tail.then(async () => {
      if (state.cancelled) throw new Error("Pengiriman input dibatalkan.");
      if (prompt) return this.sendPrompt!(id, data);
      for (let at = 0; at < data.length;) {
        if (state.cancelled) throw new Error("Pengiriman input dibatalkan.");
        let end = Math.min(data.length, at + CHUNK);
        const last = data.charCodeAt(end - 1);
        if (end < data.length && last >= 0xd800 && last <= 0xdbff) end--;
        await this.send(id, data.slice(at, end));
        at = end;
      }
    }).catch((error) => {
      // A failed write has uncertain delivery. Do not silently replay its
      // tail or let queued keystrokes turn into an unintended command.
      state.cancelled = true;
      if (this.sessions.get(id) === state) this.sessions.delete(id);
      throw error;
    }).finally(() => {
      state.length -= data.length;
      state.requests--;
      if (!state.requests && this.sessions.get(id) === state) this.sessions.delete(id);
    });
    // Keep the chain handled even if its caller is a disposed renderer.
    state.tail = operation.catch(() => undefined);
    return operation;
  }

  cancel(id: string): void {
    const state = this.sessions.get(id);
    if (state) state.cancelled = true;
    this.sessions.delete(id);
  }
}
