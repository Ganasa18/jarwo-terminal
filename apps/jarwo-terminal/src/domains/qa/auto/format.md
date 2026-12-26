Plan for an automatic web test (uji_fitur, aksi mulai, rencana). You give the goal, the made-up data and what proves each scenario; the runner finds the fields and buttons itself. Never give selectors or clicks.

{
  "tujuan": "what the whole test is for",
  "url": "http://127.0.0.1:3000/merchants",     the test environment; only its origin (and those in "izin") can be reached
  "izin": ["http://127.0.0.1:4000"],              more origins the app calls
  "versi": "1.4.0",                               the app's version, when known
  "data": {                                       made-up data, by name; name it like the field on the page
    "username": { "nilai": "tester" },
    "password": { "env": "UJI_SANDI" },           a secret: from the environment, or "nilai" with "rahasia": true
    "merchantName": { "nilai": "Toko {acak}", "alias": ["Nama merchant"] },   {acak}: this run's own letters, {angka}: its own 8 digits
    "phone": { "nilai": "08{angka}" }
  },
  "paralel": 2,                                   1 to 4 scenarios at once
  "asumsi": ["phone numbers must be unique"],     what you assumed about the business and could not check
  "skenario": [{
    "nama": "Create a merchant",
    "jenis": "fungsional",                        fungsional, negatif, regresi, visual, jelajah (visits every page, changes nothing) or keandalan (may retry once after a server failure)
    "tujuan": "Create a new merchant",            in the words the app uses for its buttons and menus
    "mulai": "/merchants",                        where it starts
    "masuk": { "mulai": "/login", "tujuan": "Sign in", "data": ["username", "password"], "selesai": "Sign out" },   selesai: text that shows once signed in
    "data": ["merchantName", "phone"],            what it fills in
    "kosongkan": [],                              what it leaves empty on purpose
    "boleh_ubah": true,                           it saves, sends or deletes in the test app; to delete, the goal must also say so (delete, remove, hapus) and name what
    "setelah": [],                                scenarios that must pass first; those share the same data
    "kunci": "",                                  scenarios with the same key never run together
    "layar": [390, 844],                          default 1440 x 900
    "gangguan": [{ "path": "/api/merchants", "metode": "POST", "aksi": "gagal", "status": 503, "kali": 1 }],   aksi: gagal, lambat (ms) or putus
    "periksa": [ ... ]                            required, except for jelajah
  }]
}

periksa, what proves it ("nama" is its title, "wajib": false makes it a note, {merchantName} is filled in):
  { "jenis": "teks", "teks": "{merchantName}", "ada": true, "di": "/merchants", "muat_ulang": true }   text on the page, opened or loaded anew first when di or muat_ulang say so
  { "jenis": "url", "teks": "/merchants" }
  { "jenis": "nilai", "kolom": "Phone", "teks": "{phone}" }, { "jenis": "aktif", "kolom": "Save", "ada": false }
  { "jenis": "ditolak", "kolom": "Phone", "teks": "required" }   the field is refused, with this message
  { "jenis": "baris", "jumlah": 1, "teks": "{merchantName}" }    rows of the page's tables
  { "jenis": "jaringan", "metode": "POST", "path": "/api/merchants", "status": 201, "jumlah": 1 }
  { "jenis": "api", "path": "/api/merchants?q={phone}", "jalur": "/items", "berisi": { "phone": "{phone}" }, "jumlah": 1 }   GET with the page's session
  { "jenis": "tanpa_galat" }, { "jenis": "tata_letak" }          no script or server errors; nothing off the screen or cut
A scenario that only looks (no data, no boleh_ubah) needs a sign that its page is open: "di" on every check, or a teks or url check beside them.

Saving is only proven by api, or by text after muat_ulang: a success message alone is not. Results: PASS, FAIL (the app is wrong), BLOCKED (environment, or a check only a person may pass), INCONCLUSIVE (no proof either way, or nobody knew the next step: then the message lists what the page offered; make the goal's words clearer or split the scenario), TIMEOUT, CANCELLED. laporan.md and laporan.json land in the run's folder.
Use only an environment, accounts and data meant for testing. Optional: "batas" { langkah, detik, tanya, token, biaya, gagal_beruntun, keadaan_berulang, pemulihan, kandidat }, "ambang" { langsung, periksa, amati }, "penyedia" (order of deciders: ingatan, aturan, jev).
