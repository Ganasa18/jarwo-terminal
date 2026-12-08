//! The owner's examples on the playground: steps recorded while they drove the
//! VM (cdp.rs), and marks on elements saying what should happen there,
//! positive (it works) or negative (it must be refused). An agent explores
//! from them (playground.rs). Kept per workspace in .jarwo/qa/examples.json.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const POSITIVE: &str = "positif";
pub const NEGATIVE: &str = "negatif";
const MAX_EXAMPLES: usize = 100;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Mark {
    /// The element as the browser described it (cdp.rs: tag, label, text, value, box).
    pub el: Value,
    pub note: String,
    /// positif or negatif.
    pub kind: String,
    /// How many steps came before it.
    #[serde(default)]
    pub step: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Example {
    pub id: String,
    pub name: String,
    /// negatif when any mark is, else positif.
    pub kind: String,
    #[serde(default)]
    pub steps: Vec<Value>,
    #[serde(default)]
    pub marks: Vec<Mark>,
    pub at: u64,
}

fn file(root: &Path) -> PathBuf {
    root.join(".jarwo").join("qa").join("examples.json")
}

pub fn list(root: &Path) -> Vec<Example> {
    std::fs::read_to_string(file(root)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn write(root: &Path, all: &[Example]) -> Result<(), String> {
    let path = file(root);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(all).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())
}

/// A recorded example, checked; it gets an id and its kind from its marks.
pub fn save(root: &Path, name: &str, steps: Vec<Value>, marks: Vec<Mark>) -> Result<Example, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err("Beri nama contoh (sampai 80 huruf).".into());
    }
    if steps.is_empty() && marks.is_empty() {
        return Err("Contoh ini belum punya langkah atau tanda.".into());
    }
    let mut marks = marks;
    for m in &mut marks {
        m.note = m.note.trim().chars().take(500).collect();
        if m.kind != POSITIVE && m.kind != NEGATIVE {
            return Err("Tanda harus positif atau negatif.".into());
        }
        if m.note.is_empty() {
            return Err("Tulis apa yang seharusnya terjadi di setiap tanda.".into());
        }
    }
    let kind = if marks.iter().any(|m| m.kind == NEGATIVE) { NEGATIVE } else { POSITIVE };
    let at = crate::helpers::time::now_ms();
    let ex = Example { id: format!("ex-{at}"), name: name.to_string(), kind: kind.into(), steps: steps.into_iter().take(200).collect(), marks, at };
    let mut all = list(root);
    all.push(ex.clone());
    let over = all.len().saturating_sub(MAX_EXAMPLES);
    all.drain(..over);
    write(root, &all)?;
    Ok(ex)
}

pub fn delete(root: &Path, id: &str) -> Result<(), String> {
    let mut all = list(root);
    let before = all.len();
    all.retain(|e| e.id != id);
    if all.len() == before {
        return Err("Contoh itu tidak ada.".into());
    }
    write(root, &all)
}

/// An element in a tester's words: `input "End" (10 Dec 2026)`.
pub fn element(el: &Value) -> String {
    let s = |k: &str| el[k].as_str().unwrap_or_default().trim().to_string();
    let name = [s("label"), s("text"), s("id")].into_iter().find(|v| !v.is_empty()).unwrap_or_default();
    let kind = match (s("tag").as_str(), s("type").as_str()) {
        ("input", "") | ("input", "text") => "input".to_string(),
        ("input", t) => format!("input {t}"),
        ("a", _) => "link".into(),
        (t, _) if !s("role").is_empty() && t != "button" => s("role"),
        (t, _) => t.to_string(),
    };
    let value = s("value");
    let mut out = if name.is_empty() { kind } else { format!("{kind} \"{name}\"") };
    if !value.is_empty() {
        out.push_str(&format!(" ({value})"));
    }
    out
}

/// One step in words: `type into input "End": 10 Dec 2026`.
pub fn step(v: &Value) -> String {
    let value = v["value"].as_str().unwrap_or_default();
    let url = v["url"].as_str().unwrap_or_default();
    match v["kind"].as_str().unwrap_or_default() {
        "buka" => format!("buka {url}"),
        "halaman" => format!("halaman berganti ke {url}"),
        "klik" => format!("klik {}", element(&v["el"])),
        "ketik" => format!("ketik di {}: {value}", element(&strip_value(&v["el"]))),
        "pilih" => format!("pilih di {}: {value}", element(&strip_value(&v["el"]))),
        "centang" => format!("centang {}: {value}", element(&strip_value(&v["el"]))),
        "tombol" => format!("tekan {value} di {}", element(&strip_value(&v["el"]))),
        other => other.to_string(),
    }
}

fn strip_value(el: &Value) -> Value {
    let mut el = el.clone();
    if let Some(o) = el.as_object_mut() {
        o.remove("value");
    }
    el
}

/// An example for the agent: its kind, the steps, and the marks after the step they follow.
pub fn describe(ex: &Example) -> String {
    let mut lines = vec![format!("Contoh \"{}\" ({}):", ex.name, ex.kind)];
    for (i, s) in ex.steps.iter().enumerate() {
        lines.push(format!("  {}. {}", i + 1, step(s)));
        for m in ex.marks.iter().filter(|m| m.step == i + 1) {
            lines.push(format!("     tanda {} di {}: {}", m.kind, element(&m.el), m.note));
        }
    }
    for m in ex.marks.iter().filter(|m| m.step == 0 || m.step > ex.steps.len()) {
        lines.push(format!("  tanda {} di {}: {}", m.kind, element(&m.el), m.note));
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn root() -> PathBuf {
        std::env::temp_dir().join(format!("jt-qa-ex-{}-{}", std::process::id(), crate::helpers::time::now_ms()))
    }

    #[test]
    fn an_example_with_a_negative_mark_is_negative_and_reads_as_steps() {
        let root = root();
        let steps = vec![
            json!({ "kind": "buka", "url": "http://host.docker.internal:3000/leave/new" }),
            json!({ "kind": "ketik", "el": { "tag": "input", "label": "End", "value": "10 Dec 2026" }, "value": "10 Dec 2026" }),
        ];
        let mark = Mark { el: json!({ "tag": "input", "label": "End", "value": "10 Dec 2026" }), note: " Must be refused ".into(), kind: NEGATIVE.into(), step: 2 };
        let ex = save(&root, "End before start", steps, vec![mark]).unwrap();
        assert_eq!(ex.kind, NEGATIVE);
        assert_eq!(list(&root), vec![ex.clone()]);
        let text = describe(&ex);
        assert!(text.contains("2. ketik di input \"End\": 10 Dec 2026"), "{text}");
        assert!(text.contains("tanda negatif di input \"End\" (10 Dec 2026): Must be refused"), "{text}");
        delete(&root, &ex.id).unwrap();
        assert!(list(&root).is_empty() && delete(&root, &ex.id).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_example_needs_a_name_and_marks_need_words() {
        let root = root();
        assert!(save(&root, " ", vec![json!({ "kind": "klik" })], vec![]).is_err());
        assert!(save(&root, "Kosong", vec![], vec![]).is_err());
        let bare = Mark { el: json!({}), note: " ".into(), kind: POSITIVE.into(), step: 0 };
        assert!(save(&root, "Tanpa kata", vec![], vec![bare.clone()]).is_err());
        assert!(save(&root, "Aneh", vec![], vec![Mark { kind: "mungkin".into(), note: "x".into(), ..bare }]).is_err());
        assert_eq!(element(&json!({ "tag": "button", "text": "Send request" })), "button \"Send request\"");
        assert_eq!(element(&json!({ "tag": "a", "text": "Riwayat" })), "link \"Riwayat\"");
    }
}
