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
    /// What proves it. Only `jelajah` goes without.
    #[serde(default)]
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

impl Scenario {
    /// It fills in or presses something; otherwise it only looks.
    pub fn acts(&self) -> bool { !self.data.is_empty() || !self.kosongkan.is_empty() || self.boleh_ubah }

    /// Each check goes to its own page: there is no way to look for.
    pub fn opens_itself(&self) -> bool { !self.periksa.is_empty() && self.periksa.iter().all(|c| !c.di.is_empty()) }
}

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
            if s.jenis != "jelajah" && !s.acts() && !s.opens_itself() && !s.periksa.iter().any(|c| !c.late() || c.jenis == "api") {
                return bad("tidak ada tanda halamannya sudah terbuka: beri \"di\" pada tiap periksa, atau tambah periksa teks atau url".into());
            }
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

    /// Every text in a value.
    pub fn clean(&self, v: Value) -> Value {
        match v {
            Value::String(t) => Value::String(self.redact(&t)),
            Value::Array(all) => all.into_iter().map(|v| self.clean(v)).collect(),
            Value::Object(all) => Value::Object(all.into_iter().map(|(k, v)| (k, self.clean(v))).collect()),
            v => v,
        }
    }
}

/// Known secrets, then what looks like one: `token=…`, `Bearer …`, whole
/// Authorization and Cookie headers, signed tokens, private keys.
pub fn redact(text: &str, secrets: &[String]) -> String {
    let mut t = text.to_string();
    for s in secrets { t = t.replace(s.as_str(), HIDDEN); }
    while let Some(from) = t.find("-----BEGIN ") {
        let to = t[from..].find("-----END ").and_then(|e| t[from + e + 9..].find("-----").map(|x| from + e + 9 + x + 5)).unwrap_or(t.len());
        t.replace_range(from..to, HIDDEN);
    }
    let c: Vec<char> = t.chars().collect();
    let part = |c: char| c.is_alphanumeric() || matches!(c, '_' | '-');
    let (mut out, mut i) = (String::with_capacity(t.len()), 0);
    while i < c.len() {
        if !part(c[i]) { out.push(c[i]); i += 1; continue; }
        let from = i;
        while i < c.len() && part(c[i]) { i += 1; }
        let word: String = c[from..i].iter().collect();
        let end = signed(&c, from);
        if end > i { out.push_str(HIDDEN); i = end; continue; }
        out.push_str(&word);
        if let Some((at, to)) = value(&c, i, &word.to_lowercase().replace('-', "_")) {
            out.extend(&c[i..at]);
            out.push_str(HIDDEN);
            i = to;
        }
    }
    out
}

const HIDDEN: &str = "[rahasia]";

/// Where a signed token (`eyJ….….…`) that begins here ends; 0: none does.
fn signed(c: &[char], from: usize) -> usize {
    if !c[from..].starts_with(&['e', 'y', 'J']) { return 0; }
    let end = c[from..].iter().position(|x| !(x.is_ascii_alphanumeric() || matches!(x, '_' | '-' | '.'))).map_or(c.len(), |n| from + n);
    if c[from..end].contains(&'.') { end } else { 0 }
}

/// The value that follows a secret's name, which ends at `i`: from and to.
fn value(c: &[char], i: usize, word: &str) -> Option<(usize, usize)> {
    const KEYS: [&str; 14] = ["token", "password", "passwd", "secret", "apikey", "api_key", "authorization", "cookie", "session", "session_id", "sid", "private_key", "pin", "otp"];
    let quote = |x: char| matches!(x, '"' | '\'' | '\\');
    let ends = |x: char| x.is_whitespace() || quote(x) || matches!(x, '&' | ',' | ';' | '}' | '<' | ')');
    let past = |n: usize, skip: &dyn Fn(char) -> bool| c[n.min(c.len())..].iter().position(|x| !skip(*x)).map_or(c.len(), |k| n + k);
    let until = |n: usize, stop: &dyn Fn(char) -> bool| c[n..].iter().position(|x| stop(*x)).map_or(c.len(), |k| n + k);
    let some = |at: usize, end: usize| (end > at).then_some((at, end));
    if matches!(word, "bearer" | "basic") && c.get(i) == Some(&' ') {
        let at = past(i, &|x| x == ' ');
        let end = until(at, &ends);
        // "Basic plan" is a name, "Basic dXNlcjpwYXNz" is not.
        let coded = end - at >= 12 && c[at..end].iter().any(|x| x.is_ascii_uppercase() || x.is_ascii_digit());
        return if word == "bearer" || coded { some(at, end) } else { None };
    }
    if !KEYS.iter().any(|k| word == *k || word.ends_with(&format!("_{k}")) || (k.len() > 4 && word.ends_with(k))) { return None; }
    let sign = past(i, &|x| quote(x) || x == ' ');
    if !matches!(c.get(sign), Some('=' | ':')) { return None; }
    let open = past(sign + 1, &|x| x == ' ');
    let at = past(open, &quote);
    if at > open { return some(at, until(at, &quote)); }
    // A header's value has spaces and semicolons of its own.
    if c[sign] == ':' && (word.ends_with("authorization") || word.ends_with("cookie")) {
        return some(at, until(at, &|x| quote(x) || matches!(x, '\n' | '|' | '<' | '}')));
    }
    let end = until(at, &ends);
    let scheme: String = c[at..end].iter().collect::<String>().to_lowercase();
    if matches!(scheme.as_str(), "bearer" | "basic") { return some(at, until(past(end, &|x| x == ' '), &ends)); }
    some(at, end)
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
        assert!(Plan::parse(&plan(json!({ "nama": "All", "tujuan": "Visit", "jenis": "jelajah" })).to_string()).is_ok(), "exploring needs no checks");
        let looks = |periksa: Value| Plan::parse(&plan(json!({ "nama": "Look", "tujuan": "Look", "jenis": "visual", "periksa": periksa })).to_string());
        assert!(looks(json!([{ "jenis": "tata_letak", "di": "/a" }])).is_ok());
        assert!(looks(json!([{ "jenis": "tata_letak" }, { "jenis": "teks", "teks": "x" }])).is_ok());
        assert!(looks(json!([{ "jenis": "tata_letak" }, { "jenis": "tata_letak", "di": "/a" }])).unwrap_err().contains("\"di\""), "which page is meant?");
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
            ("GET /a?token=abc123&page=2", "GET /a?token=[rahasia]&page=2"), (r#"{"password":"hun ter2","a":1}"#, r#"{"password":"[rahasia]","a":1}"#),
            (r#"{\"apiKey\":\"k1 k2\",\"a\":1}"#, r#"{\"apiKey\":\"[rahasia]\",\"a\":1}"#), ("password: $ecret!9 x", "password: [rahasia] x"),
            ("Authorization: Bearer ey.J0 z", "Authorization: [rahasia]"), ("authorization=Bearer abc x", "authorization=[rahasia] x"), ("Set-Cookie: sid=1; theme=dark", "Set-Cookie: [rahasia]"),
            (r#"{"authorization":"Bearer a.b","n":2}"#, r#"{"authorization":"[rahasia]","n":2}"#), ("x-api-key: 99 z", "x-api-key: [rahasia] z"), ("Basic dXNlcjpwYXNz", "Basic [rahasia]"),
            ("got eyJhbGci.eyJzdWIi.sig-1, ok", "got [rahasia], ok"), ("k -----BEGIN PRIVATE KEY-----\nMII\n-----END PRIVATE KEY----- z", "k [rahasia] z"), ("access_token=zz", "access_token=[rahasia]"),
            ("token=", "token="), ("password", "password"),
        ] { assert_eq!(redact(raw, &[]), kept); }
        // Names of fields and plans are no secrets.
        for t in ["Phone is required", r#"fill input password "Password *" with test data "password""#, r#""Password" is required"#, "Basic plan", "12:30 session ended", "Telepon: 0812"] { assert_eq!(redact(t, &[]), t); }
        assert_eq!(d.clean(json!({ "a": ["pin 918273", 1] })), json!({ "a": ["pin [rahasia]", 1] }));
        assert_eq!(redact("sent Bearer abc.def now", &[]), "sent Bearer [rahasia] now");
    }
}
