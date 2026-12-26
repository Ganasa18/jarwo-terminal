//! A whole plan, run: one headless browser, a context of its own per scenario,
//! as many at once as the plan allows, one budget for all of them. A scenario
//! waits for those it needs; a failure is walked once more on fresh data to
//! see whether it comes back; what passed is remembered for the next run.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::STANDARD, Engine};
use futures_util::stream::{FuturesUnordered, StreamExt};
use serde_json::{json, Value};

use super::act::{Action, Candidate};
use super::check::Verdict;
use super::decide::{Health, Odds, Spent, Trouble};
use super::plan::{Data, Plan, Scenario};
use super::report::{self, Defect, Report, Row};
use super::tab::Tab;
use super::walk::{Did, Outcome, Result1, Walker};
use crate::domains::qa::page::{hash, route};

const MAX_PICTURES: u32 = 400;
const MAX_AGAIN: usize = 5;
const TRAIL: usize = 12;

/// What the pages and the ways between them turned out to be.
#[derive(Default)]
struct Graph {
    pages: HashMap<u64, String>,
    ways: HashSet<(u64, String, u64)>,
    visited: BTreeSet<String>,
    taken: BTreeSet<String>,
    /// By page: what was seen there and not tried.
    open: BTreeMap<String, HashSet<String>>,
    returned: HashMap<String, u32>,
}

/// What all workers share.
pub struct Shared {
    pub plan: Plan,
    pub stop: AtomicBool,
    pub spent: Mutex<Spent>,
    pub health: Health,
    dir: PathBuf,
    begun: Instant,
    pictures: AtomicU32,
    times: Mutex<BTreeMap<String, Vec<f64>>>,
    counts: Mutex<BTreeMap<String, u32>>,
    asks: Mutex<Vec<Value>>,
    graph: Mutex<Graph>,
    now: Mutex<BTreeMap<String, Value>>,
}

/// One address for all records of a kind: /merchants/12 and /merchants/13.
fn kind(url: &str) -> String { route(url).split('/').map(|p| if !p.is_empty() && p.chars().any(|c| c.is_ascii_digit()) { "#" } else { p }).collect::<Vec<_>>().join("/") }

pub fn way(c: &Candidate) -> String {
    if !c.href.is_empty() { return kind(&c.href); }
    c.act.target().map(|t| format!("{}:{}", t.role, t.name)).unwrap_or_default()
}

impl Shared {
    fn new(plan: Plan, dir: &Path) -> Shared {
        Shared {
            plan, dir: dir.to_path_buf(), stop: AtomicBool::new(false), spent: Mutex::default(), health: Health::default(), begun: Instant::now(), pictures: AtomicU32::new(0),
            times: Mutex::default(), counts: Mutex::default(), asks: Mutex::default(), graph: Mutex::default(), now: Mutex::default(),
        }
    }

    pub fn paused(&self) -> bool { self.dir.join("jeda").exists() }
    pub fn time(&self, what: &str, from: Instant) { self.times.lock().unwrap().entry(what.into()).or_default().push(from.elapsed().as_secs_f64() * 1000.0); }
    pub fn count(&self, what: &str) { *self.counts.lock().unwrap().entry(what.into()).or_default() += 1; }
    pub fn trouble(&self, who: &str, e: &Trouble) { self.count(&format!("{who}_{}", serde_json::to_value(e).ok().and_then(|v| v.as_str().map(String::from)).unwrap_or_default())); }

    /// Every answer of a model, to see later how sure it was and whether that was right.
    pub fn asked(&self, scenario: &str, who: &str, o: &Odds, c: &[Candidate], data: &Data) {
        let said = c.iter().find(|c| c.key == o.kunci).map(|c| data.redact(&c.act.say())).unwrap_or_else(|| "tidak ada".into());
        self.asks.lock().unwrap().push(json!({ "skenario": scenario, "oleh": who, "pilihan": said, "dari": c.len(), "peluang": o.peluang, "selisih": o.selisih, "entropi": o.entropi, "token": o.token, "biaya": o.biaya, "ms": o.ms }));
    }

    pub fn walked(&self, from: u64, from_route: &str, say: &str, to: u64, to_route: &str) {
        let mut g = self.graph.lock().unwrap();
        for (h, r) in [(from, from_route), (to, to_route)] { g.pages.insert(h, r.into()); g.visited.insert(kind(r)); }
        g.ways.insert((from, say.into(), to));
    }

    /// Nobody took this way yet.
    pub fn fresh(&self, c: &Candidate) -> bool {
        let g = self.graph.lock().unwrap();
        let w = way(c);
        !g.taken.contains(&w) && (c.href.is_empty() || !g.visited.contains(&w))
    }
    pub fn take(&self, c: &Candidate, at: &str, others: impl Iterator<Item = String>) {
        let mut g = self.graph.lock().unwrap();
        g.open.insert(at.into(), others.collect());
        g.taken.insert(way(c));
    }
    /// A known page that still has a way nobody took.
    pub fn untried(&self) -> Option<String> {
        let mut g = self.graph.lock().unwrap();
        let gone: BTreeSet<String> = g.taken.union(&g.visited).cloned().collect();
        let at = g.open.iter().filter(|(at, ways)| ways.iter().any(|w| !gone.contains(w)) && g.returned.get(*at).is_none_or(|n| *n < 4)).map(|(at, _)| at.clone()).next()?;
        *g.returned.entry(at.clone()).or_default() += 1;
        Some(at)
    }

    pub fn save_picture(&self, lane: usize, scenario: &str, about: &str, b64: &str) -> String {
        let n = self.pictures.fetch_add(1, Ordering::Relaxed) + 1;
        if n > MAX_PICTURES { return String::new(); }
        let plain = |t: &str, max: usize| t.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect::<String>().split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-").chars().take(max).collect::<String>();
        let name = format!("{n:03}-w{lane}-{}-{}.jpg", plain(scenario, 24), plain(about, 36));
        if STANDARD.decode(b64).ok().and_then(|b| std::fs::write(self.dir.join(&name), b).ok()).is_none() { return String::new(); }
        self.doing(scenario, json!({ "status": "berjalan", "pekerja": lane, "gambar": name }));
        name
    }

    pub fn said(&self, lane: usize, scenario: &str, d: &Did) {
        let odds = d.peluang.map(|p| format!(" {:.0}%", p * 100.0)).unwrap_or_default();
        println!("[w{lane}] {scenario} · {} · {} · {}{odds} · {} ms{}", d.n, d.aksi, d.oleh, d.ms, if d.galat.is_empty() { String::new() } else { format!(" · {}", d.galat) });
        // The last steps, for who looks at this one alone.
        let mut trail = self.now.lock().unwrap().get(scenario).and_then(|w| w["jejak"].as_array().cloned()).unwrap_or_default();
        trail.push(json!({ "apa": d.apa, "at": self.begun.elapsed().as_millis() as u64 }));
        if trail.len() > TRAIL { trail.remove(0); }
        self.doing(scenario, json!({ "status": "berjalan", "pekerja": lane, "langkah": d.n, "apa": d.apa, "oleh": d.oleh, "jejak": trail }));
    }

    /// The way is walked; now what it led to is judged.
    pub fn judging(&self, lane: usize, scenario: &str) { self.doing(scenario, json!({ "status": "berjalan", "pekerja": lane, "apa": { "aksi": "periksa" }, "oleh": "" })); }

    /// What changed about a scenario being walked; the rest of it stays.
    fn doing(&self, scenario: &str, news: Value) {
        let mut now = self.now.lock().unwrap();
        let old = now.entry(scenario.into()).or_insert_with(|| json!({}));
        if let (Some(old), Value::Object(news)) = (old.as_object_mut(), news) { old.extend(news); }
        drop(now);
        self.progress();
    }

    fn told(&self, scenario: &str, status: Value) { self.now.lock().unwrap().insert(scenario.into(), status); self.progress(); }

    /// kemajuan.json: what a watcher shows while it runs.
    fn progress(&self) {
        // One worker at a time, and whole: it is read while it is written.
        let now = self.now.lock().unwrap();
        let v = json!({ "url": self.plan.url, "versi": self.plan.versi, "butuh": self.plan.skenario.iter().map(|s| (s.nama.clone(), json!(s.setelah))).collect::<serde_json::Map<_, _>>(), "ms": self.begun.elapsed().as_millis() as u64, "jeda": self.paused(), "terpakai": *self.spent.lock().unwrap(), "skenario": *now });
        let part = self.dir.join("kemajuan.tmp");
        let _ = std::fs::write(&part, v.to_string()).and_then(|_| std::fs::rename(&part, self.dir.join("kemajuan.json")));
    }
}

/// Letters of this run only, for its data.
fn salt() -> String {
    static N: AtomicU32 = AtomicU32::new(0);
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
    let mut h = hash((t, std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
    (0..8).map(|_| { let c = b"abcdefghjkmnpqrstuvwxyz23456789"[(h % 31) as usize] as char; h /= 31; c }).collect()
}

/// The way a scenario passed before, by app version and what it asks.
struct Memory(PathBuf);

impl Memory {
    fn file(&self, p: &Plan, s: &Scenario) -> PathBuf {
        let of = json!([super::plan::origin(&p.url), p.versi, s.nama, s.tujuan, s.mulai, s.data, s.kosongkan, s.layar, s.masuk, s.gangguan]).to_string();
        self.0.join(format!("{:016x}.json", hash(of)))
    }
    fn read(&self, p: &Plan, s: &Scenario) -> Option<Vec<Action>> { serde_json::from_str(&std::fs::read_to_string(self.file(p, s)).ok()?).ok() }
    /// Names and roles only: what was typed is not in an action.
    fn keep(&self, p: &Plan, s: &Scenario, way: &[Action]) {
        if way.is_empty() || s.jenis == "jelajah" { return; }
        let _ = std::fs::create_dir_all(&self.0);
        if let Ok(t) = serde_json::to_string(way) { let _ = std::fs::write(self.file(p, s), t); }
    }
    /// It no longer leads there.
    fn forget(&self, p: &Plan, s: &Scenario) { let _ = std::fs::remove_file(self.file(p, s)); }
}

async fn walk(sh: &Shared, ws: &str, s: &Scenario, data: &Data, lane: usize, memory: Option<Vec<Action>>, evidence: bool) -> Result1 {
    let limits = s.batas.clone().unwrap_or_else(|| sh.plan.batas.clone());
    let mut tries = 0;
    loop {
        tries += 1;
        let tab = match Tab::open(ws, s.layar.unwrap_or([1440, 900]), sh.plan.allowed(), s.gangguan.clone()).await {
            Ok(t) => t,
            Err(e) => return Result1::none(Outcome::BLOCKED, "lingkungan", format!("browser: {e}")),
        };
        let r = Walker::new(sh, tab, data, &s.nama, lane, limits.clone(), memory.clone(), evidence).run(s).await;
        // A browser that fell over is no finding; once more, unless something was sent already.
        if r.sebab == "lingkungan" && !r.sent && tries == 1 && r.pesan.contains("browser") { sh.count("ulang_browser"); continue; }
        return r;
    }
}

/// The scenarios this one needs, first to last, itself last.
fn chain<'a>(plan: &'a Plan, s: &'a Scenario) -> Vec<&'a Scenario> {
    let mut out: Vec<&Scenario> = Vec::new();
    for d in &s.setelah { if let Some(x) = plan.skenario.iter().find(|x| x.nama == *d) { for y in chain(plan, x) { if !out.iter().any(|o| o.nama == y.nama) { out.push(y); } } } }
    out.push(s);
    out
}

/// The first scenario of the family one belongs to, however they hang together.
fn group(plan: &Plan, i: usize) -> usize {
    let at = |n: &String| plan.skenario.iter().position(|s| s.nama == *n);
    let mut of: Vec<usize> = (0..plan.skenario.len()).collect();
    for (j, s) in plan.skenario.iter().enumerate() {
        for d in s.setelah.iter().filter_map(at) {
            let (a, b) = (of[j].min(of[d]), of[j].max(of[d]));
            of.iter_mut().filter(|x| **x == b).for_each(|x| *x = a);
        }
    }
    of[i]
}

/// Whether a failure comes back on fresh data in a fresh browser; None: that could not be tried.
async fn again(sh: &Shared, ws: &str, s: &Scenario, ways: &HashMap<String, Vec<Action>>, failed: &str) -> Option<bool> {
    let data = Data::new(&sh.plan, &salt()).ok()?;
    for x in chain(&sh.plan, s) {
        let r = walk(sh, ws, x, &data, 0, ways.get(&x.nama).cloned(), false).await;
        if x.nama == s.nama {
            return match r.hasil {
                Outcome::FAIL => Some(r.periksa.iter().any(|c| c.jenis == failed && matches!(c.hasil, Verdict::Tidak(_)))),
                Outcome::PASS => Some(false),
                _ => None,
            };
        }
        if r.hasil != Outcome::PASS { return None; }
    }
    None
}

pub struct Options { pub memory: bool, pub repeat: bool }

/// Runs the plan in `dir`; its report is written there too.
pub async fn run(plan: Plan, dir: &Path, o: Options) -> Result<Report, String> {
    // Scenarios that build on each other share their data; the others never meet.
    let data: Vec<Data> = { let mut by: HashMap<usize, Data> = HashMap::new(); (0..plan.skenario.len()).map(|i| { let g = group(&plan, i); if let Some(d) = by.get(&g) { return Ok(d.clone()); } let d = Data::new(&plan, &salt())?; by.insert(g, d.clone()); Ok(d) }).collect::<Result<_, String>>()? };
    let sh = Shared::new(plan, dir);
    let profile = dir.join(".browser");
    let from = Instant::now();
    let browser = { let p = profile.clone(); tokio::task::spawn_blocking(move || crate::domains::design::capture::launch(&p)).await.map_err(|e| e.to_string())?? };
    sh.time("buka_browser", from);
    let ws = browser.ws.clone();
    sh.progress();
    let memory = Memory(dir.parent().unwrap_or(dir).join("ingatan"));
    let mut waiting: Vec<usize> = (0..sh.plan.skenario.len()).collect();
    let mut done: HashMap<String, Result1> = HashMap::new();
    let (mut lanes, mut keys): (HashSet<usize>, HashSet<String>) = (HashSet::new(), HashSet::new());
    let watch = async { loop { if dir.join("stop").exists() { sh.stop.store(true, Ordering::Relaxed); } tokio::time::sleep(Duration::from_millis(100)).await; } };
    let work = async {
        let mut running = FuturesUnordered::new();
        loop {
            let mut next = Vec::new();
            for i in std::mem::take(&mut waiting) {
                let s = &sh.plan.skenario[i];
                if sh.stop.load(Ordering::Relaxed) { finish(&sh, s, Result1::none(Outcome::CANCELLED, "", "dihentikan pemilik".into()), &mut done); continue; }
                if let Some(d) = s.setelah.iter().find(|d| done.get(*d).is_some_and(|r| r.hasil != Outcome::PASS)) {
                    finish(&sh, s, Result1::none(Outcome::BLOCKED, "lingkungan", format!("butuh \"{d}\" lulus dulu")), &mut done);
                    continue;
                }
                let ready = s.setelah.iter().all(|d| done.contains_key(d)) && (s.kunci.is_empty() || !keys.contains(&s.kunci));
                if !ready || running.len() >= sh.plan.paralel { next.push(i); continue; }
                let lane = (1..).find(|l| !lanes.contains(l)).unwrap_or(1);
                lanes.insert(lane);
                if !s.kunci.is_empty() { keys.insert(s.kunci.clone()); }
                let known = if o.memory { memory.read(&sh.plan, s) } else { None };
                let (sh, ws, data) = (&sh, ws.as_str(), &data[i]);
                running.push(async move { (i, lane, walk(sh, ws, s, data, lane, known, true).await) });
            }
            let turned = next.len() < waiting.len();
            waiting = next;
            match running.next().await {
                Some((i, lane, r)) => {
                    let s = &sh.plan.skenario[i];
                    lanes.remove(&lane);
                    keys.remove(&s.kunci);
                    if r.hasil == Outcome::PASS { memory.keep(&sh.plan, s, &r.jalan); } else { memory.forget(&sh.plan, s); }
                    finish(&sh, s, r, &mut done);
                }
                None if waiting.is_empty() => break,
                None if turned => {}
                None => tokio::time::sleep(Duration::from_millis(20)).await,
            }
        }
    };
    tokio::select! { _ = work => {}, _ = watch => {} }

    let mut rows: Vec<Row> = Vec::new();
    let mut defects: Vec<Defect> = Vec::new();
    let mut tried = 0;
    let ways: HashMap<String, Vec<Action>> = done.iter().map(|(n, r)| (n.clone(), r.jalan.clone())).collect();
    for s in &sh.plan.skenario {
        let Some(r) = done.remove(&s.nama) else { continue };
        if r.hasil == Outcome::FAIL {
            for mut d in report::defects(s, &r) {
                if let Some(old) = defects.iter_mut().find(|x| x.sidik == d.sidik) { old.skenario.extend(d.skenario); continue; }
                if o.repeat && tried < MAX_AGAIN && !sh.stop.load(Ordering::Relaxed) && s.jenis != "jelajah" {
                    tried += 1;
                    println!("Mengulang kegagalan \"{}\" dengan data baru…", s.nama);
                    d.terulang = again(&sh, &ws, s, &ways, &d.jenis).await;
                }
                defects.push(d);
            }
        }
        rows.push(Row::of(s, r));
    }
    let pid = browser.pid();
    let _ = tokio::task::spawn_blocking(move || browser.close()).await;
    let clean = std::fs::remove_dir_all(&profile).is_ok() || { tokio::time::sleep(Duration::from_millis(500)).await; std::fs::remove_dir_all(&profile).is_ok() };
    let g = sh.graph.lock().unwrap();
    let report = Report {
        tujuan: sh.plan.tujuan.clone(), url: sh.plan.url.clone(), versi: sh.plan.versi.clone(), penyedia: sh.plan.penyedia.clone(), paralel: sh.plan.paralel, asumsi: sh.plan.asumsi.clone(),
        ms: sh.begun.elapsed().as_millis() as u64, skenario: rows, cacat: defects, terpakai: sh.spent.lock().unwrap().clone(),
        waktu: sh.times.lock().unwrap().iter().map(|(k, v)| (k.clone(), report::percentiles(v))).collect(),
        hitungan: sh.counts.lock().unwrap().clone(), tanya: std::mem::take(&mut *sh.asks.lock().unwrap()),
        peta: json!({ "keadaan": g.pages.len(), "jalan": g.ways.len(), "alamat": g.visited }),
        bersih: json!({ "browser_pid": pid, "profil_dihapus": clean }), dihentikan: sh.stop.load(Ordering::Relaxed),
    };
    report::write(dir, &report)?;
    Ok(report)
}

fn finish(sh: &Shared, s: &Scenario, r: Result1, done: &mut HashMap<String, Result1>) {
    println!("{} | {} | {}{}", if r.hasil == Outcome::PASS { "PASS" } else { "FAIL" }, s.nama, if r.hasil == Outcome::PASS { String::new() } else { format!("{:?}: ", r.hasil) }, r.pesan.replace('\n', " "));
    sh.told(&s.nama, json!({ "status": format!("{:?}", r.hasil), "pesan": r.pesan, "langkah": r.langkah.len(), "ms": r.ms }));
    done.insert(s.nama.clone(), r);
}

#[cfg(test)]
mod tests {
    use super::super::act::{Risk, Target};
    use super::super::plan::tests::plan;
    use super::*;

    fn dir(name: &str) -> PathBuf { let d = std::env::temp_dir().join(format!("jt-auto-{}-{name}-{}", std::process::id(), salt())); std::fs::create_dir_all(&d).unwrap(); d }

    #[test]
    fn a_remembered_way_belongs_to_one_version_and_holds_no_values() {
        let p = |v: &str| { let mut j = plan(json!({ "nama": "A", "tujuan": "a", "data": ["pin"], "periksa": [{ "jenis": "teks", "teks": "x" }] })); j["versi"] = json!(v); Plan::parse(&j.to_string()).unwrap() };
        let (one, two, d) = (p("1"), p("2"), dir("memory"));
        let m = Memory(d.clone());
        let way = vec![Action::Isi { di: Target { role: "input".into(), name: "PIN".into(), row: String::new() }, data: "pin".into() }];
        m.keep(&one, &one.skenario[0], &way);
        assert_eq!(m.read(&one, &one.skenario[0]).unwrap(), way);
        assert!(m.read(&two, &two.skenario[0]).is_none(), "another version starts anew");
        assert!(!std::fs::read_to_string(m.file(&one, &one.skenario[0])).unwrap().contains("918273"));
        m.forget(&one, &one.skenario[0]);
        assert!(m.read(&one, &one.skenario[0]).is_none());
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn exploring_takes_each_way_once_and_goes_back_for_the_rest() {
        let d = dir("graph");
        let sh = Shared::new(Plan::parse(&plan(json!({ "nama": "A", "tujuan": "a", "jenis": "jelajah", "periksa": [] })).to_string()).unwrap(), &d);
        let c = |name: &str, href: &str| Candidate { key: String::new(), act: Action::Klik { di: Target { role: "link".into(), name: name.into(), row: String::new() } }, risk: Risk::Aman, score: 0.0, fit: 0.0, submit: false, href: href.into(), data: String::new() };
        let (a, b) = (c("A", "http://x/m/1"), c("Help", ""));
        assert!(sh.fresh(&a) && sh.fresh(&b));
        sh.take(&a, "/", [way(&b)].into_iter());
        assert!(!sh.fresh(&c("Other", "http://x/m/22")), "one record stands for its kind");
        assert_eq!(sh.untried().as_deref(), Some("/"));
        sh.take(&b, "/", std::iter::empty());
        assert_eq!(sh.untried(), None);
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn what_a_scenario_needs_comes_first() {
        let mut j = plan(json!({ "nama": "A", "tujuan": "a", "periksa": [{ "jenis": "teks", "teks": "x" }] }));
        for (n, needs) in [("B", json!(["A"])), ("C", json!(["A", "B"]))] { let mut s = j["skenario"][0].clone(); s["nama"] = json!(n); s["setelah"] = needs; j["skenario"].as_array_mut().unwrap().push(s); }
        let p = Plan::parse(&j.to_string()).unwrap();
        assert_eq!((group(&p, 0), group(&p, 2)), (0, 0));
        let mut alone = j.clone();
        alone["skenario"][1]["setelah"] = json!([]);
        alone["skenario"][2]["setelah"] = json!(["B"]);
        let q = Plan::parse(&alone.to_string()).unwrap();
        assert_eq!((group(&q, 0), group(&q, 1), group(&q, 2)), (0, 1, 1));
        assert_eq!(chain(&p, &p.skenario[2]).iter().map(|s| s.nama.as_str()).collect::<String>(), "ABC");
        assert!(salt() != salt() && salt().len() == 8);
    }
}
