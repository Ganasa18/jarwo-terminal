// English for splitting the panes (app/layout/panes/parts: drag, resize,
// snap-layouts): the snap preview while a session is dragged, the borders,
// Snap Layouts and the sides that wait for a session (Snap Assist).
const ACROSS: Record<string, string> = { kiri: "left", kanan: "right", tengah: "middle" };
const DOWN: Record<string, string> = { atas: "top", bawah: "bottom" };

/** "Pilih sesi untuk sisi kanan atas" for every side a layout can leave waiting. */
function sides(): Record<string, string> {
  const out: Record<string, string> = { "Pilih sesi untuk sisi ini": "Pick a session for this side" };
  const names: [string, string][] = [
    ...Object.entries(ACROSS),
    ...Object.entries(DOWN),
    ...Object.entries(ACROSS).flatMap(([a, ea]) => Object.entries(DOWN).map(([d, ed]): [string, string] => [`${a} ${d}`, `${ed} ${ea}`])),
  ];
  for (const [id, en] of names) out[`Pilih sesi untuk sisi ${id}`] = `Pick a session for the ${en} side`;
  return out;
}

export const EN_SPLIT: Record<string, string> = {
  "Bagi ke kiri": "Split left",
  "Bagi ke kanan": "Split right",
  "Bagi ke bawah": "Split down",
  "Jadikan tab di pane ini": "Make it a tab in this pane",
  "Taruh di sisi ini": "Put it on this side",
  "Tepi pane: bagi": "Pane edge: split",
  "Tengah: jadi tab": "Middle: tab",
  "Shift: tata letak": "Shift: layouts",
  "Esc: batal": "Esc: cancel",
  "Tata letak": "Layouts",
  "pilih tempat untuk {0}": "choose where {0} goes",
  "Sisi yang kosong menawarkan sesi yang sedang terbuka. Tahan Shift saat menyeret tab untuk pilihan ini juga.": "Empty sides offer the open sessions. Hold Shift while dragging a tab to get these too.",
  ...sides(),
  "{0} sisi kosong": "{0} empty sides",
  "1 sisi kosong": "1 empty side",
  "Tidak ada sesi lain yang terbuka.": "No other open sessions.",
  "Sesi baru di sini": "New session here",
  "Biarkan kosong": "Leave empty",
  "Esc: semua sisi kosong dilipat": "Esc: fold every empty side",
  "klik dua kali = sama rata": "double-click = even",
  "Seret untuk ubah lebar · klik dua kali = sama rata": "Drag to resize · double-click = even",
  "Seret untuk ubah tinggi · klik dua kali = sama rata": "Drag to resize · double-click = even",
  "Seret untuk memindah pane ini": "Drag to move this pane",
};
