// Permission requests from CLIs in our sessions that the notch is holding
// (agent_hooks/infra/hook_pipe/pipe.rs sends them here too): the Chat view answers them
// with Izinkan / Tolak. Once settled — answered anywhere, or the notch let
// go and the terminal asks itself — the request is gone from here.
import type { Backend } from "@app/backend";
import type { HookRequest } from "@shared/api/types";

export class Requests {
  private bySession = new Map<string, HookRequest>();
  private listeners: (() => void)[] = [];

  constructor(private backend: Backend) {
    backend.onHook(
      (r) => {
        this.bySession.set(r.jarwo_terminal, r);
        this.changed();
      },
      (id) => this.drop(id),
    );
  }

  of(session: string): HookRequest | undefined {
    return this.bySession.get(session);
  }

  get count(): number {
    return this.bySession.size;
  }

  subscribe(f: () => void): () => void {
    this.listeners.push(f);
    return () => { this.listeners = this.listeners.filter((listener) => listener !== f); };
  }

  answer(session: string, decision: "allow" | "deny"): Promise<boolean> {
    const r = this.bySession.get(session);
    if (!r) return Promise.resolve(false);
    return this.backend.hookAnswer(r.request_id, decision).finally(() => this.drop(r.request_id));
  }

  private drop(requestId: string): void {
    for (const [session, r] of this.bySession) if (r.request_id === requestId) this.bySession.delete(session);
    this.changed();
  }

  private changed(): void {
    for (const f of this.listeners) f();
  }
}
