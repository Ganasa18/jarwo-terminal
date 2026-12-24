//! What an automatic test is asked to do: the goal, where it may go, the
//! made-up data, the scenarios with what proves them, and the limits. An
//! agent (the planner) writes it; everything is checked here before a browser
//! opens. Data is referred to by name everywhere else, so a secret stays here.

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PROVIDERS: [&str; 3] = ["ingatan", "aturan", "jev"];
const MAX_SCENARIOS: usize = 24;

#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    pub tujuan: String,
    /// Where the app is; its origin is always allowed.
    pub url: String,
    /// More origins the app may call. Every other address is blocked.
    #[serde(default)]
    pub izin: Vec<String>,
    /// The app's version, when known: remembered steps of another version are not reused.
    #[serde(default)]
    pub versi: String,
    #[serde(default)]
    pub data: BTreeMap<String, Datum>,
    pub skenario: Vec<Scenario>,
    #[serde(default = "two")]
    pub paralel: usize,
    /// Who decides, in this order.
    #[serde(default = "providers")]
    pub penyedia: Vec<String>,
    #[serde(default)]
    pub batas: Limits,
    #[serde(default)]
    pub ambang: Thresholds,
    /// Assumptions about the business the planner could not check: reported as such.
    #[serde(default)]
    pub asumsi: Vec<String>,
}

fn two() -> usize { 2 }
fn yes() -> bool { true }
fn providers() -> Vec<String> { ["ingatan", "aturan", "jev"].map(String::from).to_vec() }

/// A made-up value. `{acak}` in it becomes this run's own letters, so runs never collide.
#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(deny_unknown_fields)]
pub struct Datum {
    #[serde(default)]
    pub nilai: String,
    /// Read from this environment variable instead: nothing secret in the plan.
    #[serde(default)]
    pub env: String,
    #[serde(default)]
    pub rahasia: bool,
    /// Other names a field for it may have.
    #[serde(default)]
    pub alias: Vec<String>,
}

#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub nama: String,
    /// fungsional, negatif, regresi, visual, jelajah or keandalan.
    #[serde(default = "functional")]
    pub jenis: String,
    pub tujuan: String,
    /// The address it starts at, under the app's.
    #[serde(default)]
    pub mulai: String,
    /// Which data it fills in.
    #[serde(default)]
    pub data: Vec<String>,
    /// Data left out on purpose.
    #[serde(default)]
    pub kosongkan: Vec<String>,
    /// Width and height; the default is a desktop.
    #[serde(default)]
    pub layar: Option<[u32; 2]>,
    #[serde(default)]
    pub gangguan: Vec<Fault>,
    /// What proves it. Without any it can never pass.
    pub periksa: Vec<Check>,
    /// Signing in and the like, done first by the same rules.
    #[serde(default)]
    pub masuk: Option<Entry>,
    /// Waits for these to pass (a duplicate needs the first record).
    #[serde(default)]
    pub setelah: Vec<String>,
    /// Scenarios with the same key never run together.
    #[serde(default)]
    pub kunci: String,
    /// It may save, send and delete in the test app.
    #[serde(default)]
    pub boleh_ubah: bool,
    #[serde(default)]
    pub batas: Option<Limits>,
}

fn functional() -> String { "fungsional".into() }

#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    pub mulai: String,
    pub tujuan: String,
    pub data: Vec<String>,
    /// Text that shows once it is done.
    pub selesai: String,
}

/// A failure made on purpose, on the app's own addresses.
#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Fault {
    /// Part of the address.
    pub path: String,
    #[serde(default)]
    pub metode: String,
    /// lambat, gagal or putus.
    pub aksi: String,
    #[serde(default)]
    pub ms: u64,
    #[serde(default)]
    pub status: u16,
    /// How many times; 0 is always.
    #[serde(default)]
    pub kali: u32,
}

/// One outcome, read from the app and never from who acted.
#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(deny_unknown_fields)]
pub struct Check {
    /// teks, url, nilai, aktif, ditolak, baris, jaringan, api, tanpa_galat, tata_letak.
    pub jenis: String,
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub teks: String,
    #[serde(default)]
    pub kolom: String,
    #[serde(default)]
    pub ada: Option<bool>,
    /// Open this address first.
    #[serde(default)]
    pub di: String,
    /// Load the page anew first: what was saved is still there.
    #[serde(default)]
    pub muat_ulang: bool,
    #[serde(default)]
    pub metode: String,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub status: Option<u16>,
    #[serde(default)]
    pub jumlah: Option<u64>,
    /// api: where the list or value is in the answer (`/items`).
    #[serde(default)]
    pub jalur: String,
    /// api: count only entries with these values.
    #[serde(default)]
    pub berisi: BTreeMap<String, Value>,
    #[serde(default = "yes")]
    pub wajib: bool,
}

impl Check {
    pub fn there(&self) -> bool { self.ada != Some(false) }

    /// Needs the page left or loaded anew: only asked at the end.
    pub fn late(&self) -> bool {
        self.muat_ulang || !self.di.is_empty() || matches!(self.jenis.as_str(), "api" | "tanpa_galat" | "tata_letak")
    }

    pub fn title(&self) -> String {
        if !self.nama.is_empty() { return self.nama.clone(); }
        let what = [&self.teks, &self.kolom, &self.path].into_iter().find(|t| !t.is_empty()).cloned().unwrap_or_default();
        format!("{}{} {what}", if self.there() { "" } else { "tidak: " }, self.jenis).trim().to_string()
    }
}

#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(deny_unknown_fields, default)]
pub struct Limits {
    pub langkah: u32,
    pub detik: u64,
    /// Questions to a model, over all scenarios.
    pub tanya: u32,
    pub token: u64,
    /// US dollars, estimated.
    pub biaya: f64,
    pub gagal_beruntun: u32,
    pub keadaan_berulang: u32,
    pub pemulihan: u32,
    pub kandidat: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Limits { langkah: 40, detik: 120, tanya: 60, token: 120_000, biaya: 0.25, gagal_beruntun: 4, keadaan_berulang: 4, pemulihan: 3, kandidat: 20 }
    }
}

/// Where a model's own probability is trusted. Starting points, not proven: docs/QA-AUTO.md has what was measured.
#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(deny_unknown_fields, default)]
pub struct Thresholds {
    pub langsung: f64,
    pub periksa: f64,
    pub amati: f64,
}

impl Default for Thresholds {
    fn default() -> Self { Thresholds { langsung: 0.95, periksa: 0.80, amati: 0.60 } }
}

/// scheme://host:port, lower case.
pub fn origin(url: &str) -> Option<String> {
    let (scheme, rest) = url.split_once("://")?;
    let host = rest.split(['/', '?', '#']).next()?.to_lowercase();
    let scheme = scheme.to_lowercase();
    // "http://good@evil" is evil's.
    (matches!(scheme.as_str(), "http" | "https") && !host.is_empty() && !host.contains(['@', '\\']) && !host.chars().any(char::is_whitespace)).then(|| format!("{scheme}://{host}"))
}

impl Plan {
    pub fn parse(text: &str) -> Result<Plan, String> {
        let p: Plan = serde_json::from_str(text).map_err(|e| format!("rencana tidak terbaca: {e}"))?;
        p.check()?;
        Ok(p)
    }

    fn check(&self) -> Result<(), String> {
        origin(&self.url).ok_or("url: alamat http(s) aplikasi uji")?;
        for o in &self.izin {
            if origin(o).as_deref() != Some(o.trim_end_matches('/').to_lowercase().as_str()) { return Err(format!("izin: {o} bukan origin (mis. http://127.0.0.1:3000)")); }
        }
        if self.tujuan.trim().is_empty() { return Err("tujuan wajib diisi".into()); }
        if self.skenario.is_empty() || self.skenario.len() > MAX_SCENARIOS { return Err(format!("skenario: 1 sampai {MAX_SCENARIOS}")); }
        if let Some(p) = self.penyedia.iter().find(|p| !PROVIDERS.contains(&p.as_str())) { return Err(format!("penyedia {p} tidak dikenal; yang ada: {}", PROVIDERS.join(", "))); }
        if !(1..=4).contains(&self.paralel) { return Err("paralel: 1 sampai 4".into()); }
        let t = &self.ambang;
        if !(0.0 < t.amati && t.amati <= t.periksa && t.periksa <= t.langsung && t.langsung <= 1.0) { return Err("ambang: 0 < amati <= periksa <= langsung <= 1".into()); }
        let mut names = HashSet::new();
        for s in &self.skenario {
            let bad = |why: String| Err(format!("skenario \"{}\": {why}", s.nama));
            if s.nama.trim().is_empty() || s.nama.chars().count() > 100 || s.nama.contains(['|', '\n']) || s.tujuan.trim().is_empty() { return bad("nama (tanpa |, sampai 100 huruf) dan tujuan wajib diisi".into()); }
            if !["fungsional", "negatif", "regresi", "visual", "jelajah", "keandalan"].contains(&s.jenis.as_str()) { return bad(format!("jenis {} tidak dikenal", s.jenis)); }
            if let Some(d) = s.setelah.iter().find(|d| !names.contains(d.as_str())) { return bad(format!("setelah \"{d}\" harus skenario di atasnya")); }
            if !names.insert(s.nama.as_str()) { return bad("namanya dipakai dua kali".into()); }
            for d in s.data.iter().chain(&s.kosongkan).chain(s.masuk.iter().flat_map(|m| &m.data)) {
                if !self.data.contains_key(d) { return bad(format!("data {d} tidak ada")); }
            }
            for path in [&s.mulai].into_iter().chain(s.masuk.iter().map(|m| &m.mulai)).chain(s.periksa.iter().map(|c| &c.di)).chain(s.periksa.iter().filter(|c| c.jenis == "api").map(|c| &c.path)) {
                if !path.is_empty() && (!path.starts_with('/') || path.starts_with("//") || path.contains('\\')) { return bad(format!("{path} harus alamat di aplikasi, mis. /merchant")); }
            }
            if s.periksa.is_empty() && s.jenis != "jelajah" { return bad("periksa wajib: apa yang membuktikan hasilnya".into()); }
            for c in &s.periksa { valid(c).or_else(|e| bad(e))?; }
            for f in &s.gangguan {
                if f.path.is_empty() || !["lambat", "gagal", "putus"].contains(&f.aksi.as_str()) || f.ms > 30_000 { return bad("gangguan: path dan aksi lambat (sampai 30000 ms), gagal atau putus".into()); }
            }
            if s.layar.is_some_and(|[w, h]| !(240..=3840).contains(&w) || !(240..=2400).contains(&h)) { return bad("layar di luar batas".into()); }
        }
        Ok(())
    }

    pub fn names(&self) -> Vec<String> { self.skenario.iter().map(|s| s.nama.clone()).collect() }

    /// The addresses the browser may ask.
    pub fn allowed(&self) -> Vec<String> {
        origin(&self.url).into_iter().chain(self.izin.iter().filter_map(|o| origin(o))).collect()
    }

    pub fn at(&self, path: &str) -> String {
        if path.is_empty() { self.url.clone() } else { format!("{}{path}", origin(&self.url).unwrap_or_default()) }
    }
}

fn valid(c: &Check) -> Result<(), String> {
    let need = |ok: bool, what: &str| if ok { Ok(()) } else { Err(format!("periksa {}: {what}", c.jenis)) };
    match c.jenis.as_str() {
        "teks" | "url" => need(!c.teks.is_empty(), "teks wajib"),
        "nilai" | "aktif" | "ditolak" => need(!c.kolom.is_empty(), "kolom wajib"),
        "baris" => need(c.jumlah.is_some(), "jumlah wajib"),
        "jaringan" => need(!c.path.is_empty() && (c.status.is_some() || c.jumlah.is_some()), "path dan status atau jumlah wajib"),
        "api" => need(!c.path.is_empty() && (c.jumlah.is_some() || !c.berisi.is_empty()), "path dan jumlah atau berisi wajib"),
        "tanpa_galat" | "tata_letak" => Ok(()),
        other => Err(format!("periksa: jenis {other} tidak dikenal")),
    }
}

/// The run's data with its values, for the executor only.
#[derive(Clone, Default)]
pub struct Data {
    values: BTreeMap<String, String>,
    secret: Vec<String>,
}

impl Data {
    pub fn new(plan: &Plan, salt: &str) -> Result<Data, String> {
        let mut out = Data::default();
        for (name, d) in &plan.data {
            let v = if d.env.is_empty() { d.nilai.clone() } else { std::env::var(&d.env).map_err(|_| format!("data {name}: variabel {} belum diisi", d.env))? };
            let digits: String = salt.bytes().map(|b| char::from(b'0' + b % 10)).collect();
            let v = v.replace("{acak}", salt).replace("{angka}", &digits);
            if (d.rahasia || !d.env.is_empty()) && v.len() >= 3 { out.secret.push(v.clone()); }
            out.values.insert(name.clone(), v);
        }
        Ok(out)
    }

    pub fn get(&self, name: &str) -> &str { self.values.get(name).map(String::as_str).unwrap_or_default() }
    pub fn shows_secret(&self, text: &str) -> bool { self.secret.iter().any(|s| text.contains(s.as_str())) }
    pub fn is_secret(&self, name: &str) -> bool { self.secret.iter().any(|s| s == self.get(name)) }

    /// `{nama}` in what a check expects.
    pub fn fill(&self, text: &str) -> String {
        self.values.iter().fold(text.to_string(), |t, (k, v)| t.replace(&format!("{{{k}}}"), v))
    }

    /// Without what must not be written down or sent on.
    pub fn redact(&self, text: &str) -> String { redact(text, &self.secret) }
}

/// Known secrets, then what looks like one: `token=…`, `Bearer …`.
pub fn redact(text: &str, secrets: &[String]) -> String {
    const KEYS: [&str; 11] = ["token", "password", "passwd", "secret", "apikey", "api_key", "authorization", "cookie", "session", "pin", "otp"];
    let mut t = text.to_string();
    for s in secrets { t = t.replace(s.as_str(), "[rahasia]"); }
    let mut out = String::with_capacity(t.len());
    let mut word = String::new();
    let mut hide = 0u8; // 1: after a secret's name, 2: in its value
    for c in t.chars() {
        if hide == 2 {
            if c.is_whitespace() || matches!(c, '&' | '"' | '\'' | ',' | ';' | '}' | '<' | ')') { hide = 0; } else { continue; }
        } else if hide == 1 {
            if c.is_alphanumeric() { out.push_str("[rahasia]"); hide = 2; continue; }
            if !matches!(c, '=' | ':' | ' ' | '"' | '\'') { hide = 0; }
        }
        if c.is_alphanumeric() || c == '_' { word.push(c.to_ascii_lowercase()); } else {
            if word == "bearer" && c == ' ' { hide = 1; }
            if matches!(c, '=' | ':') || (c == '"' && !word.is_empty()) {
                if KEYS.iter().any(|k| word == *k || word.ends_with(&format!("_{k}")) || (k.len() > 4 && word.ends_with(k))) { hide = 1; }
            }
            word.clear();
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use serde_json::json;

    pub fn plan(scenario: Value) -> Value {
        json!({ "tujuan": "Test merchants", "url": "http://127.0.0.1:5000/app", "data": { "nama": { "nilai": "Toko {acak}" }, "pin": { "nilai": "918273", "rahasia": true } }, "skenario": [scenario] })
    }

    fn ok() -> Value {
        json!({ "nama": "Create", "tujuan": "Create a merchant", "data": ["nama"], "periksa": [{ "jenis": "teks", "teks": "created" }] })
    }

    #[test]
    fn a_plan_is_checked_before_a_browser_opens() {
        let p = Plan::parse(&plan(ok()).to_string()).unwrap();
        assert_eq!(p.allowed(), ["http://127.0.0.1:5000"]);
        assert_eq!(p.at("/x"), "http://127.0.0.1:5000/x");
        for (key, bad) in [
            ("mulai", json!("//evil.example/x")), ("mulai", json!("http://evil.example")), ("data", json!(["lain"])), ("periksa", json!([])),
            ("periksa", json!([{ "jenis": "yakin" }])), ("periksa", json!([{ "jenis": "api", "path": "http://evil.example/", "jumlah": 1 }])),
            ("setelah", json!(["tidak ada"])), ("jenis", json!("bebas")), ("selector", json!("#save")), ("layar", json!([1, 1])),
        ] {
            let mut s = ok();
            s[key] = bad.clone();
            assert!(Plan::parse(&plan(s).to_string()).is_err(), "{key} {bad}");
        }
    }

    #[test]
    fn an_origin_is_not_fooled() {
        assert_eq!(origin("HTTP://LocalHost:80/a?b").as_deref(), Some("http://localhost:80"));
        for bad in ["file:///etc/passwd", "javascript:alert(1)", "http://good@evil.example", "http://", "/x"] { assert!(origin(bad).is_none(), "{bad}"); }
    }

    #[test]
    fn data_is_each_runs_own_and_secrets_stay_out_of_text() {
        let p = Plan::parse(&plan(ok()).to_string()).unwrap();
        let d = Data::new(&p, "k3x").unwrap();
        assert_eq!(d.get("nama"), "Toko k3x");
        assert_eq!(d.fill("Merchant {nama} created"), "Merchant Toko k3x created");
        assert!(d.is_secret("pin") && !d.is_secret("nama"));
        assert_eq!(d.redact("typed 918273 ok"), "typed [rahasia] ok");
        for (raw, kept) in [
            ("GET /a?token=abc123&page=2", "GET /a?token=[rahasia]&page=2"), ("{\"password\":\"hunter2\",\"a\":1}", "{\"password\":\"[rahasia]\",\"a\":1}"),
            ("Authorization: Bearer ey.J0", "Authorization: [rahasia] ey.J0"), ("Phone is required", "Phone is required"), ("access_token=zz", "access_token=[rahasia]"),
        ] {
            let got = redact(raw, &[]);
            if raw.starts_with("Auth") { assert!(!got.contains("ey") || got == kept, "{got}"); } else { assert_eq!(got, kept); }
        }
        assert_eq!(redact("sent Bearer abc.def now", &[]), "sent Bearer [rahasia] now");
    }
}
