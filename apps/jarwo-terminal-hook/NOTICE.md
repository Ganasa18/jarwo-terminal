# jarwo-terminal-hook — pemberitahuan pihak ketiga

Relay ini diadaptasi dari **Coucou** (https://github.com/Louis-CFM/coucou,
folder `windows/hook`, commit `98a767c468073905a04b0a1c612b25d9e407cd29`),
Copyright (c) 2026 Louis Raillé, berlisensi MIT — teks lisensi lengkap di
`LICENSE-COUCOU`.

Yang diambil hanya kode sumber (MIT). Nama "Coucou", "Mochi", karakter dan
artwork-nya **tidak** termasuk lisensi MIT (lihat LICENSE-ASSETS.md di repo
Coucou) dan tidak dipakai di Jarwo Terminal.

Perubahan untuk Jarwo: nama pipe `\\.\pipe\jarwo-terminal-<SID>`, field
`jarwo_agent` / `jarwo_diff_truncated`, pesan penolakan "Denied from Jarwo",
tanpa mode status line dan tanpa transport Linux.
