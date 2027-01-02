# Jarwo Terminal — alur kerja dan fitur

Dokumen ini merangkum implementasi pada commit `d5f0288` berdasarkan kode desktop dan antarmuka. Contoh di bawah menjelaskan cara memakai fitur. Ketersediaan integrasi bergantung pada alat yang terpasang di PC.

## 1. Mulai dari mana?

Pilih folder proyek sebagai **workspace**. Satu workspace bisa memiliki banyak sesi dan beberapa **blueprint**, yaitu kumpulan dokumen dan daftar pekerjaan untuk satu lingkup proyek.

| Kebutuhan | Urutan kerja | Hasil |
|---|---|---|
| Bertanya tentang kode atau memperbaiki sesuatu langsung | Sesi → Terminal atau Chat → Kode → Git | Jawaban atau perubahan yang bisa diperiksa dan di-commit |
| Membangun proyek baru | Spec → review PRD → review alur → review UI bila diperlukan → buat issue → Kanban → Git | Implementasi berdasarkan kebutuhan yang disetujui |
| Mengembangkan proyek yang sudah ada | Spec proyek lama → baca ringkasan proyek → pilih review yang dibutuhkan → ajukan bug atau fitur → Kanban → Git | Pekerjaan tambahan berdasarkan kondisi repositori |

Sesi langsung bisa digunakan tanpa Spec dan Pipeline. Pada jalur terstruktur, **Spec** menyimpan kebutuhan, **Pipeline** melacak keputusan dan pekerjaan per blueprint, sedangkan **Orkestrasi** mengatur cara agen bekerja untuk seluruh workspace.

## 2. Persiapan pertama

1. Pasang dan login ke CLI yang ingin dipakai, seperti Claude Code, Codex, OpenCode, atau Pi. Jarwo menjalankannya dengan akun pengguna PC. Untuk perintah biasa, buka shell.
2. Buka **Setelan → CLI di PC**. Periksa hasil pemindaian CLI, lokasi instalasi, dan versi yang akan dijalankan.
3. Untuk pekerjaan terstruktur, buka **Setelan › MCP** dan nyalakan MCP `jarwo-terminal` pada setiap CLI yang akan dilibatkan. Melalui MCP, agen bisa mengirim pertanyaan Spec, suara review, issue, dan laporan kartu.
4. Untuk Claude Code atau Codex, pasang hook bila ingin status sesi lebih akurat dan menjawab permintaan izin melalui Chat. Periksa pratinjau perintah atau perubahan konfigurasi sebelum memasang. Jarwo membuat cadangan sebelum menulis berkas konfigurasi.
5. Pilih folder kerja. Periksa cabang Git aktif sebelum memulai pekerjaan dengan cabang per issue karena cabang ini menjadi dasar integrasi awal.

## 3. Kerja langsung dengan agen

1. Buka **Sesi**, buat tab agen atau shell, lalu pilih workspace. Untuk melanjutkan pekerjaan lama, pilih sesi yang tersedia di riwayat CLI terkait.
2. Gunakan **Terminal** untuk berinteraksi langsung dengan CLI. Beralih ke **Chat** untuk membaca percakapan sesi yang sama. Ketik `@` untuk memilih berkas proyek, seret berkas, atau tempel tangkapan layar. Jarwo meneruskan lokasi berkas lokal kepada agen. Pemrosesan isinya mengikuti CLI yang dipakai.
3. Pantau status bekerja, menunggu, atau selesai pada tab. Jika muncul permintaan izin, periksa tindakannya lalu pilih **Izinkan** atau **Tolak**.
4. Seret tab ke tepi atau gunakan Snap Layouts untuk membandingkan sesi dan panel Git. Menutup jendela ke tray membiarkan sesi berjalan.
5. Jika ingin berganti CLI, gunakan **Handoff**. Jarwo membuat ringkasan Markdown di `.jarwo/handoff/` sebagai konteks awal agen penerima. Periksa ringkasan bila ada keputusan penting yang harus ikut terbawa.
6. Buka **Kode** untuk menelusuri pohon berkas, mengedit dengan Monaco, memeriksa diff, membaca dokumen proyek, dan melihat relasi impor. Gunakan riwayat berkas dan blame untuk menelusuri asal perubahan. Lanjutkan ke Git pada bagian 8.

## 4. Dari kebutuhan ke blueprint

### Proyek baru

1. Di **Spec**, masukkan nama dan deskripsi proyek lalu pilih agen. Agen menganalisis peran pengguna, fitur, dan kompleksitas untuk menyusun rencana dokumen melalui `rencana_spec`.
2. Jawab wawancara agen melalui `tanya_pengguna`. Tentukan kebutuhan, platform, dan bila relevan gaya tampilan. Buka kembali blueprint untuk melihat progres dan menjawab pertanyaan yang masih menunggu.
3. Periksa hasilnya di `docs/spec/<blueprint>/`. Dokumen inti mencakup `PRD.md` untuk tujuan dan kebutuhan produk, `USER_FLOW.md` untuk langkah pengguna, dan `DECISIONS.md` untuk keputusan yang sudah diambil. Dokumen tambahan mengikuti kompleksitas proyek.
4. Di **Pipeline**, tinjau PRD terlebih dahulu, kemudian alur. Tahap review UI dapat dilewati jika tidak diperlukan. Sesudah semua tahap yang berlaku lolos, jalankan **Issue Generator**.

### Proyek yang sudah ada

1. Pilih jalur proyek yang sudah ada di **Spec**. Agen membaca README, manifest paket, struktur folder, serta skrip build dan pengujian. Ringkasannya masuk ke `PROJECT.md`.
2. Review PRD dilewati. Pilih apakah pekerjaan membutuhkan dokumen dan review alur serta review UI. Jika keduanya dilewati, lanjutkan langsung ke permintaan pekerjaan.
3. Di **Ada bug atau mau fitur?**, jelaskan kondisi sekarang, hasil yang diharapkan, dan cara memeriksanya. Pilih Issue Generator. Agen menambahkan kartu ke papan yang sama sehingga pekerjaan lama tetap tercatat. Jalur permintaan tambahan ini juga tersedia pada blueprint proyek baru yang sudah melewati review.

Contoh permintaan untuk proyek lama

> Saat pengguna memfilter daftar lalu membuka detail dan kembali, filter hilang. Pertahankan filter selama sesi berlangsung. Uji dengan dua filter aktif dan pastikan tombol reset tetap menghapus keduanya.

## 5. Review dan pembuatan issue

| Tahap | Yang diperiksa | Keputusan berikutnya |
|---|---|---|
| PRD | Tujuan, cakupan, peran, kebutuhan | Setujui sebelum meninjau alur proyek baru |
| Alur | Langkah pengguna dan diagram terkait | Perbaiki jalur yang terlewat atau lanjut ke UI |
| UI | Kesesuaian desain terpilih dengan alur blueprint | Setujui atau lewati bila tidak diperlukan |

Pemilik bisa meninjau sendiri atau meminta 2–5 sesi agen independen memberikan suara melalui `review_kirim`. Pilihannya **setuju**, **revisi**, atau **tolak**. Mayoritas menentukan hasil. Jika seri, pemilik memutuskan. Keputusan pemilik mengungguli hasil suara agen. Jika diminta revisi, perbaiki materi berdasarkan catatan lalu tinjau kembali sebelum lanjut.

Fitur pendukung yang tersedia saat meninjau materi meliputi **Diagram** untuk mengubah alur secara langsung atau lewat chat agen dan membuat diagram urutan, serta **Desain** untuk mengelola referensi, mengedit tampilan, mengambil tangkapan halaman, dan mengekspor HTML atau React.

Layar baru di **Desain** dimulai dari tata letak. Agen menaruh kotak bernama lebih dulu, tanpa warna dan isi, lalu berhenti sampai pemilik menekan **Setujui tata letak** di atas kanvas (atau menyetujuinya di chat). Langkah **Kotak**, **Warna**, **Isi**, dan **Hasil** bisa dilihat kapan saja. Kotak yang ditandai **Boleh keluar** boleh miring, menumpuk, atau keluar dari tepi layar tanpa dianggap salah oleh pemeriksa; kotak lain tetap rapi. Isi tidak pernah menggeser tata letak: tulisan yang terlalu panjang dipendekkan atau kotaknya dibesarkan. Di dark factory dan saat blueprint meminta desain, agen melanjutkan sendiri dan pemilik menilai hasilnya di Review UI. Sebelum membuat kotak, agen membaca satu dari enam contoh jadi (struk, kopi, kereta, cuaca, lirik, kursi) untuk meniru cara kerjanya, bukan tampilannya.

Issue Generator membaca dokumen yang relevan dan kode proyek, lalu mengirim pekerjaan melalui `issue_tulis`. Setiap issue memuat ID, judul, rincian teknis, kriteria penerimaan yang bisa diuji, prioritas P0–P3, dependensi, label, dan estimasi. Jarwo memeriksa dependensi sebelum memasukkan kartu ke Kanban. Pemilik juga bisa menambahkan dan memindahkan kartu secara manual.

## 6. Dari Kanban ke implementasi

Di **Orkestrasi**, pilih agen pelaksana, pengulas, dan penguji sesuai kebutuhan. Pilih mode awal lalu sesuaikan aturan tiap tahap. Pengaturan ini dipakai bersama oleh semua blueprint dalam workspace.

| Mode awal | Siapa yang memulai kartu siap kerja? | Siapa yang meninjau hasil? |
|---|---|---|
| Manual | Pemilik | Pemilik |
| Semi otomatis, bawaan | Orkestrator | Pemilik |
| Dark Factory | Orkestrator | Agen pengulas |

Aturan setelah pekerjaan selesai juga dapat diatur untuk langsung melanjutkan tanpa review kartu. Review kartu memeriksa hasil implementasi dan terpisah dari review dokumen pada bagian 5. Bila AI yang meninjau, ia juga mencari celah keamanan yang ditambahkan perubahan itu. Celah yang benar-benar bisa dipakai dikembalikan ke pekerja; dugaan yang lemah hanya dicatat dan tidak menahan kartu.

1. Orkestrator mencari kartu yang seluruh prasyaratnya sudah selesai, mendahulukan P0 lalu P1 hingga P3, dan mengikuti batas paralel. Antrean pelaksana, pengulas AI, dan penguji memiliki batas masing-masing serta berbagi batas total sesi.
2. Jika memakai konfigurasi model bertingkat, Jev dapat memilih tingkat model per issue. Setiap tingkat berisi pilihan agen, model, dan tingkat upaya. Sistem memilih agen pertama dengan kuota tersedia pada tingkat tersebut.
3. Jika opsi cabang per issue aktif di root repositori Git, Jarwo membuat `dev/<blueprint>` dari cabang aktif, lalu `issue/<id>` dari cabang integrasi itu. Setiap pelaksana mendapat direktori kerja Git terpisah. Jika opsi mati atau folder bukan root repositori, pelaksana bekerja di folder bersama. Perhatikan potensi perubahan bersamaan pada berkas yang sama.
4. Agen membaca instruksi dan melaporkan progres melalui `kanban_lapor`. Pantau hubungan antarkartu dan sesi yang berjalan di **Workflow**. Buka log untuk menelusuri urutan kejadian.
5. Setelah hasil diterima, perubahan cabang issue digabungkan ke cabang integrasi. Konflik dikembalikan ke pelaksana. QA yang diperlukan berjalan terhadap hasil gabungan.

| Status kartu | Arti dan tindakan |
|---|---|
| Backlog | Menunggu prasyarat, slot agen, atau mulai manual |
| Dikerjakan | Pelaksana sedang mengimplementasikan atau memperbaiki hasil |
| Review | Pemilik atau agen memeriksa hasil terhadap kriteria penerimaan |
| QA | Menunggu giliran atau sedang diuji di lingkungan terpisah |
| Selesai | Tahap yang diwajibkan sudah lolos dan kartu lanjutan bisa mulai |
| Terblokir | Baca alasan di kartu dan log, selesaikan hambatan, lalu jalankan kembali |

Contohnya, jika kartu B memerlukan A sedangkan C berdiri sendiri, A dan C bisa berjalan bersama saat tersedia dua slot. B tetap menunggu selama A masih di review atau QA.

## 7. QA, revisi, dan pemulihan

- **Pemilihan kartu.** Saat QA aktif, mode otomatis melihat berkas yang berubah, misalnya halaman, komponen, gaya, dan API terkait. Tersedia juga opsi menguji semua kartu. Label `perlu-qa` dan `tanpa-qa` dipakai untuk menyertakan atau mengecualikan kartu tertentu.
- **Pengujian.** Setiap kartu yang diuji mendapat lingkungan virtual berbasis Docker. Agen dapat menguji aplikasi web atau desktop, membaca layar lewat `qa_layar`, berinteraksi lewat `qa_aksi`, lalu mengirim hasil lewat `kanban_lapor`. Di **QA**, pantau layar dan periksa rekaman pengujian.
- **Revisi.** Bila pengulas atau penguji menemukan masalah, kartu kembali ke pelaksana untuk diperbaiki. Sistem berusaha memakai pelaksana yang sama agar konteks tetap tersedia.
- **Kegagalan sesi.** Jika agen gagal, sistem dapat mencoba agen berikutnya sesuai konfigurasi. Jika kuota habis, sistem menunggu waktu reset yang terdeteksi. Jika penguji berhenti tanpa hasil atau aplikasi gagal dijalankan, sistem menjadwalkan percobaan ulang. Setelah batas percobaan tercapai, kartu bisa menjadi terblokir.
- **Setelah aplikasi dibuka kembali.** Orkestrator dapat melanjutkan antrean yang sebelumnya berjalan. Periksa Workflow dan log untuk mengetahui kartu yang masih menunggu.

## 8. Git dan penyerahan hasil

Untuk sesi langsung, buka panel **Git**, periksa diff, pilih berkas yang akan di-commit, lalu lakukan commit dan push sesuai kebutuhan. Panel juga menyediakan pull, grafik riwayat, penanda commit agen, pengelolaan worktree, dan pull request melalui GitHub CLI.

Untuk Pipeline dengan cabang per issue, periksa hasil gabungan di `dev/<blueprint>`. Setelah kartu selesai, Jarwo membersihkan direktori kerja kartu dan mempertahankan cabang issue. Pemilik dapat membuka satu pull request dari cabang integrasi melalui panel Worktree. **Kartu Selesai belum berarti perubahan masuk ke cabang utama atau sudah dirilis.**

## 9. Fitur lintas proyek

| Menu | Fungsi |
|---|---|
| Pemakaian | Memantau kuota paket Claude Code dan Codex serta token harian bila data tersedia. Data batas paket Claude Code bergantung pada kolektor status Jarwo Buddy. |
| Setelan → Bahasa | Mengatur bahasa antarmuka dan instruksi. |
| Setelan → Model & kunci | Mengatur integrasi model, kunci Jev, dan batas token harian. |
| Setelan → Hemat token | Mengaktifkan atau menonaktifkan RTK dan Ponytail untuk CLI agen. |
| Setelan → Plugin | Mengelola ekstensi dari daftar Orca, repositori Git tim, atau folder lokal. |
| Setelan → Gaya desain | Mengelola pilihan gaya untuk kebutuhan tampilan saat wawancara Spec. |
| Remote | Menghubungkan ponsel ke sesi desktop atau membuka sesi SSH ke mesin lain dalam jaringan Tailscale. |

Untuk akses ponsel, aktifkan server dan Tailscale Serve di **Remote**, lalu pindai QR pairing menggunakan Jarwo Terminal Mobile. Aplikasi desktop mandiri memakai alamat `wss://<pc>.<tailnet>.ts.net:8443/` yang secara bawaan diteruskan ke `127.0.0.1:47822`. Gunakan QR milik Jarwo Terminal karena Jarwo Buddy memiliki pairing terpisah.

## 10. Penyimpanan dan referensi implementasi

| Lokasi | Isi |
|---|---|
| `docs/spec/<blueprint>/` | Dokumen Markdown, `spec.json` untuk rencana dan jawaban, serta `pipeline.json` untuk review, kartu, dan progres |
| `.jarwo/orchestration.json` | Aturan agen untuk workspace |
| `.jarwo/tasks/` | Instruksi tugas untuk sesi agen |
| `.jarwo/handoff/` | Ringkasan untuk perpindahan antar-CLI |
| `.jarwo/diagrams/` | Diagram proyek |
| `~/.jarwo/worktrees/<repo>/` | Direktori kerja terpisah yang dibuat Jarwo |
| `%LOCALAPPDATA%\JarwoTerminal` | Data lokal aplikasi di Windows |
| `~/.local/share/jarwo-terminal` dan `~/.config/jarwo-terminal` | Data dan konfigurasi aplikasi di Linux |

Antarmuka TypeScript mengirim perintah melalui Tauri ke backend Rust. Backend menjalankan CLI di terminal, mengelola berkas proyek, dan mengatur antrean. Proses pendamping `jarwo-terminal-hook` meneruskan kejadian hook dan panggilan MCP ke aplikasi. Pratinjau browser memakai data contoh sehingga pengujian integrasi CLI memerlukan aplikasi desktop.

Untuk penelusuran lebih lanjut, lihat [panduan instalasi](../README.md), [arsitektur](ARCHITECTURE.md), [modul antarmuka](../apps/jarwo-terminal/ui/src/domains/), [sesi](../apps/jarwo-terminal/src/domains/session/), [Spec](../apps/jarwo-terminal/src/domains/spec/), [Pipeline dan orkestrasi](../apps/jarwo-terminal/src/domains/pipeline/), [QA](../apps/jarwo-terminal/src/domains/qa/), dan [relay MCP dan hook](../apps/jarwo-terminal-hook/).
