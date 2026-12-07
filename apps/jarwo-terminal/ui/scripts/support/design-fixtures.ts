// Shared fixtures of the design tests: a component, tokens and a screen that
// use it, and a runner for exported React code.
import assert from "node:assert/strict";
import ts from "typescript";
import { emptyDoc, type DrawDoc } from "../../src/domains/design/model/document.ts";
import { applyOps, type Op } from "../../src/domains/design/model/ops.ts";

export const KARTU: Op = {
  op: "component",
  name: "Kartu pesanan",
  markup: `<Col name="Kartu" w="fill" gap="4" pad="10" radius="8" fill="$surface" shadow="0 1 3 0 #0000001f">
    <Text name="Judul" size="14" weight="600" color="$text">Judul</Text>
    <Text name="Harga" size="12" color="$muted">Rp 0</Text>
    <Text name="Status" size="11" color="#1f7a50">Dikirim</Text>
  </Col>`,
  properties: [
    { name: "Judul", type: "text", layer: "Judul", default: "Judul" },
    { name: "Tampilkan harga", type: "bool", layer: "Harga", default: true },
    { name: "Status", type: "variant", default: "Dikirim", variants: { Dikirim: {}, Dikemas: { Status: { text: "Dikemas", color: "#946812" } } } },
  ],
};
export const TOKENS: Op = { op: "tokens", tokens: { surface: ["#ffffff", "#1c1c22"], text: ["#1d1f27", "#ededf2"], muted: "#6b6f7c" } };
export const BERANDA: Op = {
  op: "screen",
  name: "Beranda",
  markup: `<Col gap="8" pad="12" fill="#f4f5f8">
    <Text size="20" weight="700">Pesanan</Text>
    <KartuPesanan judul="Sepatu lari"/>
    <KartuPesanan judul="Tas kerja" status="Dikemas" tampilkan harga="false"/>
  </Col>`,
};
export const built = (extra: Op[] = []) => applyOps(emptyDoc(), [TOKENS, KARTU, { ...BERANDA, markup: BERANDA.markup!.replace('tampilkan harga="false"', 'tampilkan_harga="x"').replace(' tampilkan_harga="x"', "") }, ...extra]);
export const kartu = (doc: DrawDoc, i = 0) => doc.screens[0].children!.filter((n) => n.type === "instance")[i];

export const transpile = (file: { path: string; content: string }) => {
  const out = ts.transpileModule(file.content, { fileName: file.path, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
  assert.deepEqual(out.diagnostics!.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")), [], `${file.path}:\n${file.content}`);
  return out.outputText;
};

/** Runs what was exported with a small stand-in for React, classes kept as they are. */
export function renderExport(files: { path: string; content: string }[], entry: string, name: string): string {
  const cache = new Map<string, Record<string, unknown>>();
  const load = (path: string): Record<string, unknown> => {
    if (cache.has(path)) return cache.get(path)!;
    const exports: Record<string, unknown> = {};
    cache.set(path, exports);
    const file = files.find((f) => f.path === path);
    assert.ok(file, `missing file ${path}`);
    const React = { createElement: (tag: unknown, props: Record<string, unknown> | null, ...kids: unknown[]) => (typeof tag === "function" ? tag({ ...props, children: kids }) : `<${tag}${Object.entries(props ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${typeof v === "object" ? JSON.stringify(v) : v}"`).join("")}>${kids.flat().filter((k) => k !== false && k != null).join("")}</${tag}>`) };
    const require = (spec: string) => {
      if (spec.endsWith(".module.css")) {
        const dir = path.split("/").slice(0, -1).join("/");
        assert.ok(files.some((f) => f.path === `${dir}/${spec.slice(2)}`), `missing ${spec}`);
        return { default: new Proxy({}, { get: (_t, k) => String(k) }) };
      }
      const dir = path.split("/").slice(0, -1);
      for (const part of spec.split("/")) if (part === "..") dir.pop(); else if (part !== ".") dir.push(part);
      return load(`${dir.join("/")}.tsx`);
    };
    new Function("exports", "require", "React", transpile(file!))(exports, require, React);
    return exports;
  };
  return (load(entry)[name] as (p: object) => string)({});
}
