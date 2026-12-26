//! One scenario, walked: look, list what is possible, decide, do, look again,
//! until its goal shows or a limit ends it. Nothing is sent twice on a guess,
//! and what did nothing is not tried again on the same page.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;

use super::act::{candidates, perform, Action, Aim, Candidate, Past, Risk, Target};
use super::check::{self, Checked, Verdict};
use super::decide::{self, Ask, Odds, Say, Trouble};
use super::plan::{Check, Data, Limits, Scenario};
use super::run::Shared;
use super::tab::Tab;
use crate::domains::qa::page::{circling, hash, print, route, s, Print, Step};

/// One step as it goes into the report: names only, no values.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Did {
    pub n: u32,
    pub aksi: String,
    /// The same as data: what a page says of it in its own language.
    pub apa: Value,
    pub oleh: String,
    pub alasan: String,
    pub halaman: String,
    pub kandidat: usize,
    /// Where the chosen one stood in our own ranking, from 1.
    pub peringkat: usize,
    pub peluang: Option<f64>,
    pub berubah: bool,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub galat: String,
    pub gambar: String,
    pub ms: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum Outcome { PASS, FAIL, BLOCKED, INCONCLUSIVE, CANCELLED, TIMEOUT }

/// How the walk ended, before anything is judged.
#[derive(Debug, PartialEq)]
pub enum End {
    /// What shows on the page is what was expected.
    Reached,
    /// Everything was filled and sent; the checks say what came of it.
    Sent,
    /// No way on that anyone was sure of.
    Lost(String),
    Limit(&'static str),
    Late,
    Stopped,
    Env(String),
    Human,
}

enum Goal<'a> { Text(String), Checks(&'a [Check]) }

pub struct Result1 {
    pub hasil: Outcome,
    /// produk, otomasi, keputusan, lingkungan, batas, manusia or empty.
    pub sebab: &'static str,
    pub pesan: String,
    pub periksa: Vec<Checked>,
    pub langkah: Vec<Did>,
    pub gambar: Vec<String>,
    pub ms: u64,
    /// The actions that got somewhere, to walk it again.
    pub jalan: Vec<Action>,
    pub sent: bool,
    /// Exploring: what looked wrong on the way.
    pub temuan: Vec<(String, String)>,
}

pub struct Walker<'a> {
    pub sh: &'a Shared,
    pub tab: Tab,
    pub data: &'a Data,
    pub name: &'a str,
    pub lane: usize,
    /// Off for a second try whose only use is its outcome.
    pub evidence: bool,
    limits: Limits,
    begun: Instant,
    paused: Duration,
    steps: Vec<Step>,
    pub log: Vec<Did>,
    pub pictures: Vec<String>,
    useless: HashMap<u64, HashSet<Action>>,
    done: Vec<(u64, Action)>,
    fills: Vec<(Target, String)>,
    visits: HashMap<u64, u32>,
    pub route: Vec<Action>,
    memory: Option<VecDeque<Action>>,
    recovered: u32,
    failed: u32,
    /// A request that changes something went out.
    pub sent: bool,
    /// The form's own button was pressed with everything filled.
    pushed: bool,
    sends: HashSet<u64>,
    /// The last question to Jev and its answer: the same one is not paid for twice.
    asked: Option<(u64, Odds)>,
}

fn writes(method: &str) -> bool { !matches!(method.to_ascii_uppercase().as_str(), "GET" | "HEAD" | "OPTIONS") }

impl<'a> Walker<'a> {
    pub fn new(sh: &'a Shared, tab: Tab, data: &'a Data, name: &'a str, lane: usize, limits: Limits, memory: Option<Vec<Action>>, evidence: bool) -> Self {
        Walker {
            sh, tab, data, name, lane, evidence, limits, begun: Instant::now(), paused: Duration::ZERO, steps: vec![], log: vec![], pictures: vec![], useless: HashMap::new(), done: vec![], fills: vec![],
            visits: HashMap::new(), route: vec![], memory: memory.map(VecDeque::from), recovered: 0, failed: 0, sent: false, pushed: false, sends: HashSet::new(), asked: None,
        }
    }

    /// Between steps: the owner's stop and pause, and the limits.
    async fn breathe(&mut self) -> Option<End> {
        let from = Instant::now();
        while self.sh.paused() && !self.sh.stop.load(Ordering::Relaxed) { tokio::time::sleep(Duration::from_millis(150)).await; }
        self.paused += from.elapsed();
        if self.sh.stop.load(Ordering::Relaxed) { return Some(End::Stopped); }
        if self.begun.elapsed().saturating_sub(self.paused) > Duration::from_secs(self.limits.detik) { return Some(End::Late); }
        if self.log.len() as u32 >= self.limits.langkah { return Some(End::Limit("jumlah langkah")); }
        if self.failed >= self.limits.gagal_beruntun { return Some(End::Limit("aksi gagal beruntun")); }
        if self.recovered > self.limits.pemulihan { return Some(End::Limit("percobaan jalan lain")); }
        None
    }

    async fn look(&self) -> std::result::Result<Value, End> {
        let at = Instant::now();
        let page = match self.tab.state(120).await {
            Ok(p) => p,
            // The page may be between two documents.
            Err(_) => { self.tab.settle(3000).await; self.tab.state(120).await.map_err(End::Env)? }
        };
        self.sh.time("amati", at);
        let n = self.tab.net.lock().unwrap();
        if n.crashed { return Err(End::Env("halaman browser berhenti bekerja".into())); }
        if n.opened >= 500 && self.log.is_empty() { return Err(End::Env(format!("aplikasi menjawab {} saat dibuka", n.opened))); }
        drop(n);
        if s(&page, "challenge") == "manusia" { return Err(End::Human); }
        Ok(page)
    }

    pub async fn picture(&mut self, about: &str) -> String {
        if !self.evidence { return String::new(); }
        let at = Instant::now();
        // A page that shows a secret in plain sight is not photographed.
        match self.tab.state(1).await { Ok(p) if self.data.shows_secret(s(&p, "text")) => return String::new(), Err(_) => return String::new(), _ => {} }
        let Ok(b64) = self.tab.shot().await else { return String::new() };
        let name = self.sh.save_picture(self.lane, self.name, about, &b64);
        self.sh.time("gambar", at);
        if !name.is_empty() { self.pictures.push(name.clone()); }
        name
    }

    /// Fields filled that still hold something: a form drawn anew is filled again.
    fn filled(&self, page: &Value) -> Vec<(Target, String)> {
        let holds = |t: &Target| page["elements"].as_array().into_iter().flatten().any(|e| s(e, "role") == t.role && s(e, "name") == t.name && (!s(e, "value").is_empty() || e["checked"] == true));
        self.fills.iter().filter(|(t, _)| holds(t)).cloned().collect()
    }

    fn form_print(page: &Value) -> u64 {
        hash(page["elements"].as_array().into_iter().flatten().filter(|e| e["value"].is_string() || e["checked"].is_boolean()).map(|e| format!("{}={}{}", s(e, "name"), s(e, "value"), e["checked"])).collect::<Vec<_>>())
    }

    /// Asks each decider in turn until one is sure.
    async fn choose(&mut self, goal: &str, page: &Value, c: &[Candidate], looked: bool) -> (Say, String, Option<f64>) {
        let mut look = false;
        let mut last = "tidak ada penentu yang yakin";
        for who in &self.sh.plan.penyedia {
            let at = Instant::now();
            match who.as_str() {
                "ingatan" => {
                    let Some(next) = self.memory.as_ref().and_then(|m| m.front()) else { continue };
                    match c.iter().find(|c| c.act == *next) {
                        Some(hit) => { self.memory.as_mut().and_then(VecDeque::pop_front); self.sh.count("ingatan"); return (Say::Do(hit.key.clone(), "langkah uji sebelumnya"), who.clone(), None); }
                        // The page went another way: the rest of it is worth nothing.
                        None => { self.memory = None; self.sh.count("ingatan_usang"); }
                    }
                }
                "aturan" => match decide::rules(c, page, self.sent) {
                    Say::Do(k, why) => { self.sh.time("aturan", at); self.sh.count("aturan"); return (Say::Do(k, why), who.clone(), None); }
                    Say::Unsure(why) => last = why,
                    Say::Look => {}
                },
                _ => {
                    let question = hash((goal, print(page).exact, self.log.len(), c.iter().map(|c| c.act.say()).collect::<Vec<_>>()));
                    if let Some((_, o)) = self.asked.as_ref().filter(|(q, _)| *q == question) {
                        match decide::route_odds(o, c, &self.sh.plan.ambang, looked) {
                            Say::Do(k, why) => return (Say::Do(k, why), who.clone(), Some(o.peluang)),
                            Say::Look => look = true,
                            Say::Unsure(why) => { self.sh.count("ragu"); last = why; }
                        }
                        continue;
                    }
                    self.asked = None;
                    if !self.sh.health.usable(who) || !self.sh.spent.lock().unwrap().book(&self.sh.plan.batas) { continue; }
                    let done: Vec<String> = self.log.iter().filter(|d| !d.aksi.is_empty()).map(|d| format!("{}{}", d.aksi, if d.berubah { "" } else { " (nothing changed)" })).collect();
                    let (g, p, cs, d) = (goal.to_string(), page.clone(), c.to_vec(), self.data.clone());
                    let r = tokio::task::spawn_blocking(move || decide::ask(&Ask { goal: g, page: &p, done: &done, candidates: &cs }, &d)).await.unwrap_or(Err(Trouble::Penyedia));
                    self.sh.time(who, at);
                    self.sh.health.told(who, r.as_ref().map(|_| ()));
                    match r {
                        Err(e) => { self.sh.trouble(who, &e); last = "penyedia tidak menjawab"; }
                        Ok(o) => {
                            self.sh.count(who);
                            self.sh.spent.lock().unwrap().paid(&o);
                            self.sh.asked(self.name, who, &o, c, self.data);
                            self.asked = Some((question, o.clone()));
                            match decide::route_odds(&o, c, &self.sh.plan.ambang, looked) {
                                Say::Do(k, why) => return (Say::Do(k, why), who.clone(), Some(o.peluang)),
                                Say::Look => look = true,
                                Say::Unsure(why) => { self.sh.count("ragu"); last = why; }
                            }
                        }
                    }
                }
            }
        }
        (if look { Say::Look } else { Say::Unsure(last) }, String::new(), None)
    }

    /// Whether what can be seen now is what was asked for.
    fn shows(&self, goal: &Goal, page: &Value, met: &mut [bool]) -> bool {
        match goal {
            Goal::Text(t) => page_has(page, t),
            Goal::Checks(all) => {
                let now: Vec<&Check> = all.iter().filter(|c| !c.late()).collect();
                if now.is_empty() { return false; }
                let n = self.tab.net.lock().unwrap();
                let mut ok = true;
                for (i, c) in all.iter().enumerate().filter(|(_, c)| !c.late()) {
                    let yes = matches!(check::judge(c, page, &n.done, &n.errors, self.data, self.pushed || self.sent), Verdict::Ya(_));
                    // A message that goes away by itself was still said.
                    if yes && c.jenis == "teks" && c.there() && !self.log.is_empty() && crate::domains::qa::page::list(page, "messages").iter().any(|m| m.to_lowercase().contains(&self.data.fill(&c.teks).to_lowercase())) { met[i] = true; }
                    if c.wajib && !yes && !met[i] { ok = false; }
                }
                ok
            }
        }
    }

    async fn pursue(&mut self, aim: &Aim<'_>, goal: Goal<'_>, met: &mut [bool]) -> End {
        let words = self.data.fill(aim.goal);
        let acts = !aim.data.is_empty() || !aim.leave.is_empty() || aim.may_write;
        let mut looked = false;
        let mut page = match self.look().await { Ok(p) => p, Err(e) => return e };
        let mut last: Option<(Action, Print)> = None;
        let start = self.log.len();
        (self.pushed, self.sent) = (false, false);
        loop {
            if let Some(end) = self.breathe().await { return end; }
            let now = print(&page);
            let filled = self.filled(&page);
            let ready = !acts || self.pushed || self.sent || (self.log.len() > start && aim.leave.is_empty() && !aim.may_write && aim.data.iter().all(|d| filled.iter().any(|f| f.1 == *d)));
            if ready && self.shows(&goal, &page, met) { return End::Reached; }
            let at = Instant::now();
            let form = Self::form_print(&page);
            let past = Past { filled, useless: self.useless.get(&now.alike).cloned().unwrap_or_default(), done: self.done.iter().filter(|d| d.0 == now.alike).map(|d| d.1.clone()).collect() };
            let mut c = candidates(&page, &Aim { goal: &words, ..*aim }, self.data, &past, self.limits.kandidat);
            c.retain(|c| c.risk == Risk::Aman || !self.sends.contains(&hash((&c.act, form))));
            self.sh.time("kandidat", at);
            let missing = c.iter().any(|c| matches!(c.act, Action::Isi { .. } | Action::Pilih { .. } | Action::Centang { .. }));
            // All given and sent: the outcome gets its time to show, then it is judged as it is.
            if (self.sent || (self.pushed && last.is_some())) && !missing {
                for _ in 0..10 {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    page = match self.look().await { Ok(p) => p, Err(e) => return e };
                    if self.shows(&goal, &page, met) { return End::Reached; }
                }
                // Pressed and nothing at all came of it: that is the outcome.
                if self.sent || self.steps.last().is_some_and(|s| s.before.exact == s.after.exact) { return End::Sent; }
            }
            // A search box answers a moment after the typing stops.
            if ready && !missing && last.as_ref().is_some_and(|l| !matches!(l.0, Action::Klik { .. })) {
                let mut came = false;
                for _ in 0..5 {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    let seen = match self.look().await { Ok(p) => p, Err(e) => return e };
                    if self.shows(&goal, &seen, met) { return End::Reached; }
                    came |= print(&seen).exact != now.exact;
                    page = seen;
                }
                last = None;
                if came { continue; }
            }
            // Held while waiting: nothing more is done, and the page may be another afterwards.
            if self.sh.paused() {
                if let Some(end) = self.breathe().await { return end; }
                page = match self.look().await { Ok(p) => p, Err(e) => return e };
                continue;
            }
            let at = Instant::now();
            let (say, who, odds) = self.choose(&words, &page, &c, looked).await;
            let (key, why, who) = match say {
                Say::Do(k, why) => (k, why, who),
                Say::Look if !looked => {
                    looked = true;
                    self.tab.settle(1500).await;
                    page = match self.look().await { Ok(p) => p, Err(e) => return e };
                    continue;
                }
                // Nobody is sure: the best guess that cannot hurt, a few times only.
                _ if self.pushed => return End::Sent,
                // Jev's own first choice before ours, when it had one.
                say => match self.asked.take().and_then(|(_, o)| c.iter().find(|c| c.key == o.kunci && c.risk == Risk::Aman))
                    .or_else(|| c.iter().find(|c| c.risk == Risk::Aman && matches!(c.act, Action::Klik { .. } | Action::Gulir) && c.score > 0.0 - f64::from(u8::from(c.act == Action::Gulir)))) {
                    Some(best) => { self.recovered += 1; self.sh.count("coba_aman"); (best.key.clone(), "tidak ada yang yakin; dicoba karena aman", "cadangan".into()) }
                    None => {
                        let why = match say { Say::Unsure(w) => w, _ => "tidak ada jalan yang meyakinkan" };
                        let open = c.iter().take(5).map(|c| c.act.say()).collect::<Vec<_>>().join("; ");
                        return End::Lost(format!("{why}. Yang ada di halaman: {}", if open.is_empty() { "tidak ada" } else { &open }));
                    }
                },
            };
            self.sh.time("putusan", at);
            looked = false;
            let Some(i) = c.iter().position(|c| c.key == key) else { return End::Lost("pilihan tidak ada".into()) };
            let pick = c[i].clone();
            let (next, ok) = match self.act(&page, &pick, c.len(), i + 1, &who, why, odds, !missing).await { Ok(x) => x, Err(e) => return e };
            if ok && pick.risk != Risk::Aman {
                self.sends.insert(hash((&pick.act, form)));
                if self.sent && self.retry_allowed(aim) { self.sends.remove(&hash((&pick.act, form))); }
            }
            last = Some((pick.act, now));
            page = next;
        }
    }

    /// Only where getting over a failure is the test: the app said it failed, once.
    fn retry_allowed(&mut self, aim: &Aim) -> bool {
        let n = self.tab.net.lock().unwrap();
        let bad = n.done.iter().rev().find(|r| writes(&r.metode)).is_some_and(|r| r.status == 0 || r.status >= 500);
        drop(n);
        if !(bad && aim.recovers) || self.recovered > 0 { return false; }
        self.recovered += 1;
        self.sent = false;
        self.pushed = false;
        true
    }

    /// One action and what came of it.
    async fn act(&mut self, page: &Value, pick: &Candidate, of: usize, rank: usize, who: &str, why: &str, odds: Option<f64>, complete: bool) -> std::result::Result<(Value, bool), End> {
        let before = print(page);
        let n = self.log.len() as u32 + 1;
        self.tab.net.lock().unwrap().step = n;
        let at = Instant::now();
        let r = perform(&self.tab, page, &pick.act, self.data).await;
        self.sh.time("aksi", at);
        let mid = Instant::now();
        self.tab.settle(if pick.risk == Risk::Aman { 5000 } else { 12_000 }).await;
        self.sh.time("tunggu", mid);
        let ms = at.elapsed().as_millis() as u64;
        let next = self.look().await?;
        let after = print(&next);
        let changed = before.exact != after.exact || s(page, "doc") != s(&next, "doc");
        let wrote = self.tab.net.lock().unwrap().done.iter().any(|q| q.langkah == n && writes(&q.metode));
        self.sent |= wrote;
        // Names come from the page: one may hold what nobody should read.
        let say = self.data.redact(&pick.act.say());
        self.sh.walked(before.alike, route(s(page, "url")), &say, after.alike, route(s(&next, "url")));
        self.steps.push(Step { before, after, act: say.clone() });
        self.done.push((before.alike, pick.act.clone()));
        match &r {
            Ok(()) => {
                self.failed = 0;
                if pick.risk != Risk::Aman && complete { self.pushed = true; }
                match &pick.act {
                    Action::Isi { di, data } => { self.fills.retain(|f| f.0 != *di); self.fills.push((di.clone(), data.clone())); }
                    Action::Pilih { di, .. } | Action::Centang { di, .. } => self.fills.push((di.clone(), pick.data.clone())),
                    _ => {}
                }
                // A field filled is a step on the way even where the page does not show it.
                if changed || wrote || matches!(pick.act, Action::Isi { .. }) { self.route.push(pick.act.clone()); } else { self.useless.entry(before.alike).or_default().insert(pick.act.clone()); }
            }
            Err(_) => { self.failed += 1; if self.failed > 1 { self.useless.entry(before.alike).or_default().insert(pick.act.clone()); } }
        }
        let visits = self.visits.entry(after.alike).or_default();
        *visits += 1;
        if *visits > self.limits.keadaan_berulang || circling(&self.steps).is_some() {
            *visits = 0;
            self.recovered += 1;
            self.useless.entry(before.alike).or_default().insert(pick.act.clone());
        }
        let gambar = self.picture(&say).await;
        let did = Did { n, apa: self.data.clean(serde_json::to_value(&pick.act).unwrap_or_default()), aksi: say, oleh: who.into(), alasan: why.into(), halaman: route(s(page, "url")).into(), kandidat: of, peringkat: rank, peluang: odds, berubah: changed, galat: r.as_ref().err().map(|e| self.data.redact(e)).unwrap_or_default(), gambar, ms };
        self.sh.said(self.lane, self.name, &did);
        self.log.push(did);
        Ok((next, r.is_ok()))
    }

    /// The whole scenario on this tab, judged.
    pub async fn run(mut self, sc: &'a Scenario) -> Result1 {
        let plan = &self.sh.plan;
        let mut met = vec![false; sc.periksa.len()];
        let mut found = Vec::new();
        let mut entered = true;
        let end = async {
            if let Some(m) = &sc.masuk {
                self.tab.go(&plan.at(&m.mulai)).await.map_err(End::Env)?;
                self.picture("buka").await;
                let aim = Aim { plan, goal: &m.tujuan, data: &m.data, leave: &[], may_change: true, may_write: false, recovers: false };
                match self.pursue(&aim, Goal::Text(self.data.fill(&m.selesai)), &mut []).await { End::Reached => {} , End::Sent => { entered = false; return Err(End::Env("masuk gagal: teks tanda berhasil tidak muncul".into())); } e => { entered = false; return Err(e); } }
                self.tab.net.lock().unwrap().done.clear();
            }
            if sc.masuk.is_none() || !sc.mulai.is_empty() {
                self.tab.go(&plan.at(&sc.mulai)).await.map_err(End::Env)?;
                self.picture("buka").await;
            }
            if sc.jenis == "jelajah" { found = self.explore().await?; return Ok(End::Reached); }
            if !sc.acts() && sc.opens_itself() { return Ok(End::Reached); }
            Ok(self.pursue(&Aim::of(plan, sc), Goal::Checks(&sc.periksa), &mut met).await)
        }.await.unwrap_or_else(|e| e);
        let end = if matches!(end, End::Reached | End::Sent) && self.signed_out(sc).await { End::Env("login habis di tengah jalan: aplikasi menjawab 401 dan kembali ke halaman masuk".into()) } else { end };
        let judged = matches!(end, End::Reached | End::Sent) && entered;
        if judged && !sc.periksa.is_empty() { self.sh.judging(self.lane, self.name); }
        let periksa = if judged { let at = Instant::now(); let p = check::all(&self.tab, plan, &sc.periksa, &met, self.data, self.pushed || self.sent).await; self.sh.time("periksa", at); p } else { vec![] };
        let last = self.picture("hasil").await;
        if let (Some(d), false) = (self.log.last_mut(), last.is_empty()) { if d.gambar.is_empty() { d.gambar = last; } }
        let found: Vec<(String, String)> = found.into_iter().map(|(at, what)| (at, self.data.redact(&what))).collect();
        let (hasil, sebab, pesan) = verdict(&end, &periksa, entered, &found);
        let r = Result1 { hasil, sebab, pesan: self.data.redact(&pesan), periksa, langkah: self.log, gambar: self.pictures, ms: self.begun.elapsed().as_millis() as u64, jalan: self.route, sent: self.sent, temuan: found };
        self.tab.close().await;
        r
    }

    /// Back at the door with a 401: the login ended, which says nothing about what was tested.
    async fn signed_out(&self, sc: &Scenario) -> bool {
        let Some(m) = &sc.masuk else { return false };
        if sc.periksa.iter().any(|c| c.status == Some(401)) || !self.tab.net.lock().unwrap().done.iter().any(|r| r.status == 401) { return false; }
        let door = self.sh.plan.at(&m.mulai);
        self.tab.state(1).await.is_ok_and(|p| route(s(&p, "url")) == route(&door))
    }

    /// Goes where nobody went yet, without changing anything; notes what looks wrong.
    async fn explore(&mut self) -> std::result::Result<Vec<(String, String)>, End> {
        let sh = self.sh;
        let aim = Aim { plan: &sh.plan, goal: "", data: &[], leave: &[], may_change: false, may_write: false, recovers: false };
        let mut found: Vec<(String, String)> = Vec::new();
        let mut page = self.look().await?;
        let mut seen_requests = 0;
        loop {
            let at = route(s(&page, "url")).to_string();
            for l in crate::domains::qa::page::list(&page, "layout") { note(&mut found, &at, l); }
            {
                let mut n = self.tab.net.lock().unwrap();
                for e in std::mem::take(&mut n.errors).iter().filter(|e| !e.contains("ERR_BLOCKED_BY_CLIENT") && !e.starts_with("network:")) { note(&mut found, &at, e); }
                for r in &n.done[seen_requests..] { if r.status >= 400 || r.status == 0 { note(&mut found, &at, &format!("{} {} → {}", r.metode, r.path, r.status)); } }
                seen_requests = n.done.len();
            }
            match self.breathe().await { Some(End::Limit(_)) => return Ok(found), Some(e) => return Err(e), None => {} }
            let mut c = candidates(&page, &aim, self.data, &Past::default(), 200);
            c.retain(|c| matches!(c.act, Action::Klik { .. }) && sh.fresh(c));
            // New addresses first, then buttons never pressed.
            c.sort_by_key(|c| c.href.is_empty());
            let Some(pick) = c.first().cloned() else {
                // Nothing new here: on to a known page that still has something.
                match sh.untried() { Some(url) => { self.tab.go(&sh.plan.at(&url)).await.map_err(End::Env)?; page = self.look().await?; continue; } None => return Ok(found) }
            };
            sh.take(&pick, &at, c[1..].iter().map(super::run::way));
            page = self.act(&page, &pick, c.len(), 1, "graf", "belum pernah dicoba", None, false).await?.0;
        }
    }
}

fn note(found: &mut Vec<(String, String)>, at: &str, what: &str) {
    if !found.iter().any(|f| f.1 == what) { found.push((at.into(), what.into())); }
}

fn page_has(page: &Value, t: &str) -> bool { s(page, "text").to_lowercase().contains(&t.to_lowercase()) }

/// Told apart: a fault of the app, of the test itself, of the surroundings.
fn verdict(end: &End, checks: &[Checked], entered: bool, found: &[(String, String)]) -> (Outcome, &'static str, String) {
    match end {
        End::Stopped => return (Outcome::CANCELLED, "", "dihentikan pemilik".into()),
        End::Human => return (Outcome::BLOCKED, "manusia", "halaman meminta pemeriksaan yang hanya boleh dikerjakan orang".into()),
        End::Env(e) => return (Outcome::BLOCKED, "lingkungan", e.clone()),
        End::Late => return (Outcome::TIMEOUT, "batas", "waktu skenario habis".into()),
        End::Limit(l) => return (Outcome::INCONCLUSIVE, "batas", format!("batas tercapai: {l}")),
        End::Lost(w) => return (if entered { Outcome::INCONCLUSIVE } else { Outcome::BLOCKED }, "keputusan", format!("butuh perencana: {w}")),
        End::Reached | End::Sent => {}
    }
    let of = |c: &Checked| format!("{}: {}", c.nama, match &c.hasil { Verdict::Ya(t) | Verdict::Tidak(t) | Verdict::TakTerlihat(t) => t });
    if let Some((at, what)) = found.first() { return (Outcome::FAIL, "produk", format!("{} temuan; {at}: {what}", found.len())); }
    if let Some(c) = checks.iter().find(|c| c.wajib && matches!(c.hasil, Verdict::Tidak(_))) { return (Outcome::FAIL, "produk", of(c)); }
    if let Some(c) = checks.iter().find(|c| c.wajib && matches!(c.hasil, Verdict::TakTerlihat(_))) { return (Outcome::INCONCLUSIVE, "otomasi", format!("tidak bisa dibuktikan: {}", of(c))); }
    let n = checks.iter().filter(|c| matches!(c.hasil, Verdict::Ya(_))).count();
    (Outcome::PASS, "", if checks.is_empty() { "tidak ada yang salah di halaman yang dikunjungi".into() } else { format!("{n} dari {} pemeriksaan terbukti", checks.len()) })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn checked(wajib: bool, hasil: Verdict) -> Checked { Checked { nama: "Tersimpan".into(), jenis: "api".into(), wajib, harapan: "tepat 1".into(), hasil } }

    #[test]
    fn only_proof_passes_and_the_cause_is_told_apart() {
        let (yes, no, blind) = (|| Verdict::Ya("1".into()), || Verdict::Tidak("0".into()), || Verdict::TakTerlihat("401".into()));
        let v = |end: End, c: Vec<Checked>| { let (o, why, _) = verdict(&end, &c, true, &[]); (o, why) };
        assert_eq!(v(End::Reached, vec![checked(true, yes())]), (Outcome::PASS, ""));
        assert_eq!(v(End::Reached, vec![checked(true, yes()), checked(true, no())]), (Outcome::FAIL, "produk"), "a success message alone is not enough");
        assert_eq!(v(End::Reached, vec![checked(true, yes()), checked(true, blind())]), (Outcome::INCONCLUSIVE, "otomasi"));
        assert_eq!(v(End::Reached, vec![checked(true, yes()), checked(false, no())]), (Outcome::PASS, ""));
        assert_eq!(v(End::Lost("x".into()), vec![]), (Outcome::INCONCLUSIVE, "keputusan"));
        assert_eq!(v(End::Late, vec![]).0, Outcome::TIMEOUT);
        assert_eq!(v(End::Stopped, vec![]).0, Outcome::CANCELLED);
        assert_eq!(v(End::Human, vec![]), (Outcome::BLOCKED, "manusia"));
        assert_eq!(v(End::Env("x".into()), vec![]).0, Outcome::BLOCKED);
    }
}
