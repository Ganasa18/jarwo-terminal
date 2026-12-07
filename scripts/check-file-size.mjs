// Fails when a source file is longer than the limit (docs/refactor/PROGRESS.md §3.3).
// Usage: node scripts/check-file-size.mjs [--max 800]
// Checks tracked and untracked (not ignored) .rs .ts .css .mjs .py files; .json data is exempt.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const at = process.argv.indexOf("--max");
const max = at > 0 ? Number(process.argv[at + 1]) : 800;
const root = resolve(import.meta.dirname, "..");
const files = execSync("git ls-files --cached --others --exclude-standard", { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.(rs|ts|css|mjs|py)$/.test(f) && !f.startsWith("design/"));

const over = [];
for (const file of files) {
  let text;
  try {
    text = readFileSync(resolve(root, file), "utf8");
  } catch {
    continue; // deleted in the working tree
  }
  const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  if (lines > max) over.push([lines, file]);
}

over.sort((a, b) => b[0] - a[0]);
for (const [lines, file] of over) console.log(`${String(lines).padStart(6)}  ${file}`);
if (over.length) {
  console.error(`\n${over.length} file(s) over ${max} lines.`);
  process.exit(1);
}
console.log(`OK: ${files.length} files, none over ${max} lines.`);
