// 3D objects for designs: Microsoft Fluent Emoji 3D (MIT, Copyright (c) Microsoft Corporation,
// https://github.com/microsoft/fluentui-emoji), pinned to one commit. Names → their file in the
// repo's assets folder; the picture is fetched by the backend (domains/design/assets.rs) when a design uses
// <Image object="pizza"/>, kept in a cache, and placed as a data URL.
// Generated from the repo tree at the commit below; do not edit by hand.

import objects from "./objects.json";

export const OBJECTS_COMMIT = "1ffb34c752ecf5d402f04cfb4b392c77f57c54bc";

/** Words people use for objects named otherwise in the set. */
const SYNONYMS: Record<string, string> = {
  coffee: "hot beverage", tea: "teacup without handle", latte: "hot beverage", cappuccino: "hot beverage", espresso: "hot beverage",
  burger: "hamburger", fries: "french fries", soda: "cup with straw", juice: "beverage box", noodles: "steaming bowl", ramen: "steaming bowl",
  rice: "cooked rice", cake: "shortcake", donut: "doughnut", icecream: "soft ice cream", "ice cream": "soft ice cream", chicken: "poultry leg",
  money: "money bag", wallet: "purse", card: "credit card", phone: "mobile phone", laptop: "laptop", calendar: "calendar", clock: "alarm clock",
  run: "person running", running: "running shoe", shoe: "running shoe", bike: "bicycle", car: "automobile", delivery: "motor scooter",
  courier: "motor scooter", house: "house", home: "house with garden", school: "school", book: "books", gift: "wrapped gift", trophy: "trophy",
  star: "star", fire: "fire", heart: "red heart", map: "world map", location: "round pushpin", pin: "round pushpin", bell: "bell", lock: "locked",
  shirt: "t-shirt", bag: "shopping bags", cart: "shopping cart", plant: "potted plant", sun: "sun", moon: "crescent moon", sword: "crossed swords",
  shield: "shield", potion: "test tube", gem: "gem stone", crown: "crown", scroll: "scroll", laundry: "basket", soap: "soap", washer: "basket",
};

export const OBJECTS: Record<string, string> = objects;

/** The object for a name: exact, a synonym, then the first that holds every word. */
export function findObject(name: string): string | null {
  const n = name.trim().toLowerCase().replace(/_/g, " ");
  if (OBJECTS[n]) return n;
  const syn = SYNONYMS[n];
  if (syn && OBJECTS[syn]) return syn;
  const words = n.split(/\s+/).filter(Boolean);
  const hit = Object.keys(OBJECTS).find((k) => words.every((w) => k.includes(w)));
  return hit ?? null;
}

/** Close names, for an error that helps. */
export function objectsLike(name: string, max = 8): string[] {
  const words = name.toLowerCase().split(/[\s_-]+/).filter((w) => w.length > 2);
  return Object.keys(OBJECTS).filter((k) => words.some((w) => k.includes(w))).slice(0, max);
}
