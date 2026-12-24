"""What Jev adds to the plain rules, measured on the merchant app:

    python bench.py <jarwo-terminal.exe> [repeats]

The same goals, in words the app does not use, walked with rules only, with
rules and then Jev, and with Jev alone. Needs the owner's Jev key in Jarwo;
only the made-up pages of app.py are sent. Prints a table, writes bench.json.
"""
import json
import os
import sys

import run as r

REPEATS = int(sys.argv[2]) if len(sys.argv) > 2 else 3
WAYS = ["aturan", "aturan,jev", "jev"]
NEW = ["merchantName", "phone", "category"]
GOALS = [
    r.scenario("Digit telepon", "Find out how many digits a phone number may have", [{"jenis": "teks", "teks": "8 to 14 digits"}]),
    r.scenario("Angka per kategori", "See the figures for each category", [{"jenis": "teks", "teks": "Merchants per category"}]),
    r.scenario("Isi daftar berikutnya", "Show the older entries of the list", [{"jenis": "teks", "teks": "Page 2 of 2"}]),
    r.scenario("Daftarkan toko", "Onboard a shop", [{"jenis": "teks", "teks": "created"}, {"jenis": "api", "path": "/api/merchants?q={phone}", "jalur": "/total", "jumlah": 1}], data=NEW, boleh_ubah=True),
    r.scenario("Buat merchant", "Create a new merchant", [{"jenis": "teks", "teks": "created"}, {"jenis": "api", "path": "/api/merchants?q={phone}", "jalur": "/total", "jumlah": 1}], data=NEW, boleh_ubah=True),
    # Written after the engine was last changed: it was not tuned on these.
    r.scenario("Hubungi bantuan", "Learn how to reach the support team", [{"jenis": "teks", "teks": "Write to support"}]),
    r.scenario("Temukan toko", "Locate the shop Seed 05", [{"jenis": "baris", "jumlah": 1, "teks": "Seed 05"}, {"jenis": "baris", "jumlah": 1}], data=["wanted"]),
    r.scenario("Daftarkan perusahaan", "Enroll a company", [{"jenis": "teks", "teks": "created"}, {"jenis": "api", "path": "/api/merchants?q={phone}", "jalur": "/total", "jumlah": 1}], data=["merchantName", "phone", "company", "taxNumber"], boleh_ubah=True),
    # What cannot be done here: the only right end is not passing.
    r.scenario("Tidak ada caranya", "Export the merchants to a spreadsheet file", [{"jenis": "teks", "teks": "Export finished"}]),
]


HELD = ["Hubungi bantuan", "Temukan toko", "Daftarkan perusahaan"]
DATA = {**r.PLAN["data"], "wanted": {"nilai": "Seed 05", "alias": ["search"]}, "company": {"nilai": "Company", "alias": ["category"]}, "taxNumber": {"nilai": "99{angka}"}}


def middle(v, p):
    v = sorted(v)
    return round(v[max(0, -(-len(v) * p // 100) - 1)]) if v else None


table = []
for way in WAYS:
    done, steps, asks, cost, tokens, times, wrong, ranks, troubles = {}, 0, [], 0.0, 0, [], 0, [], {}
    for n in range(REPEATS):
        r.reset(seed=7)
        out = r.run(r.plan(skenario=GOALS, data=DATA, paralel=1), "--tanpa-ingatan", "--tanpa-ulang", who=way, watch=n == 0)
        rep = out["report"]
        for s in rep["skenario"]:
            done.setdefault(s["nama"], []).append(s["hasil"])
            steps += len(s["langkah"])
            ranks += [d["peringkat"] for d in s["langkah"] if d["oleh"] == "jev"]
            if s["nama"] == "Tidak ada caranya" and s["hasil"] == "PASS":
                wrong += 1
        asks += rep["tanya"]
        cost += rep["terpakai"]["biaya"]
        tokens += rep["terpakai"]["token"]
        times.append(rep["ms"] / 1000)
        for k, v in rep["hitungan"].items():
            if k.startswith("jev_"):
                troubles[k] = troubles.get(k, 0) + v
    can = [x for n, h in done.items() if n != "Tidak ada caranya" for x in h]
    held = [x for n in HELD for x in done[n]]
    ms = [a["ms"] for a in asks]
    row = {"penentu": way, "selesai": can.count("PASS"), "dari": len(can), "selesai_tujuan_baru": held.count("PASS"), "dari_tujuan_baru": len(held), "lulus_palsu": wrong, "langkah": steps, "tanya": len(asks), "jev_ms_p50": middle(ms, 50), "jev_ms_p95": middle(ms, 95),
           "token": tokens, "biaya_usd": round(cost, 6), "detik_per_jalan": round(sum(times) / len(times), 1), "gangguan": troubles, "peringkat_pilihan_jev": ranks, "per_tujuan": done}
    table.append(row)
    print(f"{way:12} selesai {row['selesai']}/{row['dari']} (tujuan baru {held.count('PASS')}/{len(held)}) · lulus palsu {wrong} · {len(asks)} tanya · p50 {row['jev_ms_p50']} ms · p95 {row['jev_ms_p95']} ms · {tokens} token · ${cost:.5f} · {row['detik_per_jalan']} detik/jalan {troubles or ''}", flush=True)
    for n, h in done.items():
        print(f"    {n}: {' '.join(h)}", flush=True)
    for a in asks if way == "aturan,jev" else []:
        print(f"    [{a['skenario']}] {a['pilihan']} · {a['peluang']:.2f} · {a['ms']} ms", flush=True)
with open(os.path.join(os.environ.get("JARWO_UJI_DIR") or ".", "bench.json"), "w", encoding="utf8") as f:
    json.dump(table, f, indent=1, ensure_ascii=False)
rules, both = table[0], table[1]
r.check("Aturan + Jev menyelesaikan lebih banyak dari aturan saja", both["selesai"] > rules["selesai"], f"{both['selesai']} dibanding {rules['selesai']} dari {both['dari']}")
r.check("Yang mustahil tidak pernah dilaporkan lulus", all(t["lulus_palsu"] == 0 for t in table), "")
r.check("Kata sandi uji tidak ikut di laporan", not any(r.SECRET in s for s in r.SEEN), f"{len(r.SEEN)} jalan")
sys.exit(1 if r.FAILED else 0)
