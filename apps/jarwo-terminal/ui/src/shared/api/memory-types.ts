// Memori agen: what agents can find in finished cards (routes/ipc/pipeline.rs memory_list).
/** A note of a finished card, as Memori agen shows it (domains/pipeline/history.rs). */
export interface MemoryNote {
  /** The note's reference; it changes when the note does. */
  ref: string;
  text: string;
  /** The owner told agents to forget this note. */
  forgotten: boolean;
  /** The independent Review or QA result that finished the card. */
  evidence: "review" | "qa" | null;
  /** The note an agent's search would point to. */
  hit: boolean;
}

export interface MemoryCard {
  blueprint: string;
  id: string;
  title: string;
  updated_ms: number;
  /** The owner told agents to forget the whole card. */
  forgotten: boolean;
  notes: MemoryNote[];
}

/** What agents can find in a workspace's finished cards (at most 40 listed). */
export interface MemoryList {
  enabled: boolean;
  total: number;
  cards: MemoryCard[];
}
