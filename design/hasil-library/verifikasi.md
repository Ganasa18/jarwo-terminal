# Verifikasi pustaka desain per platform dan impor

Rancangan v1 disetujui pemilik sebelum implementasi pada 2 Desember 2026.
Hasil lima layar dikirim ke HP melalui `tampilkan_desain`, jenis `hasil`.
ID hasil `1796214735590-library-desain-per-platform-dan-impor`.

## Perubahan

- Mobile mencakup tag phone/tablet dan Desktop mencakup web/desktop. Gambar dengan kedua kelompok tampil pada keduanya. Gambar tanpa platform tetap dapat ditemukan pada Belum dikelompokkan.
- Platform, kategori, sumber, pencarian nama/tag/pembuat dan pengurutan dapat digabung. Kartu menampilkan nama, badge platform dan kategori.
- Impor beberapa PNG/JPG/WebP melalui pemilih file, drop atau clipboard dengan pratinjau dan nama/platform/kategori per gambar. Impor yang berhasil tidak diulang saat gambar gagal dicoba lagi.
- Detail, penyuntingan, referensi kanvas, bank referensi, lightbox dan drag dipertahankan. Cache Inspector diperbarui setelah impor.
- Penyimpanan diserialkan terhadap sinkronisasi bank, indeks/gambar ditulis atomik, dan rollback memakai backup disk.

## Hasil pemeriksaan

- `npm run build` berhasil, termasuk TypeScript.
- `node --import tsx --test scripts/draw-library.test.ts scripts/i18n.test.ts` berhasil 10/10.
- `cargo test --offline` dalam `apps/jarwo-terminal` berhasil 117/117, termasuk delapan tes penyimpanan pustaka.
- Seluruh tes UI berhasil 110/114. Empat kegagalan berikut sudah ada sebelum perubahan pustaka, pada draw-concepts/draw-ops. Log lengkap tersimpan di `ui-tests.log`.
  - a reference's palette becomes tokens that read, in its own look first
  - single page: a switch for each mode, starting light
  - a style direction fills the tokens; a copy of a screen sits beside it for a variation
  - references the owner marked are read-only to the agent and need a brief before new screens
- `git -c core.whitespace=cr-at-eol diff --check` berhasil.
- Review terpisah UI dan penyimpanan selesai tanpa temuan konkret tersisa.

## Pemeriksaan browser

Komponen aplikasi diuji dengan SampleBackend dan salinan 39 referensi lokal, terdiri dari 28 Mobile dan 11 Desktop. Pengujian tidak mengubah pustaka produksi.

- Filter Mobile + Finance + nama menghasilkan referensi yang sesuai. Pencarian pembuat bank tetap bekerja.
- PNG/WebP multi-gambar dapat disimpan dengan platform dan kategori berbeda. JPEG dengan MIME kosong dikenali berdasarkan ekstensi. Gambar rusak dan berkas teks menampilkan kesalahan.
- Pilihan platform wajib diisi. Keduanya menempatkan gambar pada dua kelompok.
- Simulasi kegagalan kedua dari dua gambar menghasilkan satu simpan berhasil. Retry menghasilkan total dua gambar, dengan tiga percobaan simpan dan tanpa duplikat.
- Escape saat menyimpan tidak menutup dialog. Fokus bertahan setelah memilih platform dengan Enter dan Shift+Tab dari tombol pertama kembali ke kontrol terakhir dialog.
- Impor dari dialog aplikasi biasa lalu Use as reference menghasilkan lapisan referensi dengan Save to library aktif dan tanpa peringatan referensi dihapus.
- Tema terang/gelap, bahasa Indonesia/English dan lebar jendela 1440/1024/800 diperiksa. Detail dan impor tidak meluap horizontal.

## Build Windows

`scripts/build-windows.ps1` berhasil. Executable final berada di `apps/jarwo-terminal/target/release/jarwo-terminal.exe`, dibangun 2 Desember 2026 pukul 19.28.46 WIB.
ConPTY tersedia, relay terpasang dan pemeriksaan MCP tools berhasil.
Proses Jarwo yang sedang berjalan dipertahankan. UI baru digunakan pada pembukaan aplikasi berikutnya.

Fixture browser sementara dihapus setelah pemeriksaan. Screenshot hasil tersimpan bersama laporan ini.
