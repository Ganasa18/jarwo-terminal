// Pictures a design takes from outside, by name: src="object:pizza" (a Fluent Emoji 3D object,
// MIT) and src="photo:latte art" (an Openverse photo, CC, licensed for commercial use and
// changes). kanvas_tulis fetches them through the backend (domains/design/assets.rs) before the
// operations apply, so the markup stays short and every place that draws a picture draws them.
// A photo's credit (title, author, licence) is kept on its layer and told to the agent.
import type { AssetPhoto } from "../api";
import type { Backend } from "@app/backend";
import { findObject, objectsLike, OBJECTS } from "../data/objects";

interface Asset { url: string; credit?: string }

const cache = new Map<string, Asset>();
const SRC = /\bsrc\s*=\s*"((?:object|photo):[^"]{1,100})"/g;

/** A fetched picture for a src="object:…" / src="photo:…", if it is here. */
export const assetPicture = (src: string): Asset | undefined => cache.get(norm(src));

const norm = (src: string) => {
  const [kind, ...rest] = src.split(":");
  return `${kind.trim().toLowerCase()}:${rest.join(":").trim().toLowerCase().replace(/\s+/g, " ")}`;
};

export const isAssetSrc = (src: string | undefined) => !!src && /^(object|photo):/i.test(src.trim());

/** Every object and photo the operations name, fetched once; returns the photo credits. */
export async function resolveAssets(backend: Backend, ops: unknown[]): Promise<string[]> {
  const text = JSON.stringify(ops);
  const plain = text.replace(/\\"/g, '"');
  // src="object:…"/"photo:…", and <CategoryTile object="…"> which makes such a src.
  const named = [...plain.matchAll(SRC)].map((m) => m[1]).concat([...plain.matchAll(/<(?:CategoryTile|EmptyState)\b[^>]*?\bobject\s*=\s*"([^"]{1,60})"/g)].map((m) => `object:${m[1]}`));
  const wanted = [...new Set(named.map(norm))].filter((s) => !cache.has(s));
  const credits: string[] = [];
  for (const src of wanted) {
    const [kind, name] = [src.slice(0, src.indexOf(":")), src.slice(src.indexOf(":") + 1)];
    if (kind === "object") {
      const found = findObject(name);
      if (!found) {
        const like = objectsLike(name);
        throw new Error(`src="object:${name}": no such 3D object${like.length ? `; close: ${like.join(", ")}` : "; try a plain noun: pizza, hot beverage, croissant, motor scooter, money bag, trophy"}`);
      }
      cache.set(src, { url: await backend.assetObject(OBJECTS[found]) });
    } else {
      // Long searches find nothing: fewer words, keeping the thing (the last words). Openverse
      // also returns photos that only share a word somewhere (a magazine for "honey", 2026-11-08):
      // a photo is taken only when its title or tags hold the thing named.
      const words = name.split(" ");
      const tries = [name, words.slice(-2).join(" "), words[words.length - 1]].filter((q, i, all) => q && all.indexOf(q) === i);
      let pick: AssetPhoto | undefined;
      for (const q of tries) {
        pick = (await backend.assetPhotos(q)).map((p) => ({ p, s: relevance(p, words) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0]?.p;
        if (pick) break;
      }
      if (!pick) throw new Error(`src="photo:${name}": no photo that shows it; use src="object:…" (a 3D object) or art="…" for this one, or plainer English words (latte, croissant, laundry basket)`);
      const credit = `"${pick.title || "Photo"}" by ${pick.creator || "unknown"}, ${String(pick.license ?? "").toUpperCase()} ${pick.license_version ?? ""} (Openverse)`.replace(/\s+/g, " ").trim();
      cache.set(src, { url: await backend.assetPhoto(pick.id), credit });
      credits.push(credit);
    }
  }
  return credits;
}

/** How well a photo's title and tags match the words asked for: the last word (the thing) counts
 *  double; 0 when the thing itself is missing. */
/** One form for singular and plural: bowls → bowl, glasses → glass, berries → berry. */
const stem = (w: string) => (w.endsWith("ies") ? `${w.slice(0, -3)}y` : /(ss|x|ch|sh)es$/.test(w) ? w.slice(0, -2) : w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

const FILLER = new Set(["the", "and", "with", "for", "from", "of", "on", "in", "a", "an", "at", "still", "life", "photo", "close", "up", "top", "view"]);

/** How well a photo shows what was asked: the thing (the last word) and most of the rest must be
 *  in its title or tags as whole words. One shared word was enough before, and a shop got cadets
 *  for "ceramic bowls breakfast table" and a razor blade for "ceramic serving plate" (2026-11-09). */
export function relevance(p: AssetPhoto, words: string[]): number {
  const seen = new Set(`${p.title ?? ""} ${(p.tags ?? []).join(" ")}`.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem));
  const key = words.map((w) => w.toLowerCase()).filter((w) => w.length > 2 && !FILLER.has(w));
  if (!key.length) return 0;
  const has = (w: string) => seen.has(stem(w));
  const thing = key[key.length - 1];
  if (!has(thing)) return 0;
  const hits = key.filter(has).length;
  // The thing alone is not enough when more was asked: at least 60% of the words, and two.
  if (key.length >= 2 && (hits < 2 || hits / key.length < 0.6)) return 0;
  return 2 + hits;
}

/** For tests: forget fetched pictures. */
export const clearAssets = () => cache.clear();
