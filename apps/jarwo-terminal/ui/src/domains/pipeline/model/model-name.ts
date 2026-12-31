// A model as people call it: "claude-opus-5-6" is Opus 5.6, "gpt-6.2-sol" is
// GPT-6.2 Sol, "deepseek/deepseek-v4-flash" is Deepseek V4 Flash.

export function modelName(id: string): string {
  const last = (id.split("/").pop() ?? "").trim().replace(/\[[^\]]*\]$/, "").replace(/^claude-/i, "").replace(/-\d{8}$/, "");
  if (!last) return "";
  const words = last.split(/[-_ ]+/).filter(Boolean);
  const out: string[] = [];
  for (const word of words) {
    const before = out.at(-1);
    // "5", "6" is version 5.6.
    if (before && /^\d{1,2}$/.test(word) && /^\d{1,2}$/.test(before)) out[out.length - 1] = `${before}.${word}`;
    else if (before === "GPT") out[out.length - 1] = `GPT-${word}`;
    else out.push(/^gpt$/i.test(word) ? "GPT" : word[0].toUpperCase() + word.slice(1));
  }
  return out.join(" ");
}
