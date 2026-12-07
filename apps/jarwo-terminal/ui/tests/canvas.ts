// Load the regression fixture's module graph before the browser driver starts.
// This also lets Vite finish dependency discovery before any boards are mounted.
import "../src/shared/styles/base.css";
import "../src/app/styles/views";
import "../src/domains/session/components/chat/chat.css";
import "../src/domains/design/components/design-page/design.css";
import "../src/domains/design/components/references/refs.css";
import { drawView } from "../src/domains/design/components/design-page/design-view";
import { Store } from "../src/app/state/store";
import { sampleState } from "../src/dev/fixtures/sample";
import { SampleBackend } from "../src/dev/sample-backend";
import { Requests } from "../src/domains/session/model/requests";
import { ChatView } from "../src/domains/session/components/chat/chat-view";

(window as any).canvasTestModules = { drawView, Store, sampleState, SampleBackend, Requests };

(window as any).runChatMemoryTests = async () => {
  const check = (value: unknown, message: string) => { if (!value) throw Error(message); };
  const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
  const backend = new SampleBackend();
  backend.onHook = () => {};
  const requests = new Requests(backend);
  const state = sampleState();
  const store = new Store(state, backend);
  const pending: ((value: any) => void)[] = [];
  backend.transcript = () => new Promise((resolve) => pending.push(resolve));
  const chat = new ChatView(state.sessions[0].id, store, requests, () => {});
  chat.host.style.cssText = "position:fixed;inset:0;width:700px;height:500px;z-index:100";
  document.body.append(chat.host);
  for (let i = 0; i < 100; i++) chat.start();
  check(pending.length === 1, "repeated start stacked transcript requests");
  check((requests as any).listeners.length === 1, "repeated start stacked permission listeners");
  chat.dispose();
  check((requests as any).listeners.length === 0, "hidden chat retained its permission listener");
  pending[0]({source:"jsonl",version:"stale",items:[{k:"agent",text:"STALE RESPONSE"}]});
  await wait();
  check(!chat.host.textContent?.includes("STALE RESPONSE"), "disposed chat applied an in-flight response");
  chat.start();
  check(pending.length === 2, "chat could not restart");
  pending[1]({source:"jsonl",version:"new",items:[{k:"agent",text:"CURRENT RESPONSE"}]});
  await wait();
  check(chat.host.textContent?.includes("CURRENT RESPONSE"), "resumed chat lost the current response");
  chat.destroy();
  chat.host.remove();
  for (let i = 0; i < 25; i++) {
    const view = new ChatView(state.sessions[0].id, store, requests, () => {});
    document.body.append(view.host);
    view.start();
    view.destroy();
    view.host.remove();
  }
  for (const resolve of pending.slice(2)) resolve({source:"jsonl",version:"late",items:[]});
  await wait();
  check((requests as any).listeners.length === 0, "switching chat leaked permission subscriptions");

  const reads: string[] = [];
  backend.shot = async (path) => { reads.push(path); return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf3kAAAAASUVORK5CYII="; };
  backend.transcript = async () => ({source:"jsonl",version:"captures",items:Array.from({length:60}, (_, i) => ({
    k:"tool",name:"lihat_halaman",text:JSON.stringify({file:`page${i}.html`}),result:`tangkapan: capture-${i}.png`,
  }))});
  const images = new ChatView(state.sessions[0].id, store, requests, () => {});
  images.host.style.cssText = "position:fixed;inset:0;width:700px;height:500px;z-index:100";
  document.body.append(images.host);
  images.start();
  await wait(500);
  check(reads.length > 0 && reads.length < 20, `captures loaded eagerly: ${reads.length}`);
  const count = images.host.querySelectorAll("img[src]").length;
  check(count > 0 && count < 20, `offscreen images retained decoded captures: ${count}`);
  images.dispose();
  check(!images.host.querySelector("img[src]"), "paused chat retained image sources");
  check((requests as any).listeners.length === 0, "capture chat leaked a listener");
  images.destroy();
  images.host.remove();
  return ["chat requests stay single-flight and discard stale responses", "25 chat switches release permission listeners", "captures load near the viewport and release sources on pause"];
};
