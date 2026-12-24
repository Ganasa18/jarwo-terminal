//! What a run found, for people (laporan.md, and laporan.html by sheet.rs) and for programs (laporan.json):
//! every scenario with what proves it, each defect once with the shortest way
//! to it, and what the run cost.

use std::collections::BTreeMap;
use std::path::Path;

use serde::Serialize;
use serde_json::{json, Value};

use super::check::{Checked, Verdict};
use super::decide::Spent;
use super::plan::Scenario;
use super::walk::{Did, Outcome, Result1};
use crate::domains::qa::page::hash;

impl Result1 {
    /// A scenario that never started.
    pub fn none(hasil: Outcome, sebab: &'static str, pesan: String) -> Result1 {
        Result1 { hasil, sebab, pesan, periksa: vec![], langkah: vec![], gambar: vec![], ms: 0, jalan: vec![], sent: false, temuan: vec![] }
    }
}

#[derive(Serialize)]
pub struct Row {
    pub nama: String,
    pub jenis: String,
    pub tujuan: String,
    pub hasil: Outcome,
    pub sebab: &'static str,
    pub pesan: String,
    pub periksa: Vec<Checked>,
    pub langkah: Vec<Did>,
    pub gambar: Vec<String>,
    pub ms: u64,
}

impl Row {
    pub fn of(s: &Scenario, r: Result1) -> Row {
        Row { nama: s.nama.clone(), jenis: s.jenis.clone(), tujuan: s.tujuan.clone(), hasil: r.hasil, sebab: r.sebab, pesan: r.pesan, periksa: r.periksa, langkah: r.langkah, gambar: r.gambar, ms: r.ms }
    }
}

#[derive(Serialize)]
pub struct Defect {
    /// The same fault met twice has the same one.
    pub sidik: String,
    pub judul: String,
    pub jenis: String,
    /// tinggi: something is lost, doubled or broken; sedang; rendah.
    pub parah: &'static str,
    pub harapan: String,
    pub terlihat: String,
    pub langkah: Vec<String>,
    pub bukti: Vec<String>,
    pub skenario: Vec<String>,
    /// Walked once more on fresh data; null: not tried.
    pub terulang: Option<bool>,
}

#[derive(Serialize)]
pub struct Report {
    pub tujuan: String,
    pub url: String,
    pub versi: String,
    pub penyedia: Vec<String>,
    pub paralel: usize,
    pub asumsi: Vec<String>,
    pub ms: u64,
    pub skenario: Vec<Row>,
    pub cacat: Vec<Defect>,
    pub terpakai: Spent,
    /// Per stage in ms: n, p50, p95, p99.
    pub waktu: BTreeMap<String, Value>,
    pub hitungan: BTreeMap<String, u32>,
    pub tanya: Vec<Value>,
    pub peta: Value,
    pub bersih: Value,
    pub dihentikan: bool,
}

impl Report {
    pub fn passed(&self) -> bool { !self.dihentikan && !self.skenario.is_empty() && self.skenario.iter().all(|s| s.hasil == Outcome::PASS) }
}

/// Without numbers and quoted data: two runs of the same fault look the same.
fn plain(t: &str) -> String {
    let mut out = String::new();
    let mut quoted = false;
    for c in t.chars() {
        if c == '"' { quoted = !quoted; continue; }
        if !quoted && !c.is_ascii_digit() { out.push(c); }
    }
    out
}

pub fn defects(s: &Scenario, r: &Result1) -> Vec<Defect> {
    let langkah: Vec<String> = r.langkah.iter().filter(|d| d.berubah || !d.galat.is_empty() || d.n as usize == r.langkah.len()).map(|d| d.aksi.clone()).collect();
    let bukti: Vec<String> = r.gambar.iter().rev().take(2).rev().cloned().collect();
    let mut out: Vec<Defect> = r.periksa.iter().filter(|c| c.wajib).filter_map(|c| {
        let Verdict::Tidak(seen) = &c.hasil else { return None };
        let parah = match c.jenis.as_str() { "api" | "jaringan" | "tanpa_galat" | "baris" => "tinggi", "tata_letak" => "rendah", _ => "sedang" };
        // Layout and script faults are the page's, whichever scenario met them.
        let of = if matches!(c.jenis.as_str(), "tata_letak" | "tanpa_galat") { format!("{} {}", c.jenis, plain(seen)) } else { format!("{} {} {}", s.nama, c.jenis, plain(&c.nama)) };
        Some(Defect { sidik: format!("{:016x}", hash(of)), judul: c.nama.clone(), jenis: c.jenis.clone(), parah, harapan: c.harapan.clone(), terlihat: seen.clone(), langkah: langkah.clone(), bukti: bukti.clone(), skenario: vec![s.nama.clone()], terulang: None })
    }).collect();
    out.extend(r.temuan.iter().map(|(at, what)| Defect {
        sidik: format!("{:016x}", hash(format!("{} {}", if what.starts_with("halaman melebar") { "tata_letak" } else { "jelajah" }, plain(what)))), judul: format!("{at}: {}", what.chars().take(80).collect::<String>()), jenis: "jelajah".into(),
        parah: if what.contains("script:") || what.contains("→ 5") { "tinggi" } else { "rendah" }, harapan: "halaman tanpa galat dan muat di layar".into(), terlihat: what.clone(),
        langkah: vec![format!("open {at}")], bukti: bukti.clone(), skenario: vec![s.nama.clone()], terulang: None,
    }));
    out
}

pub fn percentiles(all: &[f64]) -> Value {
    let mut v = all.to_vec();
    v.sort_by(f64::total_cmp);
    let at = |p: f64| v.get(((v.len() as f64 * p).ceil() as usize).saturating_sub(1)).map(|x| (x * 10.0).round() / 10.0);
    json!({ "n": v.len(), "p50": at(0.5), "p95": at(0.95), "p99": at(0.99) })
}

fn text(r: &Report) -> String {
    let count = |o: Outcome| r.skenario.iter().filter(|s| s.hasil == o).count();
    let mut out = vec![format!("# {}", r.tujuan), String::new(), format!("{}{}", r.url, if r.versi.is_empty() { String::new() } else { format!(" · versi {}", r.versi) })];
    let sums: Vec<String> = [Outcome::PASS, Outcome::FAIL, Outcome::BLOCKED, Outcome::INCONCLUSIVE, Outcome::TIMEOUT, Outcome::CANCELLED].into_iter().filter(|o| count(*o) > 0).map(|o| format!("{} {o:?}", count(o))).collect();
    out.push(format!("{} dalam {:.1} detik · {} pertanyaan ke model · {} token · ${:.5}", sums.join(", "), r.ms as f64 / 1000.0, r.terpakai.tanya, r.terpakai.token, r.terpakai.biaya));
    if !r.cacat.is_empty() { out.extend([String::new(), "## Cacat".into()]); }
    for (i, d) in r.cacat.iter().enumerate() {
        out.extend([String::new(), format!("### {}. {} ({})", i + 1, d.judul, d.parah), format!("- Seharusnya: {}", d.harapan), format!("- Terlihat: {}", d.terlihat), format!("- Skenario: {}", d.skenario.join(", "))]);
        out.push(format!("- Diulang dengan data baru: {}", match d.terulang { Some(true) => "terjadi lagi", Some(false) => "tidak terjadi lagi", None => "tidak dicoba" }));
        if !d.bukti.is_empty() { out.push(format!("- Bukti: {}", d.bukti.join(", "))); }
        out.push("- Langkah:".into());
        out.extend(d.langkah.iter().enumerate().map(|(n, l)| format!("  {}. {l}", n + 1)));
    }
    out.extend([String::new(), "## Skenario".into()]);
    for s in &r.skenario {
        out.extend([String::new(), format!("### {} · {:?}", s.nama, s.hasil), format!("{} ({} langkah, {:.1} detik){}", s.pesan, s.langkah.len(), s.ms as f64 / 1000.0, if s.sebab.is_empty() { String::new() } else { format!(" · sebab: {}", s.sebab) })]);
        out.extend(s.periksa.iter().map(|c| { let (m, t) = match &c.hasil { Verdict::Ya(t) => ("terbukti", t), Verdict::Tidak(t) => ("TIDAK", t), Verdict::TakTerlihat(t) => ("tidak terlihat", t) }; format!("- {m}: {} · seharusnya {} · {t}{}", c.nama, c.harapan, if c.wajib { "" } else { " (tidak wajib)" }) }));
        out.extend(s.langkah.iter().map(|d| format!("  {}. {} · {} ({}){}", d.n, d.aksi, d.oleh, d.alasan, if d.galat.is_empty() { String::new() } else { format!(" · gagal: {}", d.galat) })));
    }
    if !r.asumsi.is_empty() { out.extend([String::new(), "## Asumsi perencana, belum dikonfirmasi".into()]); out.extend(r.asumsi.iter().map(|a| format!("- {a}"))); }
    out.extend([String::new(), "## Waktu per tahap (ms)".into(), String::new(), "| tahap | n | p50 | p95 | p99 |".into(), "|---|---|---|---|---|".into()]);
    out.extend(r.waktu.iter().map(|(k, v)| format!("| {k} | {} | {} | {} | {} |", v["n"], v["p50"], v["p95"], v["p99"])));
    out.join("\n") + "\n"
}

pub fn write(dir: &Path, r: &Report) -> Result<(), String> {
    std::fs::write(dir.join("laporan.json"), serde_json::to_string_pretty(r).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("laporan.html"), super::sheet::html(r)).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("laporan.md"), text(r)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percentiles_of_few_and_none() {
        assert_eq!(percentiles(&[3.0, 1.0, 2.0]), json!({ "n": 3, "p50": 2.0, "p95": 3.0, "p99": 3.0 }));
        assert_eq!(percentiles(&[])["p50"], Value::Null);
    }

    #[test]
    fn the_same_fault_has_the_same_mark_whatever_its_data() {
        let s: Scenario = serde_json::from_value(json!({ "nama": "A", "tujuan": "a", "periksa": [] })).unwrap();
        let of = |nama: &str, seen: &str| {
            let mut r = Result1::none(Outcome::FAIL, "produk", String::new());
            r.periksa = vec![Checked { nama: nama.into(), jenis: "api".into(), wajib: true, harapan: "1".into(), hasil: Verdict::Tidak(seen.into()) }];
            defects(&s, &r).remove(0)
        };
        assert_eq!(of("saved \"Toko abc\"", "0").sidik, of("saved \"Toko xyz\"", "2").sidik);
        assert_ne!(of("saved", "0").sidik, of("listed", "0").sidik);
        assert_eq!(of("saved", "0").parah, "tinggi");
    }
}
