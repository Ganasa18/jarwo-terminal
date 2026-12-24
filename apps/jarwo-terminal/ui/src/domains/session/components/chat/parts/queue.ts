// Messages sent while the agent works, over the box until its CLI takes them.
import type { ChatItem } from "@shared/api/types";
import { el } from "@shared/helpers/dom";
import { icon } from "@shared/ui/atoms/icon/icon";
import { ownerMessage } from "../../../model/chat-model";

export function drawQueue(box: HTMLElement, items: (ChatItem & { k: "user" })[]): void {
  box.hidden = !items.length;
  box.replaceChildren(...items.map((item) => {
    const { words, pictures, files } = ownerMessage(item.text, item.pics ?? []);
    const row = el("div", "queue-row");
    const text = el("span", "words no-i18n", words);
    text.title = words;
    row.append(icon("M12 7v5l3 2|M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0"), text);
    if (pictures.length) row.append(el("small", "", `${pictures.length} gambar`));
    if (files.length) row.append(el("small", "", `${files.length} file`));
    row.append(el("small", "", "Antre"));
    return row;
  }));
}
