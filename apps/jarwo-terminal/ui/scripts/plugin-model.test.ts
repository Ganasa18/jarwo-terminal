import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginIcons, PluginItem, PluginSyntax, PluginTheme } from "../src/domains/plugin/api.ts";
import { fileIcon } from "../src/domains/plugin/model/icons.ts";
import { countSupport, filterPlugins, reasons } from "../src/domains/plugin/model/listing.ts";
import { syntaxFor } from "../src/domains/plugin/model/syntax.ts";
import { codeRules, contrast, hex, themeVars } from "../src/domains/plugin/model/theme.ts";

const theme = (tokens: Record<string, string>, terminal: Record<string, string> = {}): PluginTheme => ({ name: "x", base: "dark", app: { tokens }, terminal: { terminal } });

test("a theme's tokens become the window's colours", () => {
  const v = themeVars(theme({ "--background": "#1a1b26", "--foreground": "#a9b1d6", "--sidebar": "#16161e", "--card": "#16161e", "--primary": "#385191", "--primary-foreground": "#fff" }, { background: "#16161e", foreground: "#787c99", red: "#f7768e", cursor: "url(x)" }));
  assert.equal(v["--surface"], "#1a1b26");
  assert.equal(v["--side"], "#16161e");
  // A card the same as the side list would not be seen on it.
  assert.ok(contrast(v["--card"], v["--side"]) > 1.06);
  assert.equal(v["--xterm-red"], "#f7768e");
  assert.equal(v["--xterm-cursor"], "#787c99");
});

test("a theme that cannot be read leaves the window alone", () => {
  assert.deepEqual(themeVars(theme({ "--background": "#333333", "--foreground": "#444444" })), {});
  assert.deepEqual(themeVars(theme({ "--background": "red; x: y", "--foreground": "#fff" })), {});
  assert.ok(contrast(themeVars(theme({ "--background": "#000", "--foreground": "#fff", "--muted-foreground": "#111111" }))["--text-muted"], "#000000") > 4.5);
  assert.equal(hex("#ABC"), "#aabbcc");
  assert.equal(hex("#12345"), "");
});

test("code colours become Monaco's rules, unreadable and nested ones left out", () => {
  const rules = codeRules({ tokenColors: [
    { scope: "comment, string", settings: { foreground: "#8f84ad", fontStyle: "italic" } },
    { scope: ["source.js keyword", "constant.numeric"], settings: { foreground: "#ffb86c" } },
    { scope: "invalid", settings: { foreground: "#1b1430" } },
  ] }, "#1b1430");
  assert.deepEqual(rules.map((r) => r.token), ["comment", "string", "constant.numeric", "number"]);
  assert.deepEqual(rules[0], { token: "comment", foreground: "8f84ad", fontStyle: "italic" });
});

test("an icon is picked by name, then the longest extension, then the generic one", () => {
  const icons: PluginIcons = {
    map: { icons: { file: "f", folder: "d", "folder-open": "o" }, fileNames: { "README.md": "r" }, fileExtensions: { ts: "t", "d.ts": "dt" }, folderNames: { src: "s" } },
    files: { f: "<svg id='f'/>", r: "<svg id='r'/>", t: "<svg id='t'/>", dt: "<svg id='dt'/>", d: "<svg id='d'/>", o: "<svg id='o'/>", s: "<svg id='s'/>" },
  };
  const id = (...a: [string, boolean?, boolean?]) => /id='(\w+)'/.exec(decodeURIComponent(fileIcon(icons, ...a)))?.[1];
  assert.deepEqual([id("readme.md"), id("a.test.d.ts"), id("a.ts"), id("x"), id("src", true), id("lib", true, true)], ["r", "dt", "t", "f", "s", "o"]);
  assert.equal(fileIcon(null, "a"), "");
});

test("a plugin language takes its files, not the ones the editor understands itself", () => {
  const s = (id: string, extensions: string[], filenames: string[] = []): PluginSyntax => ({ id, plugin: "p", title: id, scope: id, grammar: {}, configuration: null, extensions, filenames });
  const list = [s("a", [".x", ".ts"]), s("b", [".y.x"], ["jenkinsfile"])];
  assert.equal(syntaxFor(list, "src/f.x")?.id, "a");
  assert.equal(syntaxFor(list, "src/f.y.x")?.id, "b");
  assert.equal(syntaxFor(list, "Jenkinsfile")?.id, "b");
  assert.equal(syntaxFor(list, "f.ts"), undefined);
  assert.equal(syntaxFor(list, ".x"), undefined);
});

test("the Orca list is filtered, counted and explained", () => {
  const p = (id: string, support: PluginItem["support"], kinds: string[], missing: string[], origin: PluginItem["origin"] = "orca"): PluginItem => ({ id, name: id, description: "", version: "1", origin, source: "", kinds, capabilities: [], runs_code: false, missing, support, cover: false });
  const list = [p("a", "ok", ["themes"], []), p("b", "no", ["fonts"], ["fonts"], "community"), p("c", "no", ["fonts"], ["fonts"]), p("d", "no", ["vmRecipes"], ["vmRecipes"])];
  assert.deepEqual(countSupport(list), { ok: 1, part: 0, no: 3 });
  assert.deepEqual(filterPlugins(list, { support: "no", kind: "", origin: "community", query: "" }).map((x) => x.id), ["b"]);
  assert.deepEqual(filterPlugins(list, { support: "all", kind: "Tema", origin: "all", query: "A" }).map((x) => x.id), ["a"]);
  assert.deepEqual(reasons(list).map((r) => [r.title, r.count]), [["Huruf", 2], ["Mesin virtual Orca", 1]]);
});
