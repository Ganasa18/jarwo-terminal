// A small observable state: a hook keeps its view's state in one, changes it
// through its actions, and the component redraws when told. No DOM here.

export interface State<T extends object> {
  /** The current state (read it, do not change it directly). */
  readonly value: T;
  /** Changes some fields and tells the subscribers. */
  set(patch: Partial<T>): void;
  /** Changes the state in place and tells the subscribers. */
  update(change: (state: T) => void): void;
  /** Tells the subscribers without a change (e.g. after a nested object changed). */
  notify(): void;
  /** Called after every change; returns the unsubscribe. */
  subscribe(listener: (state: T) => void): () => void;
}

export function createState<T extends object>(initial: T): State<T> {
  const value = initial;
  const listeners = new Set<(state: T) => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener(value);
  };
  return {
    value,
    set(patch) {
      Object.assign(value, patch);
      notify();
    },
    update(change) {
      change(value);
      notify();
    },
    notify,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
