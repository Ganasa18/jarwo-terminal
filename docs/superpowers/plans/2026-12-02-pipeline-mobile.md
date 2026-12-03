# Pipeline Mobile — catatan rancangan dan rencana implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Dokumen ini masih usulan. Tampilkan mockup dari kanvas kepada pemilik dan tunggu persetujuan sebelum mengubah UI aplikasi.

**Goal:** Pemilik dapat memantau blueprint, meninjau PRD/alur/UI, memberi keputusan, mengirim revisi, mengelola tugas dan mengendalikan orchestrator melalui Jarwo Terminal Mobile.

**Architecture:** Flutter menjadi klien bagi Pipeline yang berjalan di Jarwo Terminal PC melalui WebSocket berpasangan yang sudah tersedia. Rust tetap menyimpan status dan menegakkan aturan review, dependensi, penugasan dan eksekusi agen. Tambahkan adapter remote yang terbatas serta state Pipeline tersendiri di mobile.

**Tech Stack:** Rust/Tauri pada PC, protokol JSON melalui WebSocket/Tailscale, Flutter/Dart dengan Bloc/Cubit, renderer Markdown dan penampil gambar existing. Tidak diperlukan framework atau layanan baru untuk fungsi utama.

**Tanggal:** 2 Desember 2026.

**Status:** Catatan dan usulan untuk implementasi berikutnya. Belum ada persetujuan mockup atau implementasi Pipeline mobile pada pekerjaan ini. Tidak ada source aplikasi yang diubah untuk membuat dokumen ini.

## 1. Rekomendasi dan pilihan cakupan

| Pendekatan | Manfaat | Konsekuensi |
| --- | --- | --- |
| Pantau saja | Cepat menyediakan status, daftar tugas dan tautan sesi | Keputusan review serta kendali tetap memerlukan PC |
| Pantau, review dan kendali secara bertahap — disarankan | Alur utama selesai dari HP, dengan pengujian per tahap | Memerlukan adapter remote dan penanganan hasil tindakan yang pasti |
| Seluruh kemampuan desktop sekaligus | Fitur tersedia dalam satu rilis besar | Permukaan UI, protokol dan pengujian jauh lebih besar |

Pilih pendekatan kedua. Paket pertama yang berguna mencakup daftar blueprint, ringkasan, bahan review dan Kanban yang dapat dibaca. Tambahkan keputusan/revisi, lalu tindakan eksekusi. Rilis lengkap tetap mencakup keenam bagian desktop.

## 2. Temuan dari source yang sudah ada

### PC

- `apps/jarwo-terminal/src/terminal/pipeline.rs` menyediakan review PRD, alur, UI, pengaitan/pembuatan desain, revisi ke sesi, issue generator, Kanban, pengaturan agen dan orchestrator.
- Data disimpan di workspace pada `docs/spec/<blueprint>/pipeline.json`, bersama dokumen blueprint.
- `pipeline::open` sudah mengembalikan Pipeline, `gates`, kartu siap dikerjakan, diagram, desain, target platform, kebutuhan layar dan status issue generator.
- Perubahan Pipeline mengirim event Tauri `flow-changed` untuk jendela desktop. Event tersebut belum diteruskan sebagai event Pipeline ke HP.
- Operasi desktop berada pada cabang `flow_*` di `commands.rs`. Operasi ini sudah memakai pemeriksaan root workspace melalui `project_files::workspace_root`.
- `remote.rs` sudah menyediakan autentikasi perangkat, daftar workspace, sesi, transcript, dokumen review Git, gambar dan galeri desain. Capability serta operasi Pipeline belum ada.
- `remote_review.rs` menangani review berkas/Git suatu sesi. Modul itu bukan endpoint review tahapan Pipeline.

### Mobile

Repo existing ada di `D:/Dev/Orange Pi/jarwo-terminal-mobile` dan diperiksa secara baca saja untuk catatan ini.

- `lib/bloc/terminal_cubit.dart` memiliki koneksi PC, capability negotiation, RPC dengan `request_id`, stream aktivitas/desain dan reconnect. Perintah keluar tidak diantrekan atau dikirim ulang otomatis.
- `lib/presentation/home_page.dart` adalah beranda sesi. Belum ada bagian Pipeline.
- Viewer dokumen, galeri rancangan/hasil, zoom gambar dan halaman percakapan/terminal sudah tersedia.
- `DesignCard` saat ini menyampaikan persetujuan melalui composer/chat. Persetujuan tersebut belum merupakan keputusan resmi pada gate Pipeline.
- Tema terang/gelap, aksen slate dan bahasa Indonesia/English sudah tersedia. Gunakan komponen, tema dan pola navigasi existing.
- Brief mobile mewajibkan tindakan izin eksplisit, data nyata dari PC, serta reconnect yang tidak mengulang perintah.

## 3. Pembagian tanggung jawab

| Bagian | Tanggung jawab |
| --- | --- |
| HP | Menampilkan snapshot, memuat bahan review, menyimpan draft catatan, meminta keputusan eksplisit dan menunjukkan hasil tindakan |
| Adapter remote PC | Memvalidasi pesan/capability/workspace, menghubungkan request ke operasi Pipeline dan mengirim balasan/event |
| Mesin Pipeline PC | Menentukan gate, hasil voting, kartu terkunci, dependensi, prioritas, pemilihan agen dan eksekusi |
| Penyimpanan PC | Sumber status resmi blueprint dan Pipeline |
| Penyimpanan lokal HP | Draft serta cache tampilan yang diberi waktu sinkronisasi dan identitas PC/workspace/blueprint |

HP tidak memerlukan checkout project, akun CLI atau salinan `pipeline.json` yang bisa diedit. Koneksi HP yang terputus tidak menghentikan sesi atau orchestrator di PC. Jika PC tidak tersedia, tampilkan data terakhir sebagai cache dan nonaktifkan tindakan remote.

## 4. Navigasi yang disarankan

- Tambahkan tujuan **Pipeline** sejajar dengan **Sesi** melalui navigasi utama yang mengikuti shell existing. Sesi tetap menjadi halaman awal agar alur pengguna saat ini terjaga.
- Konteks PC yang terhubung harus terlihat. Pemilih workspace dan blueprint berada di bagian atas Pipeline.
- Daftar blueprint menunjukkan nama, tahap, hal yang menunggu keputusan dan ringkasan tugas dari data PC.
- Detail blueprint membuka Ringkasan. Kelompok **Review**, **Tugas** dan **Pengaturan** menjadi navigasi lokal.
- Dalam Review, PRD, Alur dan UI ditampilkan sebagai urutan vertikal dengan status dan alasan tahap belum tersedia. Dalam Tugas, tersedia Issues, Kanban dan kendali eksekusi.
- Halaman detail menggunakan tombol kembali. Pemilih filter, sesi dan tindakan singkat menggunakan bottom sheet.
- Membuka sesi dari kartu/review mempertahankan konteks Pipeline dan posisi scroll saat kembali.
- Tautan dari aktivitas harus membawa identitas PC, workspace, blueprint dan objek yang dituju, bukan mengandalkan blueprint terakhir yang dibuka.

## 5. Daftar layar dan isinya

| Layar | Informasi utama | Tindakan utama dan keadaan khusus |
| --- | --- | --- |
| Daftar blueprint | Workspace, pencarian nama, tahap, jumlah tugas dan kebutuhan keputusan | Buka blueprint, ganti workspace, refresh, kosong, PC belum mendukung |
| Ringkasan | Gate PRD → Alur → UI → Issues, pekerjaan aktif, tugas terblokir, hasil terbaru, orchestrator | Lanjutkan tahap yang memerlukan perhatian, buka sesi terkait |
| Review PRD | Dokumen, putaran review, reviewer, suara, temuan, keputusan pemilik | Baca PRD, mulai review AI, setujui, minta revisi, tolak |
| Review alur | USER_FLOW.md, daftar alur, diagram, putaran dan temuan | Baca/zoom diagram, keputusan serta revisi |
| Review UI | Nama desain terkait, target platform, layar yang tersedia, kebutuhan alur yang terwakili, versi materi | Galeri/zoom, tautkan desain existing, minta desain, keputusan serta revisi |
| Form revisi | Tahap, putaran, temuan terpilih, catatan pemilik, sesi tujuan | Kirim revisi sekali dan tampilkan sesi/waktu tujuan setelah diakui PC |
| Issues | Kesiapan gate, generator, sesi generator, status sedang menyusun, hasil | Jalankan generator jika tersedia, buka sesi, tinjau hasil, tambah tugas |
| Kanban | Status, pencarian judul/kode, prioritas, penanggung jawab, kartu siap dijalankan | Buka detail, filter gabungan, pindahkan kartu melalui pilihan status |
| Detail tugas | Kode/judul, uraian, kriteria penerimaan, dependensi, prioritas, label, estimasi, catatan dan sesi | Buka dependensi/sesi, pindahkan status jika diizinkan |
| Kendali eksekusi | Agen, paralel, tugas aktif/siap/terblokir, status orchestrator dan log | Jalankan, hentikan penjadwalan baru, buka sesi tugas |
| Pengaturan agen | Dua reviewer tiap gate pada UI awal, generator, worker, paralel 1–4 | Simpan pengaturan dengan validasi dan penanda perubahan belum disimpan |
| Riwayat | Putaran sebelumnya, keputusan dan catatan, log eksekusi yang tersedia | Baca detail putaran atau lompat ke objek terkait |

Ringkasan menampilkan tindakan yang paling membutuhkan perhatian terlebih dahulu. Jangan memadati HP dengan enam panel desktop sekaligus.

### Review dan galeri UI

- Pisahkan status keputusan Pipeline dari label rancangan telah ditanggapi dalam chat.
- Persetujuan gate Pipeline memakai RPC keputusan dan diakui oleh PC. Pesan chat biasa tidak boleh mengubah gate secara implisit.
- Galeri preview harus terkait blueprint dan desain yang ditinjau. Daftar `designs` existing berbasis sesi perlu diperluas dengan pembacaan khusus blueprint, termasuk rancangan dari sesi yang sudah berakhir.
- PNG rancangan/hasil dari `tampilkan_desain` dan layar kanvas adalah dua sumber yang perlu dibedakan. Desain kanvas mungkin belum memiliki paket PNG.
- Sediakan manifest layar dan thumbnail berdasarkan desain terkait. Gambar besar dimuat saat dibuka, dengan zoom dan perpindahan antarlayar.
- Jika belum ada preview, tampilkan **Pratinjau belum tersedia** dan tindakan untuk menyiapkannya. Jangan melabeli desain siap ditinjau hanya karena namanya ada.
- Materi yang berubah sejak dibuka harus menggugurkan token review lama. Muat versi baru sebelum pemilik memberi keputusan.
- Untuk target backend/CLI, tindakan melewati review UI mengikuti gate server dan harus eksplisit.

### Kanban di HP

- Tampilan awal berupa satu daftar tugas dengan filter status dan jumlah per status.
- Sediakan status Backlog, Dikerjakan, Review, Terblokir dan Selesai dengan kode wire existing.
- Pencarian, prioritas dan penanggung jawab dapat digabung. Pertahankan filter ketika membuka lalu menutup detail.
- Gunakan tindakan **Pindahkan ke…** di detail/bottom sheet. Drag bukan syarat untuk memindahkan kartu.
- Kartu yang sedang dikerjakan agen menampilkan status terkunci dan alasan. Kemampuan memindahkan kartu serta status tujuan ditentukan PC.
- Membuka tugas terblokir menunjukkan dependensi atau catatan hambatan sebenarnya. Jangan menyamakan kartu terblokir dengan koneksi HP terputus.
- Status `review` kartu tugas berbeda dari gate Review UI blueprint.

### Kendali orchestrator

- Tombol **Jalankan** menjelaskan agen, batas paralel dan bahwa eksekusi terjadi di PC.
- Gunakan kata **Hentikan penjadwalan** untuk operasi `run=false`. Perilaku existing membiarkan sesi yang sudah berjalan menyelesaikan pekerjaannya.
- Penghentian sesi agen adalah tindakan tersendiri lewat alur sesi existing. Jangan menyiratkan bahwa tombol orchestrator membatalkan seluruh proses.
- Siap dijalankan, dependensi dan urutan prioritas bersumber dari server. Mobile boleh menampilkan penjelasan, tetapi tidak menghitung scheduler sendiri.
- Tidak ada perkiraan biaya, durasi atau persentase progres yang dikarang. Bila berguna, tampilkan jumlah tugas selesai dibanding total dengan label yang jelas.

## 6. Aturan domain yang harus tetap sama

- Urutan gate mengikuti pemeriksaan server dan alasan pada `gates` ditampilkan kepada pemilik.
- Review AI menggunakan sesi reviewer independen. UI awal mengikuti dua reviewer desktop. Backend saat ini mendukung paling banyak lima reviewer.
- Keputusan pemilik memiliki prioritas terhadap hasil AI. Suara seri meminta keputusan pemilik.
- Revisi wajib membawa catatan atau temuan reviewer yang dapat ditindaklanjuti, dan sesi tujuan harus valid. Catatan tambahan boleh kosong bila temuan existing sudah cukup, sesuai validasi backend.
- Bedakan **Simpan keputusan revisi** (`review_decide`) dari **Kirim revisi ke agen** (`revise`). Setelah keputusan diakui PC, tampilkan tindakan kirim beserta sesi tujuan. Jika pengiriman gagal, keputusan tetap tersimpan dan UI menyatakan revisi belum terkirim. Jangan memperlakukan keduanya sebagai satu transaksi yang otomatis berhasil bersama.
- Putaran, reviewer dan materi yang dikirim harus cocok dengan halaman review yang sedang dilihat.
- Maksimal 80 kartu dan paralel maksimal empat mengikuti batas backend saat ini.
- Kartu yang ditugaskan kepada agen tidak dapat dipindahkan manual selama aktif. Dependensi harus selesai untuk perpindahan yang mensyaratkannya.
- Pembuatan issue ulang, penghapusan massal tugas, penghapusan blueprint, editor kanvas dan editor dokumen penuh diletakkan di luar rilis awal. Bila ditambahkan kemudian, definisikan perilaku terhadap pekerjaan aktif secara khusus.

## 7. Kontrak remote yang perlu ditambahkan

Nama di bawah adalah **usulan protokol baru**, bukan endpoint yang sudah ada. Gunakan gaya pesan JSON existing dan satu balasan berkorelasi untuk setiap request.

### Capability dan pembacaan

Tambahkan capability bertahap, misalnya `pipeline_read_v1`, `pipeline_review_v1`, `pipeline_control_v1`. Klien hanya menampilkan tindakan yang benar-benar disediakan PC.

| Request usulan | Input penting | Hasil |
| --- | --- | --- |
| `pipeline_list` | `root` | Daftar blueprint serta ringkasan yang cukup untuk daftar |
| `pipeline_open` | `root`, `name` | Snapshot yang setara `pipeline::open`, versi dan kemampuan tindakan |
| `pipeline_document` | `root`, `name`, `file` dari manifest | Isi dokumen, versi materi dan penanda bila dipotong |
| `pipeline_diagram` | `root`, `name`, identitas diagram yang diizinkan | Manifest/preview diagram atau isi yang aman ditampilkan |
| `pipeline_ui_manifest` | `root`, `name` | Desain terkait, versi, daftar layar, thumbnail dan identitas gambar |
| `pipeline_subscribe` | `root`, `name` | Snapshot awal dan konfirmasi langganan |
| `pipeline_unsubscribe` | `root`, `name` | Konfirmasi penghentian langganan |
| `pipeline_action_status` | `operation_id` | Hasil tindakan yang diketahui setelah timeout/reconnect |

Daftar workspace menggunakan data existing dari PC. `root` harus cocok dengan workspace yang terdaftar dan melewati `project_files::workspace_root`. Nama/file/diagram/gambar harus dibatasi ke blueprint yang dipilih. Jangan membuka pembacaan path umum melalui endpoint baru.

### Mutasi

| Aksi remote usulan | Operasi domain yang digunakan |
| --- | --- |
| `pipeline_review_start` | `pipeline::review_start` |
| `pipeline_review_decide` | `pipeline::review_decide` |
| `pipeline_review_skip` | `pipeline::review_skip`, khusus UI |
| `pipeline_revise` | `pipeline::revise` |
| `pipeline_ui_link` | `pipeline::link_design` |
| `pipeline_design_ui` | `pipeline::design_ui` |
| `pipeline_issues_start` | `pipeline::issues_start` |
| `pipeline_card_add` | `pipeline::card_add` |
| `pipeline_card_move` | `pipeline::card_move` |
| `pipeline_orchestrate` | `pipeline::orchestrate` |
| `pipeline_settings_save` | `pipeline::settings_save` |

Adapter memanggil operasi domain tersebut secara langsung. Jangan meneruskan string perintah arbitrer ke dispatcher desktop atau meniru tindakan dengan mengirim prompt persetujuan ke terminal.

### Bentuk pesan

Contoh berikut adalah rancangan kontrak, dengan nilai contoh dan bukan data project nyata.

```json
{
  "type": "pipeline_review_decide",
  "request_id": "m42",
  "operation_id": "UUID-per-tindakan",
  "root": "workspace-dari-PC",
  "name": "nama-blueprint",
  "stage": "prd",
  "expected_revision": "versi-snapshot-yang-dibuka",
  "review_token": "identitas-putaran-dan-versi-materi",
  "verdict": "revisi",
  "notes": "Tambahkan kriteria penerimaan untuk login."
}
```

Balasan berhasil membawa `type`, `request_id`, `operation_id`, status hasil dan snapshot/versi terbaru. Balasan gagal tetap membawa `request_id`, kode kesalahan terstruktur dan pesan yang dapat ditampilkan. `request_id` hanya menghubungkan request/respons pada koneksi. Identitas tindakan menggunakan `operation_id` yang unik lintas reconnect dan perangkat.

Kode kesalahan minimum mencakup capability tidak didukung, konteks tidak ditemukan, materi/versi berubah, gate tertutup, kartu terkunci, sesi tidak tersedia, input tidak valid dan hasil tindakan belum diketahui. Klien menampilkan alasan konkret serta langkah pemulihan yang sesuai.

## 8. Sinkronisasi, konkurensi dan koneksi putus

1. Tambahkan versi Pipeline monoton yang tersimpan dan kompatibel dengan file lama. Snapshot mencakup versinya.
2. Mutasi membawa `expected_revision`. Validasi versi dan perubahan harus berlangsung dalam bagian kritis domain yang sama. Pemeriksaan adapter yang terpisah dari penyimpanan dapat terkena balapan.
3. Token review mengikat tahap, putaran dan identitas materi PRD/alur/desain. Round saja tidak cukup jika file berubah tanpa mengganti putaran.
4. Pembacaan dokumen/galeri harus menyertakan versi materi yang sama dengan token review. Jika rendering berjalan ketika desain berubah, hasil diberi versi asal dan tidak dianggap preview versi terbaru.
5. Event `pipeline_changed` membawa konteks dan versi. Coalesce event berdekatan, lalu klien mengambil snapshot terbaru. Jangan mengirim PNG atau seluruh transcript pada setiap event.
6. Saat langganan pertama, registrasi event dan snapshot awal tidak boleh kehilangan perubahan di antaranya. Gunakan watermark versi dan rekonsiliasi.
7. Reconnect atau event `lagged` memicu autentikasi ulang bila perlu, langganan ulang dan snapshot baru. Ambil ulang juga daftar blueprint agar perubahan daftar tidak terlewat.
8. Klien menolak respons konteks/generasi lama saat pemilik berpindah PC, workspace atau blueprint. Respons versi lama tidak boleh menimpa snapshot baru.
9. Jangan mengirim ulang mutasi otomatis setelah timeout. Tampilkan **Hasil belum diketahui, sedang memeriksa PC**, lalu cari hasil menggunakan `operation_id` dan snapshot.
10. Tombol disibukkan selama tindakan pending dan sekali tap menghasilkan satu operasi logis. Debounce UI saja tidak cukup.
11. Server menyimpan catatan operasi terikat perangkat/konteks dan memeriksa duplikasi. Untuk aksi yang meluncurkan sesi, catat intent sebelum peluncuran dan hubungkan sesi ke operasi agar dapat direkonsiliasi bila proses mati di tengah jalan.
12. Jika pemulihan tidak dapat memastikan apakah efek samping terjadi, pertahankan hasil **unknown** dan minta pemeriksaan sesi. Jangan menjanjikan eksekusi tepat sekali hanya dengan menyimpan cache respons setelah selesai.
13. Jika versi berubah saat form terbuka, pertahankan draft catatan. Refresh konteks lalu tampilkan keputusan baru secara eksplisit. Jangan diam-diam mengulang mutasi pada versi baru.
14. Cache dan draft dipisahkan berdasarkan PC/perangkat, root, blueprint, tahap dan putaran. Tampilkan waktu sinkronisasi terakhir. Pergantian konteks tidak boleh membawa draft ke blueprint lain.
15. Callback yang membuat event perubahan sebaiknya dipanggil sesudah lock mutasi dilepas. I/O/rendering berat tidak boleh memblokir loop penerimaan WebSocket.

## 9. Keadaan UI, aksesibilitas dan bahasa

- Definisikan loading pertama, refresh dengan data lama, kosong, belum disiapkan, gate tertutup, sedang bekerja, berhasil, gagal, versi berubah, koneksi putus dan PC lama.
- Menunggu reviewer ditampilkan sebagai jumlah suara yang masuk dibanding reviewer yang ditugaskan. Jangan gunakan label generik **Antre** untuk seluruh tahapan.
- Bedakan sedang mengirim, permintaan diterima PC, agen mulai bekerja dan agen selesai.
- Aksi review tetap menampilkan nama blueprint, tahap, putaran dan materi yang dituju. Penolakan dan pengiriman revisi menyediakan ruang catatan yang cukup.
- Tombol tindakan bawah mengikuti safe area dan tetap terjangkau saat keyboard membuka. Halaman dan sheet bisa digulir pada layar kecil serta ukuran teks besar.
- Target sentuh minimal 44 × 44 logical pixels. Status memakai teks dan ikon, tidak hanya warna.
- Gunakan tema, font, warna semantic dan komponen dari mobile existing. Tidak menambahkan palet visual baru khusus Pipeline.
- Semua label, error dan keadaan tersedia dalam Indonesia/English melalui mekanisme existing. Nama blueprint, judul tugas, catatan dan isi dokumen pengguna tidak diterjemahkan otomatis.
- Saat aplikasi terbuka, badge/aktivitas dapat menandai review seri, revisi, tugas terblokir dan eksekusi selesai. Dedup berdasarkan identitas objek dan versi kejadian.
- Pengiriman notifikasi ketika aplikasi tidak aktif memerlukan rancangan tersendiri. Fitur utama tidak bergantung pada penambahan push/background service.

## 10. Struktur perubahan yang disarankan

### Repo PC ini

| File | Tanggung jawab |
| --- | --- |
| `src/terminal/remote_pipeline.rs` di app | Routing terbatas, validasi pesan, respons berkorelasi dan subscription Pipeline |
| `src/terminal/remote.rs` | Capability, delegasi pesan dan pengiriman event Pipeline |
| `src/terminal/mod.rs` | Registrasi modul baru |
| `src/terminal/pipeline.rs` | Versi, pemeriksaan mutasi atomik, pengaitan operasi dan event sesudah perubahan |
| `src/terminal/pipeline_operations.rs` bila diperlukan | Penyimpanan hasil/intent operasi dan rekonsiliasi side effect |
| `src/terminal/spec.rs` / `project_files.rs` | Gunakan helper existing untuk daftar/dokumen serta validasi workspace |
| `src/terminal/design_review.rs`, `design_capture.rs`, helper diagram | Gunakan mekanisme existing untuk manifest dan preview khusus blueprint |

Path di tabel di atas relatif terhadap `apps/jarwo-terminal/`. Jika modul remote melebar, pisahkan pembacaan dokumen/preview dari routing mutasi. Jangan menambah seluruh implementasi ke `remote.rs`.

### Repo mobile

| File usulan | Tanggung jawab |
| --- | --- |
| `lib/domain/pipeline.dart` | Model typed snapshot, gate, review, kartu, pengaturan dan hasil operasi |
| `lib/infrastructure/pipeline_repository.dart` | RPC typed memakai koneksi existing, parsing respons dan stream invalidasi |
| `lib/bloc/pipeline_cubit.dart` | Konteks, snapshot, langganan, generasi request dan status aksi |
| `lib/bloc/pipeline_state.dart` | Keadaan immutable serta error/loading per konteks |
| `lib/presentation/pipeline/pipeline_page.dart` | Shell, workspace/blueprint dan navigasi lokal |
| `lib/presentation/pipeline/blueprint_list.dart` | Daftar serta ringkasan perhatian |
| `lib/presentation/pipeline/review_page.dart` | Pembaca materi, voting, keputusan dan sejarah |
| `lib/presentation/pipeline/revision_sheet.dart` | Catatan, sesi tujuan dan hasil pengiriman |
| `lib/presentation/pipeline/ui_gallery.dart` | Manifest blueprint dan penggunaan viewer gambar existing |
| `lib/presentation/pipeline/issues_page.dart` | Generator serta hasilnya |
| `lib/presentation/pipeline/kanban_page.dart` | Daftar kartu dan filter |
| `lib/presentation/pipeline/card_detail.dart` | Kriteria, dependensi, notes, sesi dan pindah status |
| `lib/presentation/pipeline/execution_panel.dart` | Status serta kendali orchestrator |
| `lib/presentation/pipeline/agent_settings.dart` | Pengaturan reviewer/generator/worker/paralel |

Hubungkan navigasi melalui `app.dart` dan/atau `home_page.dart` setelah membaca struktur shell aktual pada saat implementasi. Tambahkan penerusan event Pipeline di `TerminalCubit`, sementara state fitur berada pada `PipelineCubit`. Gunakan komponen pembaca yang dapat dipakai ulang daripada menyalin seluruh widget khusus sesi.

## 11. Tahap implementasi dan titik pemeriksaan

### Tahap 0 — mockup dan kontrak

- [ ] Konfirmasi cakupan bertahap dan tindakan mobile dalam catatan ini.
- [ ] Buat mockup melalui kanvas menggunakan tema mobile existing.
- [ ] Kirim galeri PNG ke HP untuk daftar/ringkasan, review, revisi, galeri UI, Kanban/detail dan kendali/pengaturan. Sertakan keadaan gate tertutup dan koneksi putus pada layar yang relevan.
- [ ] Minta pemilik meninjau navigasi, konteks keputusan dan tombol kendali. Implementasi UI dimulai setelah persetujuan.
- [ ] Bekukan schema, kode error, versi, operation ID, token materi dan matriks capability. Simpan contoh JSON sebagai fixture kontrak yang digunakan kedua repo.

### Tahap 1 — data dan pemantauan

- [ ] Tulis tes Rust untuk pembacaan blueprint, root di luar workspace, dokumen di luar manifest dan balasan error dengan request ID.
- [ ] Tambahkan capability baca, list/open, subscription, event versi dan pembaca dokumen/manifest.
- [ ] Tulis tes Dart parsing, respons rusak, capability PC lama dan respons yang datang setelah pergantian konteks.
- [ ] Implementasikan model, repository, cubit, daftar blueprint, ringkasan dan Kanban baca.
- [ ] Uji perubahan desktop terlihat di HP dan reconnect tidak mengembalikan snapshot lama.
- [ ] Checkpoint berupa pemantauan nyata yang sudah berguna, termasuk PC tanpa capability Pipeline.

### Tahap 2 — materi review dan keputusan

- [ ] Tulis tes untuk materi berubah, putaran berubah, keputusan pemilik saat AI seri dan konflik tindakan PC/HP.
- [ ] Tambahkan preview diagram/kanvas yang terikat versi, pembacaan riwayat dan kemampuan review.
- [ ] Implementasikan idempotency serta rekonsiliasi hasil operasi sebelum membuka mutasi bagi mobile.
- [ ] Tambahkan review manusia/AI, tautkan/minta desain, lewati UI sesuai gate dan form revisi.
- [ ] Uji putus koneksi sesudah PC menjalankan tindakan tetapi sebelum HP menerima respons.
- [ ] Checkpoint berupa keputusan dan revisi yang tercatat pada Pipeline PC dan ditampilkan sama di kedua perangkat.

### Tahap 3 — issues, tugas dan eksekusi

- [ ] Tulis tes generator ganda, kartu terkunci, dependensi belum selesai, batas kartu/paralel dan sesi hilang.
- [ ] Implementasikan issue generator, tambah kartu, detail/pindah status serta pengaturan agen.
- [ ] Implementasikan menjalankan/menghentikan penjadwalan orchestrator dan membuka sesi worker.
- [ ] Pastikan aksi peluncuran memakai hasil operasi yang dapat direkonsiliasi, termasuk pemulihan PC yang restart.
- [ ] Checkpoint berupa alur blueprint disetujui → issue → pengerjaan → review tugas → selesai dari HP.

### Tahap 4 — validasi dan pengiriman

- [ ] Jalankan regresi Rust app/hook dan Flutter yang sesuai. Catat baseline kegagalan lama secara terpisah.
- [ ] Uji HP nyata dengan pairing, Wi-Fi ke seluler, app resume, PC restart dan beberapa perangkat yang membuka blueprint sama.
- [ ] Periksa tema terang/gelap, Indonesia/English, ukuran teks besar, safe area, keyboard dan layar sempit.
- [ ] Uji bahwa pairing, sesi, permission, chat, terminal dan galeri desain existing tetap bekerja.
- [ ] Kirim screenshot hasil ke HP dengan judul sama seperti rancangan yang disetujui.
- [ ] Build aplikasi PC dan paket mobile yang dituju. Jangan menghentikan sesi aktif hanya untuk mengganti build.
- [ ] Perbarui catatan protokol serta progres kedua repo dengan capability minimum dan langkah upgrade.

## 12. Matriks pengujian minimum

| Area | Skenario wajib |
| --- | --- |
| Konteks | Dua PC/workspace dengan blueprint bernama sama, blueprint diarsipkan, workspace dicabut |
| Snapshot | Response lambat, event datang sebelum respons, langganan awal, lagged, refresh manual |
| Review | Gate belum terbuka, file hilang, putaran lama, materi berubah, AI belum selesai/seri, override pemilik |
| Revisi | Notes kosong, sesi mati, dua kali tap, pengiriman diterima tetapi respons hilang, draft tetap ada |
| Galeri | Desain tanpa preview, preview lama, versi baru ketika zoom terbuka, gambar gagal dimuat, banyak layar |
| Kanban | Lima status, filter gabungan, dependensi, kartu terkunci, sesi worker berakhir, kriteria/notes panjang |
| Eksekusi | Paralel 1–4, gate tertutup, agen tidak tersedia, start duplikat, stop penjadwalan dengan worker tetap aktif |
| Recovery | HP offline sebelum/sesudah kirim, PC restart saat operasi pending, hasil unknown, tidak ada replay otomatis |
| Kompatibilitas | PC lama, capability baca saja, field tambahan, status tak dikenal, error berkorelasi |
| UI | Terang/gelap, Indonesia/English, ukuran teks besar, keyboard, portrait/landscape, navigasi kembali |

Saat implementasi, jalankan `cargo test --offline` di `apps/jarwo-terminal`, `cargo test --offline` di app hook jika disentuh, serta `flutter analyze` dan `flutter test` dari repo mobile memakai Flutter yang dikunci project. Catatan ini belum menjalankan tes untuk fitur Pipeline mobile yang belum diimplementasikan.

## 13. Kriteria selesai

1. Pemilik dapat menemukan blueprint pada workspace PC dan membaca status/material yang sesuai dari HP.
2. Tindakan review, revisi, issue, tugas serta eksekusi mengikuti gate dan lock server yang sama dengan desktop.
3. Keputusan terlihat di PC setelah diakui server. Galeri/chat tidak menggantikan keputusan gate Pipeline.
4. Perubahan desktop/agen terlihat di mobile tanpa harus menutup lalu membuka halaman.
5. Koneksi putus, retry dan pergantian konteks tidak menggandakan keputusan, issue generator atau sesi worker.
6. Kegagalan dan hasil yang belum diketahui dapat dijelaskan kepada pemilik tanpa menampilkan keberhasilan palsu.
7. HP dapat menghentikan penjadwalan baru dengan perilaku worker aktif yang jelas.
8. Tema, bahasa, navigasi sesi dan mekanisme izin existing tetap bekerja.
9. Mockup sudah disetujui, screenshot hasil sudah dikirim, dan bukti pengujian/build kedua sisi tercatat.

## 14. Keputusan usulan dan batas pekerjaan saat ini

- **Disarankan:** Flutter native mengikuti mobile existing, dengan backend Pipeline tunggal di PC.
- **Disarankan:** navigasi Pipeline terpisah dari percakapan sesi, dengan jalan kembali ke sesi dari setiap objek terkait.
- **Disarankan:** daftar Kanban per status sebagai tampilan awal HP dan kendali orchestrator melalui panel yang menjelaskan dampaknya.
- **Disarankan:** rilis bertahap baca → keputusan/revisi → kendali, memakai capability per kelompok.
- **Perlu persetujuan saat mockup:** letak entry Pipeline pada shell, kepadatan ringkasan, penempatan aksi review serta cakupan kontrol rilis pertama.
- **Ditunda:** editor kanvas/dokumen penuh, operasi hapus massal, pengelolaan blueprint penuh dan notifikasi background/push.
- **Pekerjaan yang sudah dilakukan dalam sesi catatan:** pemeriksaan source PC/mobile dan penulisan dokumen ini. Source mobile/PC, data Pipeline dan sesi pengguna tidak diubah oleh pekerjaan catatan ini.

## 15. Rujukan source yang diperiksa

- PC `apps/jarwo-terminal/src/terminal/{pipeline.rs,commands.rs,remote.rs,remote_review.rs,remote_folders.rs,project_files.rs,spec.rs,design_review.rs}`.
- Desktop `apps/jarwo-terminal/ui/src/terminal/{pipeline-view.ts,pipeline-work.ts,pipeline-ui.ts,api.ts,model.ts}`.
- Mobile `.ui-craft/brief.md`, `pubspec.yaml`, `lib/bloc/terminal_cubit.dart`, `lib/presentation/{home_page.dart,session_document.dart,design_card.dart}`, `lib/domain/design.dart`, `lib/theme/terminal_theme.dart`.

Rujukan ini mencerminkan working tree yang diperiksa pada 2 Desember 2026. Baca ulang bagian yang akan diubah saat implementasi agar rencana tidak menimpa pekerjaan yang berkembang sesudah catatan ini.
