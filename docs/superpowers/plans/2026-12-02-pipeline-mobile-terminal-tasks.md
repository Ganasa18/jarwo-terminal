# Pipeline mobile: daftar tugas sisi Jarwo Terminal (PC)

Lanjutan dari `2026-12-02-pipeline-mobile.md`. Sisi HP sudah jadi di
`D:\Dev\Orange Pi\jarwo-terminal-mobile` (branch `feature/mobile-monitoring`).
Kontrak lengkapnya ada di `docs/PIPELINE_TERMINAL_INTEGRATION.md` repo mobile.
Daftar ini urutan kerja di PC sampai bisa diuji end-to-end dengan HP.

Aturan yang tidak berubah: engine, gate, agen, dan file tetap di PC. Remote
hanya memanggil fungsi `pipeline::*` / `spec::*` yang sama dengan desktop, dan
setiap aksi dari HP lewat aturan yang sama dengan aksi dari desktop.

---

## Fase A: fondasi (wajib sebelum yang lain)

- [x] **A1. Error remote membawa `request_id`** (`terminal/remote.rs`)
  - Helper `blocking` sekarang membuat `{"type":"error","message":…}` tanpa
    `request_id`. Ubah supaya menerima `request_id` dan selalu menyertakannya.
  - Cek: RPC yang gagal dibalas error dengan `request_id` yang sama, tidak
    timeout di HP. Berlaku juga untuk RPC lama.

- [x] **A2. Event JSON umum ke HP** (`terminal/remote.rs`)
  - Tambah `pub fn pipeline_event(value: Value)` yang mengirim lewat channel
    `EVENTS` seperti `permission_event` (boleh memakai ulang
    `Event::Permission(Value)`, atau ganti namanya jadi `Event::Json`).
  - Cek: frame JSON apa pun yang dikirim lewat fungsi ini sampai ke semua HP
    yang tersambung.

- [x] **A3. `revision` pipeline** (`terminal/pipeline.rs`)
  - Field `revision: u64` (`#[serde(default)]`) di `Pipeline`, naik 1 di
    `edit()` sebelum `save()`.
  - `open()` mengirim `"revision": p.revision`.
  - Cek: tes unit bahwa setiap `edit` menaikkan revision.

- [x] **A4. Kirim event perubahan**
  - `pipeline::changed(root, name)` → selain `flow-changed` ke desktop, panggil
    `remote::pipeline_event({type:"pipeline_changed", root, name, revision})`.
  - `spec.rs` di tempat `spec-changed` di-emit (±259) →
    `pipeline_changed {root, name}`.
  - `spec.rs` di `spec-question` (±289) → `spec_question {root, name, id}`.
  - `spec.rs` di `spec-question-done` (±292), juga saat timeout 30 menit dan
    saat `spec::answer` → `spec_question_done {root, name, id}`. Simpan
    root/name dari pertanyaan sebelum dihapus dari `PENDING`.
  - Cek: agen memanggil `review_kirim`, `kanban_lapor`, `issue_tulis`,
    `tanya_pengguna` → HP menerima event dalam < 1 detik.

## Fase B: baca (capability `pipeline_read_v1`)

- [x] **B1. Modul `terminal/remote_pipeline.rs` + routing**
  - Di `remote::handle`, semua type `pipeline_*` dan `spec_create` /
    `spec_answer` diteruskan ke `remote_pipeline::handle(&request_id, &r)` lewat
    `spawn_blocking`. `root` selalu lewat `project_files::workspace_root`.

- [x] **B2. `pipeline_list {root}`** → `{type, request_id, blueprints, questions}`
  - Per entri `spec::list(root)`: `name, stage, platform, docs, updated_ms`
    (mtime terbaru di folder blueprint), `question` (ada di `PENDING`?), dan
    `pipeline:{prd, alur, ui, cards_total, cards_done, cards_blocked,
    cards_active, votes_in, reviewers, orchestrator_running, issue_running}`
    dari `pipeline.json`. Blueprint tanpa `pipeline.json` → status kosong.
  - `questions`: semua `PENDING[*].question` dengan `root` yang sama, apa
    adanya. Butuh fungsi publik baru, misalnya `spec::pending_in(root)`.

- [x] **B3. `pipeline_open {root, name}`**
  - Isi `pipeline::open` + `revision` + `spec: spec::open(root, name)`.

- [x] **B4. `pipeline_document {root, name, file}`** → `{text}`
  - Pakai `spec::doc`. Hanya nama `.md` tanpa `/`, `\`, `..`.

- [x] **B5. `pipeline_subscribe` / `pipeline_unsubscribe`**
  - Cukup balas `{type, request_id}`, karena event dikirim ke semua HP (A2).

- [x] **B6. `pipeline_ui_manifest {root, name}`**: dua tahap
  - **MVP (cukup untuk E2E):** `{design, version, screens:[{name, path:"",
    width:390, height:844, flows:[]}]}` dari daftar layar desain yang ditautkan
    (`design_name(p)`). HP menampilkan placeholder per layar.
  - **Lengkap:** render tiap layar ke PNG (minta HTML layar ke webview seperti
    `draw_tool` / `kanvas_lihat`, `project_docs::export_design`, lalu
    `design_capture::screenshot`). Simpan di
    `jarwo-export/<desain>-mobile/NN-<layar>.png` dan cache berdasarkan versi
    desain. `path` absolut, bisa dibaca RPC `image` yang sudah ada.
    `flows` = kode alur (`A1`…) bila pemetaannya tersedia.

- [x] **B7. Iklankan `pipeline_read_v1`** di `capabilities` (remote.rs ±228).

## Fase C: idempotensi

- [x] **C1. Penyimpanan `operation_id`** (`remote_pipeline.rs`)
  - `HashMap<String, (Instant, Value)>`, maksimal ±500 entri, umur ≥ 24 jam.
  - Aksi dengan `operation_id` yang sudah ada → kembalikan hasil tersimpan,
    **jangan jalankan ulang**.
  - Simpan hasil sukses (payload open) dan gagal (`message`).
- [x] **C2. `pipeline_action_status {operation_id}`**
  - Balas `{status:"done", …payload}`, `{status:"failed", message}`, atau
    `{status:"unknown"}`.
- [x] **C3. Cek data lama**
  - Untuk `review_decide`, `card_move`, dan `settings_save`: bila
    `expected_revision` ada dan < revision sekarang, tolak dengan "Data berubah
    di PC. Muat ulang lalu coba lagi."
  - `review_decide` juga menolak bila `round` ≠ `review.round`.

## Fase D: interview (capability `spec_v1`)

- [x] **D1. Prompt kickoff pindah ke Rust**
  - Pindahkan `kickoff()` dari `ui/src/terminal/spec-view.ts:432` ke
    `spec::kickoff(name, description, dir, platform)`.
  - Desktop memanggil versi Rust, misalnya `spec_create` mengembalikan
    `kickoff`, atau ada perintah `spec_kickoff`.
  - Cek: alur blueprint baru di desktop tetap sama.
- [x] **D2. Helper sesi untuk agen** (`remote_pipeline.rs`)
  - `session_for(root, params, title)`: bila ada `session`, pastikan sesinya
    hidup dan `cwd`-nya di dalam `root`. Bila ada `agent`, jalankan
    `launch::start(Start{agent, cwd: root, title, …})` seperti `review_start`
    lalu kembalikan id-nya.
- [x] **D3. `spec_create {root, name, description, platform, agent}`**
  - Validasi sama dengan desktop: nama 1–80 karakter `[\p{L}\p{N} _-]`,
    deskripsi ≥ 20, platform salah satu dari web-responsive, web-desktop,
    desktop, mobile.
  - Lalu `session_for` → `spec::create_for_platform` → ketik kickoff ke sesi
    itu → balas payload open.
- [x] **D4. `spec_answer {root, name, id, answer}`**
  - Tolak bila `PENDING[id]` bukan milik `root`/`name`, lalu `spec::answer`.
- [x] **D5. Iklankan `spec_v1`.**

## Fase E: review (capability `pipeline_review_v1`)

- [x] **E1.** `pipeline_review_start {stage, mode, agents, target?}` → `pipeline::review_start`
- [x] **E2.** `pipeline_review_decide {stage, verdict, notes, round}` → `pipeline::review_decide` (+C3)
- [x] **E3.** `pipeline_review_skip {stage:"ui"}` → `pipeline::review_skip`
- [x] **E4.** `pipeline_revise {stage, notes, session|agent}` → `session_for` + `pipeline::revise`
- [x] **E5.** `pipeline_ui_link {target}` → `pipeline::link_design`
- [x] **E6.** `pipeline_design_ui {target, platform, session|agent}` → `session_for` + `pipeline::design_ui`
- [x] **E7.** Iklankan `pipeline_review_v1`.

## Fase F: kendali (capability `pipeline_control_v1`)

- [x] **F1.** `pipeline_issues_start {agent}` → `pipeline::issues_start`
- [x] **F2.** `pipeline_card_add {issue{judul, deskripsi, kriteria, prioritas, tergantung}}` → `pipeline::card_add`
- [x] **F3.** `pipeline_card_move {id, status}` → `pipeline::card_move` (+C3)
- [x] **F4.** `pipeline_orchestrate {run, agent?, parallel?}` → `pipeline::orchestrate`
- [x] **F5.** `pipeline_settings_save {settings}` → `pipeline::settings_save` (+C3)
- [x] **F6.** Iklankan `pipeline_control_v1`.

## Fase G: jejak dan tes PC

- [x] **G1.** Setiap aksi remote mencatat ke log pipeline, misalnya
  `p.log("dari HP: setujui UI")`, supaya pemilik di desktop tahu asalnya.
- [x] **G2.** Tes unit Rust:
  - `operation_id` ganda hanya menjalankan aksi sekali.
  - `round` / `expected_revision` lama ditolak.
  - `pipeline_document` menolak path keluar folder.
  - `spec_answer` dengan id milik root lain ditolak.
  - Error selalu membawa `request_id`.
  - `pipeline_list` untuk blueprint tanpa `pipeline.json`.
- [x] **G3.** `cargo test`, `cargo clippy`, `npm run build` (ui), lalu build
  `scripts\build-windows.ps1`.

---

## Uji end-to-end

### Persiapan
1. Build dan jalankan Jarwo Terminal (PC) hasil fase A–G. Nyalakan Remote HP.
2. **Cek protokol tanpa HP** (read-only, dari repo mobile):
   ```
   fvm dart run tool/pipeline_live_check.dart wss://<pc>.ts.net/ <kode-pairing> [root]
   ```
   Buat kode baru di PC dulu. Target: `ALL PASS`. Script ini memeriksa
   capability, error ber-`request_id`, `pipeline_action_status`, list/open
   setiap blueprint, revision, dokumen, penolakan path keluar folder, manifest
   UI, dan PNG layar. Hapus perangkat `pipeline-check` di PC setelahnya.
3. Build APK dari repo mobile **tanpa** flag demo:
   `flutter build apk --release --flavor prod --target-platform android-arm64`,
   pasang, lalu pasangkan ke PC.
4. Siapkan workspace uji (proyek kecil) yang terdaftar di Jarwo Terminal.

### Skenario (HP di tangan, PC hanya dilihat untuk memastikan)

| # | Di HP | Hasil yang diharapkan |
|---|---|---|
| 1 | Buka app | Tab Beranda tampil (bukan daftar sesi). Status PC tersambung. Tab Pipeline tidak menampilkan "PC belum mendukung". |
| 2 | Pipeline → **Blueprint baru** (nama, deskripsi ≥ 20 karakter, platform, agen) → Mulai interview | Sesi penulis muncul di PC. Blueprint muncul di daftar. Pertanyaan 1 muncul di Beranda dalam < 1 detik setelah agen bertanya. |
| 3 | Jawab beberapa pertanyaan; satu dengan "Lainnya…"; satu dengan "Lewati" | Agen di PC menerima jawaban dan lanjut. DECISIONS.md tercatat. Daftar "Sudah dijawab" bertambah. Desktop menampilkan pertanyaan yang sama sudah terjawab. |
| 4 | Tunggu interview selesai → Ringkasan | Tahap 1 selesai. Review PRD terbuka. PRD.md bisa dibaca di HP. |
| 5 | Review PRD → **Mulai voting AI** (2 agen) | 2 sesi reviewer jalan di PC. Kartu "masih membaca" berganti jadi suara masuk tanpa refresh. |
| 6 | Bila seri: Beranda menampilkan "Review PRD seri" → **Setujui** | Gate Alur terbuka di HP dan desktop. Log pipeline: "dari HP: …". |
| 7 | Review Alur → **Minta revisi** dengan catatan → kirim ke "Sesi baru · <agen>" | Keputusan revisi tersimpan. Sesi baru di PC menerima prompt revisi berisi temuan + catatan. Banner: "Dikirim ke agen …". |
| 8 | Setelah agen revisi: Voting lagi atau Setujui Alur | Review UI terbuka. |
| 9 | Review UI → **Minta agen buat desain** → lalu **Ganti desain** ke desain itu | Agen mendesain di kanvas PC. Galeri layar tampil di HP (placeholder pada MVP, PNG setelah B6 lengkap). |
| 10 | **Setujui UI** (atau **Lewati review UI** di proyek tanpa layar) | Tahap Issue Generator terbuka. |
| 11 | **Buat issue** (pilih agen) | Sesi generator jalan. Tugas muncul di Tugas setelah agen memanggil `issue_tulis`. |
| 12 | Tugas → buka tugas yang dependensinya belum selesai → Pindahkan ke Dikerjakan | Opsi terkunci dengan alasan. Bila dipaksa lewat PC, PC menolak dengan pesan yang sama. |
| 13 | **Tambah tugas** (P1, bergantung pada satu tugas) | Kartu ISS-xxx baru di Backlog, di HP dan desktop. |
| 14 | **Jalankan orchestrator** (agen, 2 paralel) | Sesi pengerja jalan di PC. Kartu jadi "Dikerjakan agen" (terkunci). "Buka sesi" membuka sesinya. |
| 15 | **Hentikan penjadwalan** | Orchestrator berhenti. Sesi yang sedang jalan tetap selesai. |
| 16 | Pengaturan agen → ubah reviewer, Simpan | Desktop menampilkan pengaturan baru. Pilih 1 reviewer saja → tombol Simpan nonaktif dengan alasan. |
| 17 | Ubah sesuatu di **desktop** (setujui/pindah kartu) saat layar yang sama terbuka di HP | HP berubah sendiri dalam < 1 detik. |
| 18 | Tekan Setujui, lalu langsung matikan data/Wi-Fi HP | Muncul "Hasil belum diketahui". Setelah tersambung lagi, catatan itu hilang dan status sesuai PC, tanpa dobel. |
| 19 | Matikan Remote HP di PC | Banner "PC terputus". Data terakhir tetap tampil, semua tombol aksi nonaktif. Nyalakan lagi → pulih. |
| 20 | Dua HP/desktop menyetujui review yang sama hampir bersamaan | Satu berhasil, satu ditolak "Data berubah di PC…" lalu memuat ulang. |

### Kriteria selesai
- `pipeline_live_check` → `ALL PASS`.
- Skenario 1–20 lolos di HP sungguhan lewat Tailscale.
- Tes Rust (G2) hijau, tes mobile (`flutter test`) tidak ada regresi.

---

## Status implementasi PC (2026-12-02)

Fase A–G sudah dikerjakan; uji end-to-end dengan HP belum. Catatan yang
perlu diketahui sisi HP:

- **Modul:** `terminal/remote_pipeline.rs`. Request Pipeline dijawab dari
  task terpisah (`late` channel di `remote::connection`), jadi galeri UI
  yang lambat tidak menahan output sesi dan event di koneksi itu.
- **`operation_id` wajib** untuk semua aksi; tanpa itu PC menolak. Hasil
  disimpan di memori: setelah Jarwo Terminal di-restart,
  `pipeline_action_status` menjawab `unknown`.
- **`revision`** disimpan di `pipeline.json`, mulai dari 1 (juga untuk
  blueprint tanpa file itu), naik di setiap simpan, termasuk tick
  orchestrator. Pengecekan `expected_revision` dan `round` terjadi di
  dalam kunci yang sama dengan perubahannya (`pipeline::guarded`), jadi dua
  perangkat yang memutuskan bersamaan tidak bisa sama-sama lolos.
- **Log:** aksi dari HP tercatat di log orchestrator sebagai `dari HP: …`.
  Aksi `spec_*` hanya tercatat di log aplikasi (tracing), karena blueprint
  baru belum punya pipeline.
- **Sesi agen baru** (`agent`) menerima prompt saat diluncurkan, sama
  seperti reviewer; `session` mengetik ke sesi yang berjalan di workspace.
  `spec_create` dengan `agent` membuat blueprint dulu dengan id sesi yang
  sudah ditentukan; bila agen gagal jalan, `spec.json` dihapus lagi.
- **Galeri UI (B6 lengkap):** tiap layar digambar jendela seperti
  `kanvas_lihat`, lalu disimpan sebagai
  `jarwo-export/<desain>-mobile/NN-<layar>.png`. Cache memakai hash isi
  desain (`.version`), bukan waktu file, karena menggambar menyimpan ulang
  desain. Satu panggilan menggambar paling lama ±40 detik; sisanya digambar
  pada panggilan berikut. Bila jendela tidak menjawab, `path` kosong dan HP
  menampilkan placeholder. `flows` = kode `A1`… yang disebut di nama layar
  dan ada di USER_FLOW.md; tanpa itu `[]`.
- **D1:** `spec::kickoff` di Rust; `spec_create` desktop mengembalikan
  `kickoff`, dan `kickoff()` di `spec-view.ts` sudah dihapus.
