// Ctrl+P: a file of the workspace by a few letters of its name.
import { el } from "@shared/helpers/dom";
import { bestFiles } from "../../../model/file-score";

export function quickOpen(host: HTMLElement, files: string[], done: (path?: string) => void): void {
  const box = el("div", "ide-qo");
  const input = el("input");
  input.placeholder = "Ketik nama file… (Ctrl+Shift+P perintah · Ctrl+Shift+O simbol · Ctrl+G baris)";
  const list = el("div", "ide-qo-list");
  let picks: string[] = [];
  let at = 0;
  const finish = (path?: string) => {
    box.remove();
    done(path);
  };
  const draw = () => {
    picks = bestFiles(files, input.value);
    at = Math.min(at, Math.max(0, picks.length - 1));
    list.replaceChildren(...picks.map((p, i) => {
      const r = el("div", i === at ? "on" : "");
      r.append(el("span", "", p.split("/").pop()!), el("small", "", p.split("/").slice(0, -1).join("/")));
      r.addEventListener("mousedown", (e) => {
        e.preventDefault();
        finish(p);
      });
      return r;
    }));
  };
  input.addEventListener("input", () => {
    at = 0;
    draw();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") at = Math.min(picks.length - 1, at + 1);
    else if (e.key === "ArrowUp") at = Math.max(0, at - 1);
    else if (e.key === "Enter") return finish(picks[at]);
    else if (e.key === "Escape") return finish();
    else return;
    e.preventDefault();
    draw();
  });
  input.addEventListener("blur", () => window.setTimeout(() => box.isConnected && finish(), 100));
  box.append(input, list);
  host.append(box);
  draw();
  input.focus();
}
