// The browser preview's QA (dev/sample-backend.ts): Docker answers, one card
// is being tested, the playground starts and stops, two recordings. No VM
// runs here, so there is no live picture (the page shows where it would be).
import { DEFAULT_QA } from "@domains/orchestration/model/modes";
import type { QaPlayground, QaStatus } from "@shared/api/types";

const HOUR = 3_600_000;

export class SampleQa {
  private playground: QaPlayground = { name: "jarwo-qa-5f2a91c0-play", running: false, view: null, control: null };
  private stopped = new Set<string>();

  status = async (_root: string): Promise<QaStatus> => ({
    vm: { docker: "jalan", image: "ada" },
    vms: [{ name: "jarwo-qa-5f2a91c0-iss-003", since: "2 menit", status: "Up 2 minutes", view: null }].filter((v) => !this.stopped.has(v.name)),
    playground: { ...this.playground },
    recordings: [
      { file: "ISS-004-1765100000000.mp4", path: ".jarwo/qa/recordings/ISS-004-1765100000000.mp4", bytes: 18_400_000, at: Date.now() - 2 * HOUR },
      { file: "playground-1765000000000.mp4", path: ".jarwo/qa/recordings/playground-1765000000000.mp4", bytes: 6_200_000, at: Date.now() - 26 * HOUR },
    ],
    qa: { ...DEFAULT_QA, enabled: true },
  });

  playgroundStart = async (_root: string): Promise<QaPlayground> => {
    this.playground = { ...this.playground, running: true };
    return { ...this.playground };
  };

  playgroundStop = async (_root: string): Promise<QaPlayground> => {
    this.playground = { ...this.playground, running: false };
    return { ...this.playground };
  };

  playgroundAsk = async (_root: string, text: string): Promise<{ session: string }> => {
    if (!text.trim()) throw new Error("Tulis apa yang dicoba.");
    if (!this.playground.running) throw new Error("Nyalakan VM playground dulu.");
    return { session: `sample-play-${Date.now()}` };
  };

  vmStop = async (name: string) => {
    this.stopped.add(name);
    return { stopped: true };
  };
}
