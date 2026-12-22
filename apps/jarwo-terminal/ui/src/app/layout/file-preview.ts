export function relativePreviewPath(root: string, full: string): string | null {
  const clean = (path: string) => path.replace(/^\\\\\?\\/, "").replaceAll("\\", "/");
  const prefix = clean(root).replace(/\/+$/, "") + "/";
  const path = clean(full);
  const windows = /^(?:[a-z]:|\/\/)/i.test(prefix);
  if (!root || !(windows ? path.toLowerCase().startsWith(prefix.toLowerCase()) : path.startsWith(prefix))) return null;
  const relative = path.slice(prefix.length).replace(/^\.\//, "");
  return relative && !relative.split("/").includes("..") ? relative : null;
}
