// English for Setelan (domains/settings/components/settings-page): its side
// list, Gaya desain and what the backend says when a look cannot be saved
// (domains/settings/design_styles.rs), and Spec's style question
// (domains/spec/components/spec-page/parts/style-question.ts).
export const EN_SETTINGS: Record<string, string> = {
  // The page and its side list
  "Bahasa": "Language",
  "Agen & model": "Agents & models",
  "Integrasi": "Integrations",
  "MCP & hook": "MCP & hooks",
  "Gaya desain": "Design styles",
  "Cari setelan…": "Search settings…",
  "Cari setelan": "Search settings",
  "Tidak ada setelan yang cocok.": "No settings match.",
  "Setelan per workspace (agen eksekutor, Model per tugas, QA) ada di halaman Orkestrasi.": "Per-workspace settings (executor agents, Model per task, QA) are on the Orchestration page.",
  "Bahasa antarmuka dan bahasa instruksi ke agen": "Interface language and the language agents are instructed in",
  "Daftar gaya yang dipakai agen desain dan interview Spec": "The looks the design agent and the Spec interview use",
  "Memuat gaya desain…": "Loading design styles…",
  "gaya": "styles",
  "{0} gaya": "{0} styles",

  // Gaya desain: the rules
  "Saat interview Spec": "During the Spec interview",
  "Agen memutuskan gaya dari hasil analisis": "The agent decides the style from its analysis",
  "Di tengah interview, agen memilih gaya dari daftar ini yang paling cocok dengan produknya dan menunjukkannya sebagai satu pertanyaan. Kamu cukup setuju, atau ganti kalau tidak suka.": "Midway through the interview, the agent picks the look from this list that best suits the product and shows it as one question. Just agree, or change it if you don't like it.",
  "Agen memutuskan gaya": "The agent decides the style",
  "Campur maksimal": "Mix at most",
  "Campur maksimal: kurangi": "Mix at most: fewer",
  "Campur maksimal: tambah": "Mix at most: more",
  "Gaya pertama jadi gaya utama (warna, font, bentuk); gaya lain menambah cirinya.": "The first look is the main one (colours, fonts, shapes); the others add their traits.",

  // Gaya desain: the list
  "Daftar gaya": "Style list",
  "{0} bawaan · {1} buatanku": "{0} default · {1} mine",
  "Cari gaya, mis. dark, retro, kertas…": "Search styles, e.g. dark, retro, paper…",
  "Cari gaya": "Search styles",
  "Saring gaya": "Filter styles",
  "Buatanku": "Mine",
  "buatanku": "mine",
  "Disembunyikan": "Hidden",
  "disembunyikan": "hidden",
  "diubah": "changed",
  "{0} dari {1} · gulir untuk lebih": "{0} of {1} · scroll for more",
  "+ Gaya baru": "+ New style",

  // Gaya desain: one look
  "Boleh dipilih agen": "Agents may pick it",
  "+ {0} · arah": "+ {0} · direction",
  "Nama gaya": "Style name",
  "Kata lain": "Other words",
  "Kata yang bisa kamu ketik saat mengganti gaya atau ke agen desain, mis. \"bikin yang wabisabi\".": "Words you can type when changing the style, or to the design agent, e.g. \"make it wabisabi\".",
  "+ kata": "+ word",
  "Mulai dari arah": "Start from direction",
  "Token warna dan font awal; ciri tampilan di bawah lalu mengubahnya.": "The starting colour tokens and fonts; the look below then changes them.",
  "Ciri tampilan": "Look",
  "Dibaca agen, dalam bahasa Inggris. Tulis yang membuat gaya ini terlihat begitu, bukan sifat umum.": "Read by agents, in English. Write what makes this look the way it does, not general qualities.",
  "Cocok untuk": "Suits",
  "+ produk": "+ product",
  "Jenis produk (mis. finance, food, productivity); dibaca agen saat memutuskan gaya sebuah blueprint.": "Kinds of product (e.g. finance, food, productivity); agents read them when deciding a blueprint's style.",
  "Gaya bawaan bisa diubah; perubahanmu disimpan terpisah.": "A default look can be changed; your changes are kept separately.",
  "Kembalikan bawaan": "Restore default",
  "Gaya buatanmu.": "Your own style.",
  "Tersimpan setelah ciri tampilannya ditulis.": "Saved once its look is written.",
  "Hapus gaya": "Delete style",
  "Hapus gaya {0}?": "Delete style {0}?",
  "Hapus {0}": "Remove {0}",

  // What the backend says when the looks cannot be saved
  "Nama gaya \"{0}\": 1–40 karakter, ada huruf atau angka.": "Style name \"{0}\": 1–40 characters, with a letter or a digit.",
  "{0}: pilih arah awal.": "{0}: pick a starting direction.",
  "{0}: tulis ciri tampilannya (paling sedikit 10 karakter).": "{0}: describe its look (at least 10 characters).",
  "Nama gaya {0} dipakai dua kali.": "The style name {0} is used twice.",
  "Maksimal {0} gaya buatan sendiri.": "At most {0} styles of your own.",

  // Spec: the style the agent decided
  "utama": "main",
  "Diputuskan {0} dari deskripsi dan jawabanmu. Dicatat di PRD.md dan DECISIONS.md.": "Decided by {0} from your description and answers. Recorded in PRD.md and DECISIONS.md.",
  "Ganti gaya": "Change style",
  "Pakai ini": "Use this",
  "Ganti gaya desain": "Change the design style",
  "{0} / {1} dipilih · yang pertama jadi utama": "{0} / {1} chosen · the first is the main one",
  "Saran {0}: {1}.": "{0} suggests: {1}.",
  "Kembali ke saran": "Back to the suggestion",
  "Pakai gaya ini": "Use these styles",
};
