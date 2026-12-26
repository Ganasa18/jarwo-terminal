//! What a scenario's outcome is, read from the app: the page as it is now, the
//! page loaded anew, the app's own API, the requests it made. The one who
//! acted has no say in it, and what could not be read is never a pass.

use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};

use super::plan::{Check, Data, Plan};
use super::tab::{Request, Tab};
use crate::domains::qa::page::{list, s};

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case", tag = "status", content = "terlihat")]
pub enum Verdict {
    Ya(String),
    Tidak(String),
    /// It could not be seen: no evidence either way.
    TakTerlihat(String),
}

#[derive(Clone, Debug, Serialize)]
pub struct Checked {
    pub nama: String,
    pub jenis: String,
    pub wajib: bool,
    pub harapan: String,
    #[serde(flatten)]
    pub hasil: Verdict,
}

fn flat(t: &str) -> String { t.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase() }
fn short(t: &str) -> String { let t = t.split_whitespace().collect::<Vec<_>>().join(" "); if t.chars().count() > 160 { t.chars().take(159).collect::<String>() + "…" } else { t } }

/// The field a check means: by its name, else the one that has the name in it.
fn field<'a>(page: &'a Value, name: &str) -> Option<&'a Value> {
    let all: Vec<&Value> = page["elements"].as_array()?.iter().filter(|e| !s(e, "name").is_empty()).collect();
    let want = flat(name);
    all.iter().find(|e| flat(s(e, "name")).trim_end_matches([' ', '*', ':']) == want).or_else(|| all.iter().find(|e| flat(s(e, "name")).contains(&want))).copied()
}

/// What a person reads on the page for a failed text check.
fn said(page: &Value) -> String {
    let m = list(page, "messages");
    if !m.is_empty() { return format!("halaman berkata: {}", short(&m.join(" | "))); }
    let h = list(page, "headings");
    if h.is_empty() { format!("halaman {}", s(page, "url").split('?').next().unwrap_or_default()) } else { format!("halaman \"{}\"", short(&h.join(" | "))) }
}

/// A check that this page and these requests can answer. `asked`: something was
/// sent or pressed, so an empty field had its chance to be refused.
pub fn judge(c: &Check, page: &Value, requests: &[Request], errors: &[String], data: &Data, asked: bool) -> Verdict {
    let want = data.fill(&c.teks);
    let there = c.there();
    let told = |found: bool, yes: String, no: String| if found == there { Verdict::Ya(if found { yes } else { no }) } else { Verdict::Tidak(if found { yes } else { no }) };
    match c.jenis.as_str() {
        "teks" => {
            let text = flat(s(page, "text"));
            let found = text.contains(&flat(&want)) || list(page, "messages").iter().any(|m| flat(m).contains(&flat(&want)));
            told(found, format!("ada \"{want}\""), format!("tidak ada \"{want}\"; {}", said(page)))
        }
        "url" => told(s(page, "url").contains(&want), format!("alamat {}", s(page, "url")), format!("alamat {}", s(page, "url"))),
        "nilai" | "aktif" | "ditolak" => {
            let Some(e) = field(page, &c.kolom) else { return Verdict::TakTerlihat(format!("kolom \"{}\" tidak ada di halaman", c.kolom)) };
            match c.jenis.as_str() {
                "nilai" => { let v = s(e, "value"); told(flat(v) == flat(&want), format!("isinya \"{v}\""), format!("isinya \"{v}\"")) }
                "aktif" => told(e["disabled"] != true, "aktif".into(), "nonaktif".into()),
                _ => {
                    // The app's message, or the browser holding back a needed field left empty.
                    let why = e["invalid"].as_str().map(String::from).or_else(|| (e["invalid"] == true).then(|| "tanpa pesan".into())).or_else(|| (asked && e["missing"] == true).then(|| "browser menahan: wajib diisi".into()));
                    let found = why.as_ref().is_some_and(|w| want.is_empty() || flat(w).contains(&flat(&want)));
                    told(found, format!("ditolak: {}", why.clone().unwrap_or_default()), why.map_or("tidak ditolak".into(), |w| format!("ditolak dengan pesan lain: {w}")))
                }
            }
        }
        "baris" => {
            let rows = list(page, "rows").into_iter().filter(|r| want.is_empty() || flat(r).contains(&flat(&want))).count() as u64;
            let n = c.jumlah.unwrap_or(1);
            told(rows == n, format!("{rows} baris"), format!("{rows} baris, seharusnya {n}"))
        }
        "jaringan" => {
            let path = data.fill(&c.path);
            let same: Vec<&Request> = requests.iter().filter(|r| r.path.contains(&path) && (c.metode.is_empty() || r.metode.eq_ignore_ascii_case(&c.metode))).collect();
            let hits = same.iter().filter(|r| c.status.is_none_or(|x| r.status == x)).count() as u64;
            let seen = if same.is_empty() { format!("tidak ada permintaan {} {path}", c.metode) } else { same.iter().map(|r| format!("{} {} → {}", r.metode, r.path, r.status)).collect::<Vec<_>>().join(", ") };
            told(c.jumlah.map_or(hits > 0, |n| hits == n), short(&seen), short(&seen))
        }
        "tanpa_galat" => {
            // An answer below 500 is the app saying no, which other checks judge.
            let mut bad: Vec<String> = errors.iter().filter(|e| !(e.starts_with("network:") && (e.contains("status of 4") || e.contains("ERR_BLOCKED_BY_CLIENT")))).cloned().collect();
            bad.extend(requests.iter().filter(|r| r.status >= 500 || r.status == 0).map(|r| format!("{} {} → {}", r.metode, r.path, if r.status == 0 { "tidak dijawab".into() } else { r.status.to_string() })));
            if bad.is_empty() { Verdict::Ya("tidak ada galat".into()) } else { Verdict::Tidak(short(&data.redact(&bad.join(" | ")))) }
        }
        "tata_letak" => { let l = list(page, "layout"); if l.is_empty() { Verdict::Ya("tidak ada yang keluar layar atau terpotong".into()) } else { Verdict::Tidak(short(&l.join(" | "))) } }
        _ => Verdict::TakTerlihat("bukan pemeriksaan halaman".into()),
    }
}

/// An answer of the app's API against what is expected of it.
fn api(c: &Check, status: u16, body: &Value, data: &Data) -> Verdict {
    let path = data.fill(&c.path);
    if let Some(want) = c.status { if status != want { return Verdict::Tidak(format!("{} → {status}, seharusnya {want}", path)); } }
    if status != 200 && c.status.is_none() { return Verdict::TakTerlihat(format!("{} → {status}", path)); }
    let Some(at) = (if c.jalur.is_empty() { Some(body) } else { body.pointer(&c.jalur) }) else { return Verdict::TakTerlihat(format!("{} tidak punya {}", path, c.jalur)) };
    let fits = |v: &Value| c.berisi.iter().all(|(k, want)| {
        let want = match want { Value::String(t) => json!(data.fill(t)), w => w.clone() };
        v[k.as_str()] == want
    });
    match at {
        Value::Array(all) => {
            let n = all.iter().filter(|v| fits(v)).count() as u64;
            let want = c.jumlah.unwrap_or(1);
            if (n == want) == c.there() { Verdict::Ya(format!("{n} data tersimpan")) } else { Verdict::Tidak(format!("{n} data tersimpan, seharusnya {want}")) }
        }
        Value::Number(n) if c.jumlah.is_some() => if (n.as_u64() == c.jumlah) == c.there() { Verdict::Ya(format!("{n} data tersimpan")) } else { Verdict::Tidak(format!("{n} data tersimpan, seharusnya {}", c.jumlah.unwrap_or(0))) },
        Value::Object(_) if !c.berisi.is_empty() => if fits(at) == c.there() { Verdict::Ya("isinya sesuai".into()) } else { Verdict::Tidak("isinya berbeda".into()) },
        _ => Verdict::TakTerlihat(format!("{}: bentuk jawaban tidak dikenal", path)),
    }
}

/// In words, for the report.
fn expected(c: &Check, data: &Data) -> String {
    let no = if c.there() { "" } else { "tidak " };
    let (what, path) = (data.fill(&c.teks), data.fill(&c.path));
    let t = match c.jenis.as_str() {
        "teks" => format!("{no}tampil \"{what}\""),
        "url" => format!("{no}berada di alamat {what}"),
        "nilai" => format!("kolom {} {no}berisi \"{what}\"", c.kolom),
        "aktif" => format!("{} {no}aktif", c.kolom),
        "ditolak" => format!("kolom {} {no}ditolak{}", c.kolom, if what.is_empty() { String::new() } else { format!(" dengan \"{what}\"") }),
        "baris" => format!("{no}{} baris{}", c.jumlah.unwrap_or(1), if what.is_empty() { String::new() } else { format!(" berisi \"{what}\"") }),
        "jaringan" => format!("{no}{} {path} {}{}", c.metode, c.status.map(|x| format!("→ {x} ")).unwrap_or_default(), c.jumlah.map(|n| format!("{n} kali")).unwrap_or_default()),
        "api" => format!("{path} {no}menyimpan {}", c.jumlah.map_or("data yang sesuai".into(), |n| format!("tepat {n} data"))),
        "tanpa_galat" => "tanpa galat di browser dan jaringan".into(),
        _ => "semua muat di layar".into(),
    };
    data.redact(&format!("{}{}", t.trim(), if c.muat_ulang { " setelah halaman dimuat ulang" } else { "" }))
}

pub fn result(c: &Check, v: Verdict, data: &Data) -> Checked {
    let clean = |t: String| data.redact(&t);
    let hasil = match v { Verdict::Ya(t) => Verdict::Ya(clean(t)), Verdict::Tidak(t) => Verdict::Tidak(clean(t)), Verdict::TakTerlihat(t) => Verdict::TakTerlihat(clean(t)) };
    Checked { nama: data.redact(&data.fill(&c.title())), jenis: c.jenis.clone(), wajib: c.wajib, harapan: expected(c, data), hasil }
}

/// All of a scenario's checks, in their order: first the page as it was left,
/// then those that need it opened or loaded anew.
pub async fn all(tab: &Tab, plan: &Plan, checks: &[Check], met: &[bool], data: &Data, asked: bool) -> Vec<Checked> {
    let (requests, errors) = { let n = tab.net.lock().unwrap(); (n.done.clone(), n.errors.clone()) };
    let mut out: Vec<Option<Checked>> = vec![None; checks.len()];
    let left = tab.state(200).await;
    let moves = |c: &Check| c.muat_ulang || !c.di.is_empty();
    for (i, c) in checks.iter().enumerate().filter(|(_, c)| c.jenis != "api" && !moves(c)) {
        let v = match (&left, met.get(i) == Some(&true)) {
            (_, true) => Verdict::Ya("tampil setelah aksi".into()),
            (Ok(page), _) => judge(c, page, &requests, &errors, data, asked),
            (Err(e), _) => Verdict::TakTerlihat(e.clone()),
        };
        out[i] = Some(result(c, v, data));
    }
    for (i, c) in checks.iter().enumerate().filter(|(_, c)| c.jenis == "api") {
        let v = match tab.get(&plan.at(&data.fill(&c.path))).await { Ok((status, body)) => api(c, status, &body, data), Err(e) => Verdict::TakTerlihat(e) };
        out[i] = Some(result(c, v, data));
    }
    for (i, c) in checks.iter().enumerate().filter(|(_, c)| c.jenis != "api" && moves(c)) {
        let opened = async {
            if !c.di.is_empty() { tab.go(&plan.at(&data.fill(&c.di))).await?; }
            if c.muat_ulang { tab.reload().await?; }
            Ok::<(), String>(())
        }.await;
        let v = match opened { Ok(()) => until(tab, c, data, asked).await, Err(e) => Verdict::TakTerlihat(e) };
        out[i] = Some(result(c, v, data));
    }
    out.into_iter().flatten().collect()
}

/// The check on the live page, with time for a list that is still coming.
async fn until(tab: &Tab, c: &Check, data: &Data, asked: bool) -> Verdict {
    let mut last = Verdict::TakTerlihat("halaman tidak terbaca".into());
    for _ in 0..12 {
        match tab.state(200).await {
            Ok(page) => {
                let (requests, errors) = { let n = tab.net.lock().unwrap(); (n.done.clone(), n.errors.clone()) };
                last = judge(c, &page, &requests, &errors, data, asked);
                if matches!(last, Verdict::Ya(_)) { return last; }
            }
            Err(e) => last = Verdict::TakTerlihat(e),
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
    last
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(v: Value) -> Check { serde_json::from_value(v).unwrap() }
    fn yes(c: Value, page: &Value) -> bool { matches!(judge(&check(c), page, &[], &[], &Data::default(), false), Verdict::Ya(_)) }

    fn page() -> Value {
        json!({ "url": "http://a/merchants?page=2", "text": "Merchants\n Toko   Maju\nPhone is required", "messages": ["Saved"], "headings": ["Merchants"], "rows": ["Toko Maju 081", "Toko Jaya 082"], "layout": [],
            "elements": [{ "id": "e1", "role": "input", "name": "Phone number *", "value": "", "missing": true }, { "id": "e2", "role": "input", "name": "Phone", "value": "081", "invalid": "Already used" }, { "id": "e3", "role": "button", "name": "Save", "disabled": true }] })
    }

    #[test]
    fn the_page_answers_and_what_is_not_there_is_no_answer() {
        let p = page();
        assert!(yes(json!({ "jenis": "teks", "teks": "toko maju" }), &p) && yes(json!({ "jenis": "teks", "teks": "saved" }), &p));
        assert!(!yes(json!({ "jenis": "teks", "teks": "toko mundur" }), &p) && yes(json!({ "jenis": "teks", "teks": "toko mundur", "ada": false }), &p));
        assert!(yes(json!({ "jenis": "baris", "jumlah": 1, "teks": "maju" }), &p) && !yes(json!({ "jenis": "baris", "jumlah": 1 }), &p));
        assert!(yes(json!({ "jenis": "ditolak", "kolom": "phone", "teks": "already" }), &p) && !yes(json!({ "jenis": "ditolak", "kolom": "phone", "teks": "required" }), &p));
        assert!(yes(json!({ "jenis": "aktif", "kolom": "Save", "ada": false }), &p));
        for c in [json!({ "jenis": "nilai", "kolom": "Email", "teks": "x" }), json!({ "jenis": "aktif", "kolom": "Email", "ada": false })] {
            assert!(matches!(judge(&check(c), &p, &[], &[], &Data::default(), false), Verdict::TakTerlihat(_)));
        }
    }

    #[test]
    fn an_empty_needed_field_is_refused_only_after_a_try() {
        let c = check(json!({ "jenis": "ditolak", "kolom": "Phone number" }));
        assert!(matches!(judge(&c, &page(), &[], &[], &Data::default(), false), Verdict::Tidak(_)));
        assert!(matches!(judge(&c, &page(), &[], &[], &Data::default(), true), Verdict::Ya(_)));
    }

    #[test]
    fn requests_and_faults_are_judged() {
        let r = |status| Request { metode: "POST".into(), path: "/api/m".into(), status, ms: 1, langkah: 1 };
        let go = |c: Value, r: &[Request], e: &[String]| matches!(judge(&check(c), &page(), r, e, &Data::default(), true), Verdict::Ya(_));
        assert!(go(json!({ "jenis": "jaringan", "metode": "post", "path": "/api/m", "status": 201, "jumlah": 1 }), &[r(201)], &[]));
        assert!(!go(json!({ "jenis": "jaringan", "path": "/api/m", "status": 201, "jumlah": 1 }), &[r(201), r(201)], &[]), "sent twice");
        assert!(go(json!({ "jenis": "tanpa_galat" }), &[r(409)], &["network: Failed to load resource: the server responded with a status of 409 /api/m".into()]));
        assert!(!go(json!({ "jenis": "tanpa_galat" }), &[r(500)], &[]) && !go(json!({ "jenis": "tanpa_galat" }), &[], &["script: TypeError".into()]));
    }

    #[test]
    fn a_path_is_told_and_matched_with_its_data() {
        let p = Plan::parse(&crate::domains::qa::auto::plan::tests::plan(json!({ "nama": "A", "tujuan": "B", "data": ["nama"], "periksa": [{ "jenis": "teks", "teks": "x" }] })).to_string()).unwrap();
        let d = Data::new(&p, "k3x").unwrap();
        assert_eq!(expected(&check(json!({ "jenis": "api", "path": "/api/m?q={nama}&p={pin}", "jumlah": 1 })), &d), format!("/api/m?q=Toko k3x&p={} menyimpan tepat 1 data", d.redact("918273")));
        let r = Request { metode: "GET".into(), path: "/api/m/Toko k3x".into(), status: 200, ms: 1, langkah: 1 };
        assert!(matches!(judge(&check(json!({ "jenis": "jaringan", "path": "/api/m/{nama}" })), &page(), &[r], &[], &d, false), Verdict::Ya(_)));
    }

    #[test]
    fn a_saved_record_is_counted_and_a_silent_api_is_no_proof() {
        let c = check(json!({ "jenis": "api", "path": "/api/m", "jalur": "/items", "berisi": { "phone": "081" }, "jumlah": 1 }));
        let d = Data::default();
        let one = json!({ "items": [{ "phone": "081" }, { "phone": "082" }] });
        assert!(matches!(api(&c, 200, &one, &d), Verdict::Ya(_)));
        assert!(matches!(api(&c, 200, &json!({ "items": [] }), &d), Verdict::Tidak(_)));
        assert!(matches!(api(&c, 200, &json!({ "items": [{ "phone": "081" }, { "phone": "081" }] }), &d), Verdict::Tidak(_)));
        let count = |n: u64| api(&check(json!({ "jenis": "api", "path": "/api/m", "jalur": "/total", "jumlah": 0 })), 200, &json!({ "total": n }), &d);
        assert_eq!((count(0), count(1)), (Verdict::Ya("0 data tersimpan".into()), Verdict::Tidak("1 data tersimpan, seharusnya 0".into())));
        for (status, body) in [(401, json!({})), (200, json!({})), (200, json!({ "items": "x" }))] { assert!(matches!(api(&c, status, &body, &d), Verdict::TakTerlihat(_)), "{status} {body}"); }
    }
}
