//! A question in Indonesian about code written in English: its words in
//! English, from a small list of words programmers use. No model and nothing
//! sent anywhere; a word not listed stays as it is.

use std::collections::HashMap;
use std::sync::OnceLock;

/// Words that say nothing about a file.
const EMPTY: &[&str] = &[
    "yang", "dan", "atau", "di", "ke", "dari", "untuk", "pada", "dengan", "ini", "itu", "adalah", "apa", "apakah", "siapa", "mana", "bagaimana", "kenapa",
    "mengapa", "kapan", "cara", "saat", "ketika", "jika", "bila", "kalau", "agar", "supaya", "oleh", "dalam", "akan", "sudah", "belum", "bisa", "dapat",
    "harus", "perlu", "juga", "saja", "lagi", "setelah", "sebelum", "sampai", "setiap", "tiap", "sebuah", "satu", "para", "sesuai", "tentang", "terjadi",
];

/// Root words, by what they are in code and its comments.
const WORDS: &str = "
akses access|akun account|alamat address|alat tool|alur flow|ambil fetch|antar deliver|antre queue|antrean queue|aplikasi app|atur settings|aturan rule
baca read|bagi share|bahasa language|banding compare|baris line|batal cancel|batas limit|bayar payment|berkas file|beri give|biaya cost|bagian part|blokir blocked
buat create|buka open|bukti evidence|buang drop|cabang branch|cadang backup|cari search|catat note|catatan note|cek check|cetak print|cocok match|coba retry
daftar list|dasar base|data data|desain design|deteksi detect|dokumen document|duplikat duplicate|folder folder|fungsi function
gabung merge|gagal fail|galat error|gambar image|ganti replace|geser drag|gulir scroll|guna use|pengguna user
hak permission|halaman page|hapus delete|harga price|hasil result|hemat save|hitung count|hubung connect|huruf font|ingat memory|ikon icon|impor import|isi content|izin permission
jadwal schedule|jalan run|jaring network|jawab answer|jendela window|jenis kind|judul title|jumlah total|kabar notify|kanvas canvas|kartu card|kata word|kecil small|kelola manage
kerja work|ketik type|kirim send|klik click|kode code|kolom column|kontrak contract|koneksi connection|konflik conflict|kosong empty|kriteria criteria|kunci key|kunjung visit|kurang less
lacak track|lampir attach|langganan subscription|lanjut continue|lapor report|layar screen|lebar width|lewat skip|lihat view|log log|lokasi location|luar outside
masuk login|matikan disable|memori memory|menu menu|minta request|model model|muat load|mulai start|nama name|naskah script|nilai value|nyala enable
obrol chat|otomatis automatic|orkestrasi orchestration|paket package|panggil call|papan board|pasang install|pecah split|periksa check|perintah command|peringatan warning|percakapan transcript
perbarui update|baru new|pesan message|pilih select|pindah move|potong truncate|produk product|proses process|proyek project|pulih recovery|putus decide|putusan decision
rancang design|rahasia secret|rekam recording|rencana plan|reset reset|riwayat history|ruang space|rusak broken|salin copy|sambung connect|sandi password|selesai done|sembunyi hide
sesi session|simpan save|sinkron sync|surat mail|susun arrange|tabel table|tahap stage|tampil show|tanda mark|tanggal date|tanya question|tema theme|tempel paste|terjemah translate
terima accept|tes test|uji test|tinggi height|tinjau review|tingkat level|tolak reject|tombol button|tugas task|tulis write|tunda defer|tunggu wait|tutup close
ubah change|ukur size|ulang retry|unduh download|unggah upload|urut order|usul propose|versi version|waktu time|warna color
";

fn list() -> &'static HashMap<&'static str, &'static str> {
    static LIST: OnceLock<HashMap<&str, &str>> = OnceLock::new();
    LIST.get_or_init(|| WORDS.split(['|', '\n']).filter_map(|pair| pair.trim().split_once(' ')).collect())
}

/// `menyimpan`, `disimpan`, `penyimpanan` → `simpan`: the listed root a word is made from.
fn english(word: &str) -> Option<&'static str> {
    let list = list();
    if let Some(found) = list.get(word) {
        return Some(found);
    }
    // A prefix can swallow the root's first letter: menyimpan, memilih, menulis, mengirim.
    const PREFIXES: &[(&str, &str)] = &[
        ("menge", ""), ("meny", "s"), ("meng", ""), ("meng", "k"), ("mem", ""), ("mem", "p"), ("men", ""), ("men", "t"), ("me", ""),
        ("penge", ""), ("peny", "s"), ("peng", ""), ("peng", "k"), ("pem", ""), ("pem", "p"), ("pen", ""), ("pen", "t"), ("per", ""), ("pe", ""),
        ("di", ""), ("ter", ""), ("ber", ""), ("ke", ""), ("", ""),
    ];
    const SUFFIXES: &[&str] = &["", "kan", "an", "i", "nya"];
    let mut tries = PREFIXES.iter().filter_map(|(prefix, first)| Some((word.strip_prefix(prefix)?, first))).flat_map(|(rest, first)| {
        SUFFIXES.iter().filter_map(move |s| rest.strip_suffix(s)).map(move |root| format!("{first}{root}"))
    });
    tries.find_map(|root| (root.len() >= 3).then(|| list.get(root.as_str())).flatten().copied())
}

/// The terms with their English words instead, without the empty ones. None
/// when nothing was translated: an English question, or only names.
pub fn translated(terms: &[String]) -> Option<Vec<String>> {
    let mut any = false;
    let mut out: Vec<String> = Vec::new();
    for term in terms.iter().filter(|t| !EMPTY.contains(&t.as_str())) {
        let word = english(term).inspect(|e| any |= *e != term).unwrap_or(term);
        if !out.iter().any(|w| w == word) {
            out.push(word.to_string());
        }
    }
    any.then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_found_behind_their_prefixes() {
        let to = |q: &str| translated(&super::super::query_terms(q)).map(|t| t.join(" "));
        assert_eq!(to("cara menyimpan kunci Jev").as_deref(), Some("save key jev"));
        assert_eq!(to("penghapusan cabang yang digabungkan").as_deref(), Some("delete branch merge"));
        assert_eq!(to("memilih, menulis, mengirim, pencarian").as_deref(), Some("select write send search"));
        assert_eq!(to("two devices deciding at once"), None);
        assert_eq!(to("issueSchedule"), None);
    }
}
