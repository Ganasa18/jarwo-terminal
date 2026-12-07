// How long ago, in words for the owner (Indonesian, translated by i18n).

/** "baru", "5m", "2j", "3h": short, for tight rows. */
export function ago(ms: number): string {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (min < 1) return "baru";
  if (min < 60) return `${min}m`;
  if (min < 48 * 60) return `${Math.round(min / 60)}j`;
  return `${Math.round(min / 1440)}h`;
}

/** "baru saja", "5 menit lalu", "kemarin": in full, for cards ("" without a time). */
export function timeAgo(ms: number): string {
  if (!ms) return "";
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} menit lalu`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} jam lalu`;
  const d = Math.round(h / 24);
  return d === 1 ? "kemarin" : `${d} hari lalu`;
}
