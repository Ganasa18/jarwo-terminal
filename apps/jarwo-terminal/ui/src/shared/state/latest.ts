// "Only the newest answer counts": a view that loads on every click must
// drop replies to requests it has since replaced.

export interface Latest {
  /** Starts a request; its ticket. */
  next(): number;
  /** Whether `ticket` is still the newest request. */
  is(ticket: number): boolean;
}

export function latest(): Latest {
  let current = 0;
  return {
    next: () => ++current,
    is: (ticket) => ticket === current,
  };
}
