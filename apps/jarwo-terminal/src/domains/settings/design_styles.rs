//! Gaya desain (Setelan): the looks the owner names in plain words (Swiss
//! Design, Bento Grid, Wabi Sabi…). The built-in ones are one JSON file the
//! interface reads too (ui/src/domains/design/agent/named-styles.json); the
//! owner's changes to them, the looks they hide and the looks they add are kept
//! apart in design-styles.json, for every workspace. Spec's interview decides
//! a blueprint's look from these (gaya_desain, tanya_pengguna with gaya); the
//! canvas agent reads them for kanvas_gaya.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

const BUILTIN: &str = include_str!("../../../ui/src/domains/design/agent/named-styles.json");
pub const MIX_MAX: u8 = 3;
const MAX_CUSTOM: usize = 60;

/// One look: what it is called, the direction it starts from, what makes it that look.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct Style {
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub also: Vec<String>,
    pub base: String,
    pub look: String,
    /// Products it suits (food, finance, productivity…).
    #[serde(default)]
    pub fits: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Builtin,
    Edited,
    Custom,
}

/// A look as the interface lists it.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Entry {
    #[serde(flatten)]
    pub style: Style,
    pub kind: Kind,
    /// Not offered by agents (still found when the owner names it).
    pub hidden: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Catalog {
    /// Spec's agent decides a blueprint's look in the interview.
    pub decide: bool,
    /// How many looks may be mixed; the first is the main one.
    pub mix: u8,
    pub styles: Vec<Entry>,
}

/// What is written: only what differs from the built-in looks.
#[derive(Debug, Default, Deserialize, Serialize)]
struct Saved {
    #[serde(default = "yes")]
    decide: bool,
    #[serde(default = "three")]
    mix: u8,
    #[serde(default)]
    edited: Vec<Style>,
    #[serde(default)]
    hidden: Vec<String>,
    #[serde(default)]
    custom: Vec<Style>,
}

fn yes() -> bool {
    true
}
fn three() -> u8 {
    MIX_MAX
}

/// What the interface sends: every look with its id, and whether it is hidden.
#[derive(Deserialize)]
pub struct Save {
    pub decide: bool,
    pub mix: u8,
    pub styles: Vec<SavedEntry>,
}

#[derive(Deserialize)]
pub struct SavedEntry {
    #[serde(flatten)]
    pub style: Style,
    #[serde(default)]
    pub hidden: bool,
}

static WRITE: Mutex<()> = Mutex::new(());

fn path() -> PathBuf {
    crate::infra::platform::config_dir().join("design-styles.json")
}

/// "Swiss Design" → "swissdesign": how names and words are compared.
fn key(s: &str) -> String {
    s.chars().filter(char::is_ascii_alphanumeric).map(|c| c.to_ascii_lowercase()).collect()
}

/// Without the words people leave off: "Dark Mode UI" → "darkmode".
fn bare(s: &str) -> String {
    let k = key(s);
    for end in ["design", "aesthetic", "ui", "style"] {
        if let Some(rest) = k.strip_suffix(end).filter(|r| !r.is_empty()) {
            return rest.to_string();
        }
    }
    k
}

pub fn builtin() -> Vec<Style> {
    let mut list: Vec<Style> = serde_json::from_str(BUILTIN).expect("named-styles.json");
    for s in &mut list {
        s.id = key(&s.name);
    }
    list
}

fn read_saved() -> Saved {
    std::fs::read(path()).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Saved { decide: true, mix: MIX_MAX, ..Saved::default() })
}

fn merge(saved: Saved) -> Catalog {
    let mut styles: Vec<Entry> = builtin()
        .into_iter()
        .map(|b| {
            let edited = saved.edited.iter().find(|e| e.id == b.id).cloned();
            let hidden = saved.hidden.contains(&b.id);
            match edited {
                Some(mut e) => {
                    e.id = b.id.clone();
                    Entry { style: e, kind: Kind::Edited, hidden }
                }
                None => Entry { style: b, kind: Kind::Builtin, hidden },
            }
        })
        .collect();
    for c in saved.custom {
        let hidden = saved.hidden.contains(&c.id);
        styles.push(Entry { style: c, kind: Kind::Custom, hidden });
    }
    Catalog { decide: saved.decide, mix: saved.mix.clamp(1, MIX_MAX), styles }
}

pub fn load() -> Catalog {
    merge(read_saved())
}

fn words(list: &[String], max: usize, each: usize) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for w in list.iter().map(|w| w.trim()).filter(|w| !w.is_empty()) {
        let w: String = w.chars().take(each).collect();
        if !out.iter().any(|o| o.eq_ignore_ascii_case(&w)) {
            out.push(w);
        }
    }
    out.truncate(max);
    out
}

/// A look as the owner wrote it, checked and trimmed.
fn clean(s: &Style) -> Result<Style, String> {
    let name = s.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 40 || key(&name).is_empty() {
        return Err(format!("Nama gaya \"{name}\": 1–40 karakter, ada huruf atau angka."));
    }
    let base = s.base.trim().to_string();
    if base.is_empty() || base.len() > 40 || !base.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(format!("{name}: pilih arah awal."));
    }
    let look = s.look.trim().to_string();
    if look.chars().count() < 10 {
        return Err(format!("{name}: tulis ciri tampilannya (paling sedikit 10 karakter)."));
    }
    Ok(Style { id: s.id.trim().to_string(), name, also: words(&s.also, 8, 30), base, look: look.chars().take(500).collect(), fits: words(&s.fits, 8, 24) })
}

/// The owner's list into what is written: changes to the built-in looks, hidden ones, their own.
fn to_saved(save: &Save) -> Result<Saved, String> {
    let builtin = builtin();
    let mut out = Saved { decide: save.decide, mix: save.mix.clamp(1, MIX_MAX), ..Saved::default() };
    let mut names = std::collections::HashSet::new();
    let mut next = 1;
    for e in &save.styles {
        let mut s = clean(&e.style)?;
        if !names.insert(key(&s.name)) {
            return Err(format!("Nama gaya {} dipakai dua kali.", s.name));
        }
        match builtin.iter().find(|b| b.id == s.id) {
            Some(b) => {
                if s != *b {
                    out.edited.push(s.clone());
                }
            }
            None => {
                // A new look gets an id of its own, kept from then on.
                if !s.id.starts_with("custom-") {
                    while save.styles.iter().any(|o| o.style.id == format!("custom-{next}")) || out.custom.iter().any(|c| c.id == format!("custom-{next}")) {
                        next += 1;
                    }
                    s.id = format!("custom-{next}");
                    next += 1;
                }
                out.custom.push(s.clone());
            }
        }
        if e.hidden {
            out.hidden.push(s.id.clone());
        }
    }
    if out.custom.len() > MAX_CUSTOM {
        return Err(format!("Maksimal {MAX_CUSTOM} gaya buatan sendiri."));
    }
    Ok(out)
}

pub fn save(save: &Save) -> Result<Catalog, String> {
    let saved = to_saved(save)?;
    let _guard = WRITE.lock().unwrap();
    let file = path();
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(&saved).map_err(|e| e.to_string())?;
    crate::infra::platform::atomic_write(&file, &bytes, "design-styles")?;
    Ok(merge(saved))
}

/// The look a word means ("swiss", "Neo brutalism", "y2k"), hidden ones too.
pub fn find<'a>(catalog: &'a Catalog, word: &str) -> Option<&'a Style> {
    let (w, b) = (key(word), bare(word));
    if w.is_empty() {
        return None;
    }
    catalog
        .styles
        .iter()
        .map(|e| &e.style)
        .find(|s| std::iter::once(&s.name).chain(s.also.iter()).any(|n| key(n) == w || bare(n) == w || bare(n) == b))
}

/// For Spec's agent (gaya_desain): the looks it may pick from, and how to confirm.
pub fn agent_text(catalog: &Catalog) -> String {
    let list: Vec<String> = catalog
        .styles
        .iter()
        .filter(|e| !e.hidden)
        .map(|e| {
            let fits = if e.style.fits.is_empty() { String::new() } else { format!(" [suits: {}]", e.style.fits.join(", ")) };
            format!("- {}: {}{fits}", e.style.name, e.style.look)
        })
        .collect();
    format!(
        "Design looks the owner keeps in Jarwo (Setelan › Gaya desain). Pick the 1–{} that suit this product best from what you learned in the analysis and interview (its users, how much data, the platform); the first is the main look (colours, fonts, shapes), the others add their traits. Then call tanya_pengguna with gaya (the names, main first) and alasan (2–3 short reasons in the owner's language); the owner agrees or picks others. Record the answer in PRD.md and as a decision in DECISIONS.md.\n{}",
        catalog.mix,
        list.join("\n")
    )
}

/// The looks a proposal names, as the catalog calls them; an unknown name is an error.
pub fn resolve(catalog: &Catalog, names: &[String]) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for n in names.iter().map(|n| n.trim()).filter(|n| !n.is_empty()) {
        let s = find(catalog, n).ok_or_else(|| {
            let known: Vec<&str> = catalog.styles.iter().filter(|e| !e.hidden).map(|e| e.style.name.as_str()).collect();
            format!("gaya \"{n}\" tidak ada di daftar pemilik. Pilih dari: {}", known.join(", "))
        })?;
        if !out.contains(&s.name) {
            out.push(s.name.clone());
        }
    }
    if out.is_empty() {
        return Err("gaya kosong".into());
    }
    if out.len() > usize::from(catalog.mix) {
        return Err(format!("Pemilik membolehkan paling banyak {} gaya dicampur.", catalog.mix));
    }
    Ok(out)
}

/// The looks the owner's answer to a style question names: "Gaya desain: A (utama) + B",
/// or the proposal itself when they agreed ("Pakai A + B").
pub fn answered(catalog: &Catalog, answer: &str, proposed: &[String]) -> Vec<String> {
    let text = answer.trim();
    if let Some(rest) = text.strip_prefix("Gaya desain:").or_else(|| text.strip_prefix("Design look:")) {
        let names: Vec<String> = rest.split('+').map(|n| n.replace("(utama)", "").replace("(main)", "").trim().to_string()).collect();
        if let Ok(found) = resolve(catalog, &names) {
            return found;
        }
    }
    if text.starts_with("Pakai ") || text.starts_with("Use ") {
        return proposed.to_vec();
    }
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn catalog() -> Catalog {
        merge(Saved { decide: true, mix: 3, ..Saved::default() })
    }

    #[test]
    fn the_builtin_looks_are_read_and_found_by_plain_words() {
        let c = catalog();
        assert_eq!(c.styles.len(), 29);
        for (word, name) in [("swiss", "Swiss Design"), ("Neo brutalism", "Neo-Brutalism"), ("y2k", "Y2K Aesthetic"), ("wabi-sabi", "Wabi Sabi"), ("Dark Mode", "Dark Mode UI")] {
            assert_eq!(find(&c, word).map(|s| s.name.as_str()), Some(name), "{word}");
        }
        assert!(find(&c, "bukan gaya").is_none());
        assert!(c.styles.iter().all(|e| !e.style.fits.is_empty()));
    }

    #[test]
    fn only_what_differs_from_the_builtin_looks_is_kept() {
        let mut styles: Vec<SavedEntry> = builtin().into_iter().map(|s| SavedEntry { style: s, hidden: false }).collect();
        styles[0].style.look = "less, and less again, until one thing is left".into();
        styles[1].hidden = true;
        styles.push(SavedEntry { style: Style { name: "Kantor Hangat".into(), base: "warm-dark".into(), look: "warm office tones, rounded cards".into(), ..Style::default() }, hidden: false });
        let saved = to_saved(&Save { decide: false, mix: 9, styles }).unwrap();
        assert_eq!(saved.edited.len(), 1);
        assert_eq!(saved.hidden, vec!["maximalism".to_string()]);
        assert_eq!(saved.custom[0].id, "custom-1");
        assert_eq!(saved.mix, 3);
        let c = merge(saved);
        assert_eq!(c.styles.len(), 30);
        assert_eq!(c.styles[0].kind, Kind::Edited);
        assert!(c.styles[1].hidden);
        assert_eq!(c.styles[29].kind, Kind::Custom);
        assert!(!c.decide);
    }

    #[test]
    fn a_look_without_its_parts_or_twice_is_refused() {
        let mut styles: Vec<SavedEntry> = builtin().into_iter().map(|s| SavedEntry { style: s, hidden: false }).collect();
        styles[2].style.name = "Minimalism".into();
        assert!(to_saved(&Save { decide: true, mix: 3, styles }).unwrap_err().contains("dua kali"));
        let bad = SavedEntry { style: Style { name: "X".into(), base: "".into(), look: "something long enough".into(), ..Style::default() }, hidden: false };
        assert!(to_saved(&Save { decide: true, mix: 3, styles: vec![bad] }).is_err());
    }

    #[test]
    fn a_proposal_and_its_answer_name_looks_from_the_list() {
        let c = catalog();
        assert_eq!(resolve(&c, &["swiss".into(), "Bento".into()]).unwrap(), vec!["Swiss Design", "Bento Grid"]);
        assert!(resolve(&c, &["swiss".into(), "bento".into(), "y2k".into(), "gothic".into()]).unwrap_err().contains("paling banyak 3"));
        assert!(resolve(&c, &["tidak ada".into()]).is_err());
        let proposed = vec!["Swiss Design".to_string(), "Bento Grid".to_string()];
        assert_eq!(answered(&c, "Gaya desain: Dark Mode UI (utama) + Bento Grid", &proposed), vec!["Dark Mode UI", "Bento Grid"]);
        assert_eq!(answered(&c, "Pakai Swiss Design + Bento Grid", &proposed), proposed);
        assert!(answered(&c, "terserah", &proposed).is_empty());
        assert!(agent_text(&c).contains("- Wabi Sabi:"));
    }
}
