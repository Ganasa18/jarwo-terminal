// What a plugin may do, in words, for the page that asks the owner.
import type { PluginItem } from "../api";

interface Words {
  title: string;
  text: string;
}

const WORDS: Record<string, Words> = {
  "workspace:read": { title: "Melihat workspace yang dibuka", text: "Nama, branch dan sesi di dalamnya" },
  "workspace:write": { title: "Membuka workspace dan file", text: "Berpindah workspace, membuka file dan menu Jarwo" },
  "workspace:create": { title: "Membuat workspace baru", text: "Sebagai worktree Git dari proyekmu" },
  "agent:read": { title: "Melihat status agen", text: "Siapa yang sedang bekerja, menunggu atau selesai" },
  "agent:launch": { title: "Menjalankan agen", text: "Membuka sesi agen baru, memakai kuota akunmu" },
  "terminal:send": { title: "Mengetik ke terminal dan agen", text: "Termasuk menjalankan perintah di terminal" },
  "terminal:read": { title: "Membaca isi terminal", text: "Teks yang tampil di sesi mana pun" },
  "notifications:show": { title: "Menampilkan notifikasi", text: "Pesan singkat di jendela Jarwo" },
  "storage:own": { title: "Menyimpan datanya sendiri", text: "Hanya untuk plugin ini" },
  "secrets:own": { title: "Menyimpan kunci rahasia", text: "Terenkripsi, hanya untuk plugin ini" },
  "settings:own": { title: "Punya setelan sendiri", text: "Bisa kamu ubah di halaman plugin" },
  "history:read": { title: "Melihat daftar sesi lama", text: "Judul, agen dan waktunya" },
};

/** Kinds that only change how the window looks: nothing to allow. */
const QUIET = ["themes", "terminalThemes", "iconThemes", "syntaxes", "fonts", "languagePacks", "vmRecipes"];

/** The owner has to allow it before it can work. */
export function mustAsk(p: Pick<PluginItem, "kinds" | "capabilities" | "runs_code">): boolean {
  return p.runs_code || p.capabilities.length > 0 || p.kinds.some((k) => !QUIET.includes(k));
}

const ICONS: Record<string, string> = {
  "workspace:read": "folder", "workspace:write": "folder", "workspace:create": "branch", "agent:read": "agent", "agent:launch": "play", "terminal:send": "terminal", "terminal:read": "terminal",
  "notifications:show": "bell", "storage:own": "database", "secrets:own": "settings", "settings:own": "settings", "history:read": "file-text",
};

/** Its permissions in words, each once; one Jarwo does not know by its own name. */
export function permissions(capabilities: readonly string[]): (Words & { icon: string; known: boolean })[] {
  return [...new Set(capabilities)].map((c) =>
    Object.hasOwn(WORDS, c) ? { ...WORDS[c], icon: ICONS[c], known: true } : { title: c, text: "Jarwo belum punya ini, jadi tidak jalan", icon: "info", known: false });
}

const LOOK: Words = { title: "Tema", text: "Warna jendela dan kode" };
const BRINGS: Record<string, Words> = {
  themes: LOOK,
  terminalThemes: LOOK,
  iconThemes: { title: "Ikon file", text: "Di daftar file Kode" },
  syntaxes: { title: "Bahasa kode", text: "Pewarnaan kode di Kode" },
  panels: { title: "Halaman sendiri", text: "Ikon baru di menu kiri" },
  customEditors: { title: "Editor file", text: "Membuka jenis file tertentu di Kode" },
  newFiles: { title: "File baru", text: "Pilihan saat membuat file di Kode" },
  commands: { title: "Perintah", text: "Dibuka dengan Ctrl+Shift+P" },
  keybindings: { title: "Pintasan", text: "Tombol cepat untuk perintahnya" },
  mcpServers: { title: "Alat untuk agen", text: "Kamu pilih agen mana yang memakainya" },
  statusBarItems: { title: "Status bar", text: "Info di baris bawah jendela" },
  events: { title: "Reaksi otomatis", text: "Jalan saat agen atau workspace berubah" },
  hooks: { title: "Pemeriksa", text: "Bisa mengubah atau menahan yang kamu kirim dan simpan" },
  settings: { title: "Setelan", text: "Diisi di halaman plugin" },
};

/** What it adds, in words. */
export function additions(kinds: readonly string[]): Words[] {
  return [...new Set(kinds.filter((k) => Object.hasOwn(BRINGS, k)).map((k) => BRINGS[k]))];
}
