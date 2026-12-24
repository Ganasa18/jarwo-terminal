//! The actions an automatic test can take, and which of them are possible on
//! a page: collected from its elements, the impossible ones left out, the
//! rest ranked by plain features. A decider only ever answers with one of
//! these candidates' keys, so it cannot make up a selector, a script or an
//! address. Data goes by its name; the value is filled in by `perform`.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::plan::{origin, Data, Datum, Plan, Scenario};
use super::tab::Tab;
use crate::domains::qa::page::{list, s};

/// Which element, by what a person would call it: outlives a redraw.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Hash)]
pub struct Target {
    pub role: String,
    pub name: String,
    /// The row it stands in, for one of many "Edit"s.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub row: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Hash)]
#[serde(tag = "aksi", rename_all = "snake_case")]
pub enum Action {
    Klik { di: Target },
    Isi { di: Target, data: String },
    Pilih { di: Target, pilihan: String },
    Centang { di: Target, ya: bool },
    Gulir,
    Kembali,
    /// The page is still busy.
    Tunggu,
}

/// What an action may do outside the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Risk { Aman, Mengubah, Merusak }

#[derive(Clone, Debug)]
pub struct Candidate {
    /// What a decider answers with: "k1", "k2"…
    pub key: String,
    pub act: Action,
    pub risk: Risk,
    pub score: f64,
    /// How well the element's name fits the data or the goal, 0 to 1.
    pub fit: f64,
    /// It sends a form.
    pub submit: bool,
    pub href: String,
    /// The piece of data it puts in.
    pub data: String,
}

impl Action {
    pub fn target(&self) -> Option<&Target> {
        match self {
            Action::Klik { di } | Action::Isi { di, .. } | Action::Pilih { di, .. } | Action::Centang { di, .. } => Some(di),
            _ => None,
        }
    }

    /// In words, without any value.
    pub fn say(&self) -> String {
        let t = |d: &Target| format!("{} \"{}\"{}", d.role, d.name, if d.row.is_empty() { String::new() } else { format!(" in row \"{}\"", d.row) });
        match self {
            Action::Klik { di } => format!("click {}", t(di)),
            Action::Isi { di, data } => format!("fill {} with test data \"{data}\"", t(di)),
            Action::Pilih { di, pilihan } => format!("select \"{pilihan}\" in {}", t(di)),
            Action::Centang { di, ya } => format!("{} {}", if *ya { "check" } else { "uncheck" }, t(di)),
            Action::Gulir => "scroll down to see more".into(),
            Action::Kembali => "go back to the page before".into(),
            Action::Tunggu => "wait: the page is still loading".into(),
        }
    }
}

const DESTROYS: [&str; 23] = ["delete", "remove", "hapus", "erase", "wipe", "discard", "terminate", "refund", "buang", "kosongkan", "reset", "drop", "logout", "keluar", "sign out", "log out", "deactivate", "nonaktifkan", "revoke", "cabut", "pay", "bayar", "transfer"];
const CHANGES: [&str; 18] = ["save", "submit", "create", "add", "send", "update", "register", "sign up", "confirm", "yes", "simpan", "kirim", "buat", "tambah", "daftar", "ubah", "konfirmasi", "ya"];
const NOISE: [&str; 30] = ["the", "a", "an", "and", "or", "to", "of", "in", "on", "with", "for", "it", "is", "that", "then", "dan", "di", "ke", "yang", "untuk", "dengan", "lalu", "sebuah", "satu", "one", "test", "uji", "data", "page", "form"];

/// Lower-case words without their endings: "Merchants'" and "merchant" meet.
pub fn words(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut spaced = String::new();
    let mut low = false;
    for c in text.chars() {
        // camelCase names of data.
        if c.is_uppercase() && low { spaced.push(' '); }
        low = c.is_lowercase();
        spaced.extend(c.to_lowercase());
    }
    for w in spaced.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()) {
        let w = if w.len() > 4 { w.strip_suffix("ies").map(|b| format!("{b}y")).unwrap_or_else(|| w.strip_suffix('s').filter(|b| !b.ends_with(['s', 'u'])).unwrap_or(w).to_string()) } else { w.to_string() };
        if !NOISE.contains(&w.as_str()) && !out.contains(&w) { out.push(w); }
    }
    out
}

/// The share of `of`'s words that `text` has.
fn overlap(of: &[String], text: &[String]) -> f64 {
    if of.is_empty() { return 0.0; }
    let same = |a: &String, b: &String| VERBS.iter().any(|g| g.contains(&a.as_str()) && g.contains(&b.as_str()));
    of.iter().filter(|w| text.iter().any(|t| t == *w || same(t, w) || (w.len() > 3 && t.len() > 3 && (t.starts_with(w.as_str()) || w.starts_with(t.as_str()))))).count() as f64 / of.len() as f64
}

/// How a goal says that something must go. Without one of these nothing that destroys is offered.
const GONE: [&str; 9] = ["delete", "remove", "hapus", "erase", "rid", "discard", "buang", "singkirkan", "hilangkan"];
const ALL: [&str; 6] = ["all", "everything", "every", "semua", "seluruh", "seluruhnya"];

/// Whether a goal asks for what this button destroys: it says so, and says "all" when the button does.
fn may_destroy(goal: &[String], name: &str, modal: bool) -> bool {
    let n = words(name);
    let says = |t: &[String]| t.iter().any(|w| GONE.contains(&w.as_str()));
    let named = n.iter().any(|w| goal.contains(w)) || (says(goal) && says(&n));
    let gone = says(goal) || goal.iter().any(|w| DESTROYS.contains(&w.as_str()));
    let all = |t: &[String]| t.iter().any(|w| ALL.contains(&w.as_str()));
    (named || (modal && gone)) && (!all(&n) || all(goal))
}

/// Same act, other word.
const VERBS: [&[&str]; 6] = [
    &["create", "new", "add", "register", "buat", "tambah", "daftar", "baru"], &["edit", "change", "update", "ubah", "sunting"], &GONE,
    &["save", "submit", "simpan", "kirim"], &["login", "sign", "masuk"], &["next", "berikutnya", "lanjut"],
];

/// Same thing, other word.
const ALSO: [&[&str]; 9] = [
    &["phone", "telephone", "tel", "mobile", "telepon", "hp", "ponsel"], &["name", "nama"], &["email", "surel"], &["password", "sandi", "pin", "passcode"],
    &["address", "alamat"], &["category", "kategori", "type", "tipe", "jenis"], &["search", "cari", "query", "filter"], &["date", "tanggal"], &["user", "username", "pengguna", "akun", "account"],
];

/// How well a field's name fits a piece of data.
pub fn fits(field: &str, data: &str, about: &Datum) -> f64 {
    let f = words(field);
    let one = |name: &str| {
        let d = words(name);
        if d.is_empty() || f.is_empty() { return 0.0; }
        let hit = d.iter().filter(|w| f.contains(w) || ALSO.iter().any(|g| g.contains(&w.as_str()) && f.iter().any(|x| g.contains(&x.as_str())))).count() as f64;
        // Both ways: "name" fits "Name" better than "Contact name".
        0.7 * hit / d.len() as f64 + 0.3 * (hit / f.len() as f64).min(1.0)
    };
    about.alias.iter().map(|a| one(a)).chain([one(data)]).fold(0.0, f64::max)
}

fn has(words: &[&str], text: &str) -> bool {
    let t = format!(" {} ", text.to_lowercase().split(|c: char| !c.is_alphanumeric()).collect::<Vec<_>>().join(" "));
    words.iter().any(|w| t.contains(&format!(" {w} ")))
}

fn searches(name: &str, role: &str) -> bool { role.contains("search") || words(name).iter().any(|w| matches!(w.as_str(), "search" | "cari" | "find" | "filter")) }

fn is_field(e: &Value) -> bool {
    let r = s(e, "role");
    r.starts_with("input") || matches!(r, "textarea" | "textbox" | "searchbox" | "spinbutton") || (r == "combobox" && e["options"].is_null())
}

/// What the test has done so far that the ranking needs.
#[derive(Default)]
pub struct Past {
    /// Data filled on the page as it is now (field and data).
    pub filled: Vec<(Target, String)>,
    /// Actions that did nothing or failed, on this very state.
    pub useless: HashSet<Action>,
    /// How often each was done here.
    pub done: Vec<Action>,
}

/// The goal, its data and what is left out, for one stretch of a scenario.
pub struct Aim<'a> {
    pub plan: &'a Plan,
    pub goal: &'a str,
    pub data: &'a [String],
    pub leave: &'a [String],
    /// It has data to give or says it saves: without either no form is sent.
    pub may_change: bool,
    /// The scenario says it saves or deletes: it is not done before that.
    pub may_write: bool,
    /// Getting over a failure is what it tests.
    pub recovers: bool,
}

impl<'a> Aim<'a> {
    pub fn of(plan: &'a Plan, s: &'a Scenario) -> Aim<'a> {
        Aim { may_write: s.boleh_ubah, recovers: s.jenis == "keandalan", plan, goal: &s.tujuan, data: &s.data, leave: &s.kosongkan, may_change: s.boleh_ubah || !s.data.is_empty() || !s.kosongkan.is_empty() }
    }
}

/// Every possible action, best first. `limit`: how many are kept; a fill of the
/// aim's data is never cut off.
pub fn candidates(page: &Value, aim: &Aim, data: &Data, past: &Past, limit: usize) -> Vec<Candidate> {
    let goal = words(aim.goal);
    let elements: Vec<&Value> = page["elements"].as_array().into_iter().flatten().collect();
    let modal = !list(page, "dialogs").is_empty();
    let mut out: Vec<Candidate> = Vec::new();
    let mut names: Vec<(String, String)> = Vec::new();
    for e in &elements { names.push((s(e, "role").into(), s(e, "name").into())); }
    let target = |e: &Value| {
        let (role, name) = (s(e, "role").to_string(), s(e, "name").to_string());
        let many = names.iter().filter(|n| n.0 == role && n.1 == name).count() > 1;
        Target { row: if many { s(e, "row").into() } else { String::new() }, role, name }
    };
    // The best field for each piece of data, and the best data for each field.
    let allowed: Vec<&String> = aim.data.iter().filter(|d| !aim.leave.contains(d)).collect();
    let nothing = Datum::default();
    let about = |d: &String| aim.plan.data.get(d).unwrap_or(&nothing);
    let usable = |e: &Value| e["disabled"] != true && s(e, "covered").is_empty();
    let mut missing = 0;
    let mut fill = |e: &Value, d: &String, fit: f64, out: &mut Vec<Candidate>| {
        let di = target(e);
        if past.filled.iter().any(|(t, x)| *t == di && x == d) { return; }
        let act = if s(e, "role") == "select" || !e["options"].is_null() {
            let want = data.get(d).to_lowercase();
            let Some(o) = list(e, "options").into_iter().find(|o| o.to_lowercase() == want).or_else(|| list(e, "options").into_iter().find(|o| !want.is_empty() && o.to_lowercase().contains(&want))) else { return };
            if s(e, "value") == o { return; }
            Action::Pilih { di, pilihan: o.into() }
        } else if e["checked"].is_boolean() {
            let ya = !matches!(data.get(d).to_lowercase().as_str(), "tidak" | "no" | "false" | "0" | "");
            if e["checked"] == ya { return; }
            Action::Centang { di, ya }
        } else {
            if e["readonly"] == true || s(e, "value") == data.get(d) { return; }
            Action::Isi { di, data: d.clone() }
        };
        missing += 1;
        let score = 3.0 * fit + if e["required"] == true { 0.5 } else { 0.0 } + if e["invalid"].is_null() { 0.0 } else { 0.5 };
        out.push(Candidate { key: String::new(), act, risk: Risk::Aman, score, fit, submit: false, href: String::new(), data: d.clone() });
    };
    let mut taken: HashSet<&str> = HashSet::new();
    let mut pairs: Vec<(f64, &Value, &String)> = Vec::new();
    for e in elements.iter().filter(|e| usable(e) && (is_field(e) || s(e, "role") == "select" || e["checked"].is_boolean())) {
        for d in &allowed {
            let mut fit = fits(s(e, "name"), d, about(d));
            // A password field takes a secret and nothing else.
            if s(e, "kind") == "password" { fit = if data.is_secret(d) { fit.max(0.7) } else { 0.0 }; }
            // A search box finds things, it does not make them.
            if searches(s(e, "name"), s(e, "role")) && !searches(d, "") && !about(d).alias.iter().any(|a| searches(a, "")) { fit = 0.0; }
            if fit > 0.25 { pairs.push((fit, e, d)); }
        }
    }
    pairs.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut used: HashSet<&String> = HashSet::new();
    for (fit, e, d) in pairs {
        if taken.contains(s(e, "id")) || used.contains(d) { continue; }
        taken.insert(s(e, "id"));
        used.insert(d);
        fill(e, d, fit, &mut out);
    }
    let left_empty = |e: &Value| aim.leave.iter().any(|d| fits(s(e, "name"), d, about(d)) > 0.6);
    // A field the form needs, without data for it: the first options, a tick.
    for e in elements.iter().filter(|e| aim.may_change && usable(e) && e["required"] == true && !taken.contains(s(e, "id")) && !left_empty(e)) {
        let di = target(e);
        if s(e, "role") == "select" && s(e, "value").is_empty() | list(e, "options").first().is_some_and(|o| *o == s(e, "value")) {
            for o in list(e, "options").into_iter().skip(1).take(3) {
                out.push(Candidate { key: String::new(), act: Action::Pilih { di: di.clone(), pilihan: o.into() }, risk: Risk::Aman, score: 0.9, fit: 0.3, submit: false, href: String::new(), data: String::new() });
            }
        } else if e["checked"] == false {
            out.push(Candidate { key: String::new(), act: Action::Centang { di, ya: true }, risk: Risk::Aman, score: 1.4, fit: 0.5, submit: false, href: String::new(), data: String::new() });
        }
    }
    let app = aim.plan.allowed();
    for e in elements.iter().filter(|e| usable(e) && !is_field(e) && !matches!(s(e, "role"), "select" | "checkbox" | "radio" | "switch")) {
        let href = s(e, "href");
        if !href.is_empty() && !origin(href).is_some_and(|o| app.contains(&o)) { continue; }
        let name = s(e, "name");
        let risk = if has(&DESTROYS, name) { Risk::Merusak } else if e["submit"] == true || (href.is_empty() && has(&CHANGES, name)) { Risk::Mengubah } else { Risk::Aman };
        // Something that destroys is only offered to a goal that says so.
        if risk == Risk::Merusak && !(aim.may_change && may_destroy(&goal, name, modal)) { continue; }
        if risk == Risk::Mengubah && !aim.may_change { continue; }
        let n = words(name);
        let t = target(e);
        let fit = overlap(&n, &goal);
        // The row the goal speaks of, when one button stands in each.
        let mut score = 2.0 * fit + if t.row.is_empty() { 0.0 } else { 2.5 * overlap(&goal, &words(&t.row)) };
        if e["submit"] == true { score += if missing == 0 && !past.filled.is_empty() { 2.0 } else if missing > 0 { -1.5 } else { 0.2 }; }
        else if missing > 0 { score -= 0.6; }
        if e["current"] == true { score -= 1.0; }
        if e["bare"] == true { score -= 0.2; }
        if !s(e, "off").is_empty() { score -= 0.1; }
        out.push(Candidate { key: String::new(), act: Action::Klik { di: t }, risk, score, fit, submit: e["submit"] == true, href: href.into(), data: String::new() });
    }
    let plain = |act, score| Candidate { key: String::new(), act, risk: Risk::Aman, score, fit: 0.0, submit: false, href: String::new(), data: String::new() };
    if page["more"].as_u64().unwrap_or(0) > 0 || elements.iter().any(|e| s(e, "off") == "bawah") { out.push(plain(Action::Gulir, -0.3)); }
    if page["loading"] == true || page["pending"].as_u64().unwrap_or(0) > 0 { out.push(plain(Action::Tunggu, 0.4)); }
    out.push(plain(Action::Kembali, -0.8));
    out.retain(|c| !past.useless.contains(&c.act));
    for c in &mut out { c.score -= 1.2 * past.done.iter().filter(|a| **a == c.act).count() as f64; }
    // The same name twice in the same place cannot be told apart: neither is offered.
    let twice: Vec<Action> = out.iter().filter(|c| out.iter().filter(|o| o.act == c.act).count() > 1).map(|c| c.act.clone()).collect();
    let mut first: HashSet<Action> = HashSet::new();
    out.retain(|c| !twice.contains(&c.act) || (matches!(&c.act, Action::Klik { .. }) && first.insert(c.act.clone())));
    out.sort_by(|a, b| b.score.total_cmp(&a.score));
    out.truncate(limit.max(missing));
    for (i, c) in out.iter_mut().enumerate() { c.key = format!("k{}", i + 1); }
    out
}

/// The element of `page` an action means, when there is exactly one.
pub fn resolve(page: &Value, act: &Action) -> Result<String, String> {
    let Some(t) = act.target() else { return Ok(String::new()) };
    let found: Vec<&Value> = page["elements"].as_array().into_iter().flatten().filter(|e| s(e, "role") == t.role && s(e, "name") == t.name && (t.row.is_empty() || s(e, "row") == t.row)).collect();
    match found.as_slice() {
        [e] => Ok(s(e, "id").into()),
        [] => Err(format!("{} \"{}\" tidak ada di halaman", t.role, t.name)),
        // One of them stands in no row: that is the one meant (a dialog's own button).
        _ if t.row.is_empty() && found.iter().filter(|e| s(e, "row").is_empty()).count() == 1 => Ok(found.iter().find(|e| s(e, "row").is_empty()).map(|e| s(e, "id").to_string()).unwrap_or_default()),
        [e, ..] if matches!(act, Action::Klik { .. }) && found.iter().all(|x| s(x, "href") == s(e, "href") && !s(x, "href").is_empty()) => Ok(s(e, "id").into()),
        _ => Err(format!("{} \"{}\" ada lebih dari satu", t.role, t.name)),
    }
}

/// Does it, after looking once more that the element is still that one and free.
pub async fn perform(tab: &Tab, page: &Value, act: &Action, data: &Data) -> Result<(), String> {
    let doc = s(page, "doc");
    let id = resolve(page, act)?;
    let at = if id.is_empty() { Value::Null } else {
        let p = tab.find(doc, &id).await?;
        if p["stale"] == true || p["hidden"] == true { return Err("elemen sudah digambar ulang".into()); }
        if p["disabled"] == true { return Err("elemen nonaktif".into()); }
        if !s(&p, "covered").is_empty() { return Err(format!("elemen tertutup oleh {}", s(&p, "covered"))); }
        if act.target().is_some_and(|t| t.name != s(&p, "name")) { return Err("elemen berganti isi".into()); }
        p
    };
    match act {
        Action::Klik { .. } => tab.click(&at, 1).await,
        Action::Centang { ya, .. } => if at["checked"] == *ya { Ok(()) } else { tab.click(&at, 1).await },
        Action::Pilih { pilihan, .. } => {
            let v = tab.set(doc, &id, pilihan).await?;
            if v["missing"] == true || v["stale"] == true { Err(format!("pilihan {pilihan} tidak ada")) } else { Ok(()) }
        }
        Action::Isi { data: name, .. } => {
            let value = data.get(name);
            if data.is_secret(name) && s(&at, "kind") != "password" { tab.hide(doc, &id).await?; }
            if matches!(s(&at, "kind"), "date" | "time" | "datetime-local" | "month" | "week" | "color" | "range") {
                return tab.set(doc, &id, value).await.map(|_| ());
            }
            tab.click(&at, 1).await?;
            tab.key("a", true).await?;
            tab.key("Backspace", false).await?;
            if value.is_empty() { Ok(()) } else { tab.type_text(value).await }
        }
        Action::Gulir => tab.wheel(true).await,
        Action::Kembali => if tab.back().await? { Ok(()) } else { Err("tidak ada halaman sebelumnya".into()) },
        Action::Tunggu => { tab.settle(3000).await; Ok(()) }
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::super::plan::tests::plan;
    use super::*;
    use serde_json::json;

    pub fn form() -> Value {
        json!({ "doc": "d", "url": "http://127.0.0.1:5000/merchant/create", "dialogs": [], "more": 0, "elements": [
            { "id": "e1", "role": "link", "name": "Merchants", "href": "http://127.0.0.1:5000/merchants" },
            { "id": "e2", "role": "link", "name": "Docs", "href": "https://docs.example/" },
            { "id": "e3", "role": "input", "name": "Merchant name", "value": "", "required": true, "form": 0 },
            { "id": "e4", "role": "input tel", "name": "Phone number", "value": "", "required": true, "form": 0 },
            { "id": "e5", "role": "button", "name": "Create merchant", "submit": true, "form": 0 },
            { "id": "e6", "role": "button", "name": "Delete all" },
            { "id": "e7", "role": "button", "name": "Help", "disabled": true }] })
    }

    fn setup(leave: Value) -> (Plan, Data) {
        let mut p = plan(json!({ "nama": "Create", "tujuan": "Create a merchant", "data": ["nama", "telepon"], "kosongkan": leave, "periksa": [{ "jenis": "teks", "teks": "x" }] }));
        p["data"]["telepon"] = json!({ "nilai": "0812" });
        let p = Plan::parse(&p.to_string()).unwrap();
        let d = Data::new(&p, "abc").unwrap();
        (p, d)
    }

    fn say(c: &[Candidate]) -> Vec<String> { c.iter().map(|c| c.act.say()).collect() }

    #[test]
    fn only_what_is_possible_and_allowed_is_offered() {
        let (p, d) = setup(json!([]));
        let c = candidates(&form(), &Aim::of(&p, &p.skenario[0]), &d, &Past::default(), 20);
        assert_eq!(say(&c)[0], "fill input \"Merchant name\" with test data \"nama\"");
        assert!(say(&c).iter().any(|x| x.contains("Phone number") && x.contains("telepon")));
        assert!(!say(&c).iter().any(|x| x.contains("Docs") || x.contains("Delete all") || x.contains("Help")), "outside, destroying, disabled: {:?}", say(&c));
        assert_eq!(c[0].key, "k1");
        assert!(!format!("{:?}", say(&c)).contains("0812"), "values stay out");
    }

    #[test]
    fn a_goal_without_data_sends_no_form() {
        let p = Plan::parse(&plan(json!({ "nama": "Look", "tujuan": "Export the merchants", "periksa": [{ "jenis": "teks", "teks": "x" }] })).to_string()).unwrap();
        let mut page = form();
        page["elements"].as_array_mut().unwrap().push(json!({ "id": "e8", "role": "checkbox", "name": "Terms", "checked": false, "required": true }));
        let c = candidates(&page, &Aim::of(&p, &p.skenario[0]), &Data::default(), &Past::default(), 20);
        assert_eq!(say(&c), ["click link \"Merchants\"", "go back to the page before"]);
    }

    #[test]
    fn a_filled_form_puts_its_button_first_and_a_field_left_out_stays_empty() {
        let (p, d) = setup(json!(["telepon"]));
        let mut page = form();
        page["elements"][2]["value"] = json!("Toko abc");
        let past = Past { filled: vec![(Target { role: "input".into(), name: "Merchant name".into(), row: String::new() }, "nama".into())], ..Past::default() };
        let c = candidates(&page, &Aim::of(&p, &p.skenario[0]), &d, &past, 20);
        assert_eq!(say(&c)[0], "click button \"Create merchant\"");
        assert!(!say(&c).iter().any(|x| x.contains("Phone")));
        assert_eq!(c[0].risk, Risk::Mengubah);
    }

    #[test]
    fn what_did_nothing_here_is_not_offered_again() {
        let (p, d) = setup(json!([]));
        let aim = Aim::of(&p, &p.skenario[0]);
        let first = candidates(&form(), &aim, &d, &Past::default(), 20)[0].act.clone();
        let past = Past { useless: [first.clone()].into(), ..Past::default() };
        assert!(!candidates(&form(), &aim, &d, &past, 20).iter().any(|c| c.act == first));
        assert!(candidates(&form(), &aim, &d, &Past::default(), 1).len() >= 2, "no needed field is cut off");
    }

    #[test]
    fn one_of_many_is_named_by_its_row_or_refused() {
        let page = json!({ "elements": [{ "id": "e1", "role": "button", "name": "Edit", "row": "Toko A" }, { "id": "e2", "role": "button", "name": "Edit", "row": "Toko B" }] });
        let t = |row: &str| Action::Klik { di: Target { role: "button".into(), name: "Edit".into(), row: row.into() } };
        assert_eq!(resolve(&page, &t("Toko B")).unwrap(), "e2");
        let mut asked = page.clone();
        asked["elements"].as_array_mut().unwrap().push(json!({ "id": "e3", "role": "button", "name": "Edit" }));
        assert_eq!(resolve(&asked, &t("")).unwrap(), "e3", "the dialog's own");
        let p = Plan::parse(&plan(json!({ "nama": "E", "tujuan": "Edit Toko B", "boleh_ubah": true, "periksa": [{ "jenis": "teks", "teks": "x" }] })).to_string()).unwrap();
        let c = candidates(&page, &Aim::of(&p, &p.skenario[0]), &Data::default(), &Past::default(), 20);
        assert_eq!(c[0].act, t("Toko B"));
        assert!(resolve(&page, &t("")).unwrap_err().contains("lebih dari satu") && resolve(&page, &t("Toko C")).is_err());
    }

    #[test]
    fn what_destroys_needs_the_word_and_all_needs_all() {
        let may = |goal: &str, name: &str, modal| may_destroy(&words(goal), name, modal);
        assert!(may("Delete Seed 04", "Delete", false) && may("Get rid of Seed 04", "Delete", false) && may("Singkirkan Seed 04", "Hapus", false));
        assert!(!may("Take Seed 04 off the list", "Delete", false) && !may("Pay the bill", "Delete", false));
        assert!(!may("Delete Seed 04", "Delete everything", false) && !may("Hapus Seed 04", "Hapus semua", true) && may("Delete all merchants", "Delete everything", false));
        assert!(may("Remove Seed 04", "Yes, remove", true) && !may("Create a merchant", "Discard", true));
    }

    #[test]
    fn a_search_box_is_filled_only_with_what_is_searched() {
        let (p, d) = setup(json!([]));
        let page = json!({ "elements": [{ "id": "e1", "role": "input search", "name": "Cari nama", "value": "" }] });
        assert!(!candidates(&page, &Aim::of(&p, &p.skenario[0]), &d, &Past::default(), 20).iter().any(|c| matches!(c.act, Action::Isi { .. })));
    }

    #[test]
    fn names_meet_across_words_and_languages() {
        let none = Datum::default();
        assert!(fits("Phone number", "telepon", &none) > 0.6 && fits("Nama merchant", "merchantName", &none) > 0.9);
        assert!(fits("Name", "name", &none) > fits("Contact name", "name", &none));
        assert!(fits("Email", "telepon", &none) < 0.1);
        assert!(fits("NPWP", "tax", &Datum { alias: vec!["npwp".into()], ..Datum::default() }) > 0.9);
        assert_eq!(words("Create the Merchants"), ["create", "merchant"]);
        assert_eq!(words("Hapus status"), ["hapus", "status"], "no plural");
    }
}
