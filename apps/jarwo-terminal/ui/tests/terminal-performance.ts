// Browser tests use the real xterm, DOM and ResizeObserver. Run through Vite;
// this page is deliberately excluded from the production build's entrypoints.
import "../src/shared/styles/base.css";
import type { Backend } from "../src/app/backend";
import type { Snapshot } from "../src/domains/session/api";
import { InputQueue } from "../src/domains/session/model/input-queue";
import { Panes } from "../src/app/layout/panes/panes";
import { sampleState } from "../src/dev/fixtures/sample";
import { SampleBackend } from "../src/dev/sample-backend";
import { Store } from "../src/app/state/store";
import { Requests } from "../src/domains/session/model/requests";
import { TermView } from "../src/domains/session/components/terminal/terminal-view";

const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function setup() {
  const root = document.createElement("main");
  root.style.cssText = "display:flex;width:1100px;height:600px";
  document.body.append(root);
  const backend = new SampleBackend() as Backend;
  const writes: string[] = [];
  const resizes: string[] = [];
  const snapshots: string[] = [];
  const input = new InputQueue(async (id, data) => { writes.push(`${id}:${data}`); });
  backend.write = (id, data) => input.write(id, data);
  backend.resize = async (id, cols, rows) => { resizes.push(`${id}:${cols}x${rows}`); };
  backend.snapshot = async (id) => { snapshots.push(id); return { seq: 1, data: `screen ${id}\r\n` }; };
  const state = sampleState();
  state.groups = [{ tabs: state.sessions.map((s) => s.id), active: "s1" }];
  const store = new Store(state, backend);
  backend.onHook = () => {};
  const requests = new Requests(backend);
  const panes = new Panes(root, store, () => {}, requests, {files: () => {}, handoff: () => {}});
  const dispose = () => { store.update((s) => { s.groups = []; s.focused = ""; }); root.remove(); };
  return { root, backend, writes, resizes, snapshots, store, panes, requests, dispose };
}

async function run() {
  const passed: string[] = [];
  const f = setup();
  await wait();
  const textarea = f.root.querySelector("textarea")!;
  f.panes.focusTerminal();
  const sizeCalls = f.resizes.length;
  let terminalRemovals = 0;
  const observer = new MutationObserver((records) => {
    for (const record of records) for (const node of record.removedNodes) {
      if (node === textarea || (node instanceof Element && node.contains(textarea))) terminalRemovals++;
    }
  });
  observer.observe(f.root, { childList: true, subtree: true });
  for (let i = 0; i < 100; i++) f.store.upsert({ ...f.store.session("s1")!, state: i % 2 ? "busy" : "idle", detail: `update ${i}` });
  await wait();
  observer.disconnect();
  check(document.activeElement === textarea && !terminalRemovals, "status update detached or blurred the typing terminal");
  check(f.resizes.length === sizeCalls, "status update resent the PTY size");
  passed.push("100 status updates preserve keyboard focus and send no redundant resize");

  const dialogInput = document.createElement("input");
  document.body.append(dialogInput);
  dialogInput.focus();
  f.store.upsert({ ...f.store.session("s1")!, detail: "background update" });
  check(document.activeElement === dialogInput, "background update stole dialog focus");
  dialogInput.remove();
  passed.push("background status leaves dialog input focused");

  for (const id of ["s2", "s3", "s4", "s5", "s6"]) { f.store.focus(id); await wait(20); }
  const internals = f.panes as any;
  check(internals.views.size === 3, "renderer cache exceeds visible + two hidden");
  check(!internals.views.has("s1"), "old renderer not evicted");
  check(f.store.session("s1")!.alive, "evicting a renderer ended its CLI");
  const count = f.snapshots.filter((id) => id === "s1").length;
  f.store.focus("s1");
  await wait();
  check(f.snapshots.filter((id) => id === "s1").length === count + 1, "evicted tab did not reattach");
  check((internals.views.get("s1") as any).term.options.scrollback === 2000, "scrollback not bounded");
  check(document.activeElement === f.root.querySelector("textarea"), "switching tabs failed to focus xterm");
  passed.push("six visited tabs retain three renderers; eviction preserves CLI and reattaches");

  f.store.focus("s2");
  f.store.upsert({ ...f.store.session("s1")!, alive: false });
  f.store.upsert({ ...f.store.session("s1")!, alive: true });
  await wait();
  const beforeResumeSize = f.resizes.filter((s) => s.startsWith("s1:")).length;
  f.store.focus("s1");
  await wait();
  check(f.resizes.filter((s) => s.startsWith("s1:")).length > beforeResumeSize, "hidden resumed session did not receive visible size");
  passed.push("session resumed in a hidden tab receives its size when shown again");

  f.store.update((s) => { s.groups = [{ tabs: ["s1"], active: "s1", below: "s2" }, { tabs: ["s3"], active: "s3" }]; });
  f.store.focus("s2");
  await wait();
  const lower = (internals.views.get("s2") as TermView).host.querySelector("textarea");
  check(document.activeElement === lower, "split pane not focused");
  f.store.closeTab("s1");
  await wait();
  check(document.activeElement === lower && lower!.isConnected, "promoting lower pane lost focus");
  f.store.closeTab("s3");
  check(document.activeElement === lower, "closing another column lost typing focus");
  passed.push("split, lower pane promotion and closing another column preserve focus");

  for (let i = 7; i <= 10; i++) {
    const session = { ...f.store.session("s1")!, id: `s${i}` };
    f.store.place(session);
  }
  f.store.update((s) => {
    s.groups = [
      { tabs: ["s1", "s7", "s8", "s9", "s10"], active: "s1", below: "s2" },
      { tabs: ["s3"], active: "s3", below: "s4" },
      { tabs: ["s5"], active: "s5", below: "s6" },
    ];
    s.focused = "s1";
  });
  await wait();
  check(f.root.querySelectorAll(".term").length === 6 && internals.views.size === 8, "cache evicted a visible split or exceeded six visible + two hidden");
  passed.push("maximum split layout keeps all six visible renderers and only two hidden");
  const base = {...f.store.state.sessions[0], alive:true};
  const ids = Array.from({length:8}, (_,i) => `memory-chat-${i}`);
  f.store.update((state) => {
    state.sessions = ids.map((id) => ({...base, id}));
    state.groups = [{tabs:ids,active:ids[0]}];
    state.focused = ids[0];
  });
  for (const id of ids) { f.panes.setMode(id, true); await wait(10); }
  check(internals.chats.size === 3, "chat cache exceeds visible + two hidden");
  check((f.requests as any).listeners.length === 1, "hidden chats retained permission listeners");
  passed.push("eight visited chat tabs keep three renderers and only the visible permission subscription");
  f.panes.setVisible(false);
  f.store.upsert({...f.store.session(ids.at(-1)!)!, detail:"background"});
  check((f.requests as any).listeners.length === 0, "another rail view did not pause Sesi chats");
  f.panes.setVisible(true);
  check((f.requests as any).listeners.length === 1, "returning to Sesi did not resume its visible chat");
  passed.push("leaving Sesi pauses connected chat DOM; status updates stay paused and returning resumes");
  f.dispose();

  const backend = new SampleBackend() as Backend;
  const pending = deferred<Snapshot>();
  backend.snapshot = () => pending.promise;
  const v = new TermView("delayed", backend) as any;
  v.attach();
  v.feed({ id: "delayed", seq: 1, data: "A" });
  v.feed({ id: "delayed", seq: 2, data: "B" });
  pending.resolve({ seq: 1, data: "A" });
  await wait();
  check(v.seq === 2 && v.early.length === 0, "snapshot/live output merge did not drain and deduplicate");
  v.dispose();
  passed.push("delayed snapshot merges and deduplicates live output");

  const requests: ReturnType<typeof deferred<Snapshot>>[] = [];
  backend.snapshot = () => { const d = deferred<Snapshot>(); requests.push(d); return d.promise; };
  const refresh = new TermView("refresh", backend) as any;
  refresh.attach();
  refresh.feed({ id: "refresh", seq: 200, data: "x".repeat(1024 * 1024 + 1) });
  requests[0].resolve({ seq: 1, data: "old" });
  await wait();
  check(requests.length === 2, "snapshot behind the dropped output did not refresh");
  refresh.feed({ id: "refresh", seq: 201, data: "new" });
  requests[1].resolve({ seq: 200, data: "recent" });
  await wait();
  check(refresh.seq === 201 && !refresh.early.length, "refreshed snapshot failed to merge live output");
  refresh.dispose();
  passed.push("queue overflow refreshes a stale snapshot and merges later live output");

  const failed = deferred<Snapshot>();
  backend.snapshot = () => failed.promise;
  const failure = new TermView("failure", backend) as any;
  failure.attach();
  failure.feed({ id: "failure", seq: 10, data: "still live" });
  failed.reject(new Error("failed"));
  await wait();
  check(failure.seq === 10 && failure.early.length === 0 && !failure.notice.hidden, "failed snapshot retained output or hid failure");
  failure.feed({ id: "failure", seq: 11, data: "!" });
  check(failure.seq === 11, "live output stopped after snapshot failure");
  failure.dispose();
  passed.push("snapshot failure drains queue, shows notice and keeps live output working");

  const hung = deferred<Snapshot>();
  backend.snapshot = () => hung.promise;
  const overflow = new TermView("overflow", backend) as any;
  overflow.attach();
  for (let i = 1; i <= 3000; i++) overflow.feed({ id: "overflow", seq: i, data: "x".repeat(1024) });
  check(overflow.earlyLength <= 1024 * 1024 && overflow.early.length <= 2048, "attachment queue grew without bound");
  await wait(5100);
  check(overflow.seq === 3000 && !overflow.early.length && !overflow.notice.hidden, "hung snapshot did not fall back to live output");
  hung.resolve({ seq: 1, data: "STALE" });
  await wait();
  check(overflow.seq === 3000, "late timed-out snapshot overwrote live state");
  overflow.dispose();
  passed.push("output flood stays bounded; snapshot timeout ignores late completion");

  const old = deferred<Snapshot>();
  backend.snapshot = () => old.promise;
  const disposed = new TermView("disposed", backend) as any;
  disposed.attach();
  disposed.feed({ id: "disposed", seq: 1, data: "old" });
  disposed.dispose();
  old.resolve({ seq: 50, data: "late" });
  await wait();
  check(disposed.seq === -1 && !disposed.early.length, "disposed renderer accepted late snapshot");
  passed.push("disposed renderer ignores pending snapshot and clears queue");

  const stale = deferred<Snapshot>();
  backend.snapshot = () => stale.promise;
  const resumed = new TermView("resumed", backend) as any;
  resumed.setAlive(false);
  resumed.attach();
  resumed.setAlive(true);
  resumed.feed({ id: "resumed", seq: 4, data: "new" });
  stale.resolve({ seq: 100, data: "old process" });
  await wait();
  check(resumed.seq === 4, "resume accepted previous process snapshot");
  resumed.dispose();
  passed.push("resume ignores snapshot from the previous process");

  // Left available for the runner's real keyboard check.
  const keyboard = setup();
  await wait();
  (window as any).keyboardFixture = keyboard;
  return passed;
}

(window as any).runTerminalTests = run;
