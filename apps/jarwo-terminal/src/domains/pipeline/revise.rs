//! Sending work to an agent: a revision with the reviewers' findings, or
//! the request to design the blueprint's UI.

use super::*;

/// What the reviewers asked for, as one paragraph for the writer.
pub(super) fn findings(r: &Review) -> String {
    let mut parts = Vec::new();
    for v in last_votes(&r.votes) {
        let who = if v.reviewer == OWNER { "Pemilik".to_string() } else { format!("Reviewer {}", if v.agent.is_empty() { "AI" } else { v.agent.as_str() }) };
        let mut text = format!("{who} ({}): {}", v.verdict, v.notes.trim());
        if !v.findings.is_empty() {
            text.push_str(&format!(" Temuan: {}.", v.findings.join("; ")));
        }
        parts.push(text);
    }
    parts.join(" | ")
}

pub(super) fn revise_prompt(root: &Path, p: &Pipeline, stage: &str, extra: &str) -> String {
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    let r = p.review(stage).cloned().unwrap_or_default();
    if ui_language::agent_language().english() {
        let task = match stage {
            "prd" => format!("Revise blueprint \"{}\" in {dir}/, especially PRD.md. Apply only the requested changes, record new decisions in DECISIONS.md, then call rencana_spec with tahap selesai.", p.name),
            "alur" => format!("Revise {dir}/USER_FLOW.md for blueprint \"{}\". Keep each flow under \"## Alur n · Name\", with a step table and one Mermaid flowchart TD block. If the owner edited a spec diagram in .jarwo/diagrams/, follow that diagram.", p.name),
            _ => format!("Revise canvas design \"{}\" using kanvas_tulis. Apply only the requested changes, copy a screen when replacing its version, and run kanvas_nilai on each changed screen. If the notes mention generic design or ask for a skill, load an available design skill (for example, ui-craft or frontend-design) first and apply it on the canvas.", design_name(p)),
        };
        return format!(
            "{task} Keep existing documents in their original language. Report back in English. Review round {}. Reviewer notes: {}. Owner notes: {}",
            r.round, findings(&r), extra.trim()
        );
    }
    let mut notes = findings(&r);
    if !extra.trim().is_empty() {
        notes = format!("{notes} | Tambahan pemilik: {}", extra.trim());
    }
    let task = match stage {
        "prd" => format!("Revisi dokumen blueprint \"{}\" di {dir}/ (terutama PRD.md). Ubah hanya yang diminta, catat keputusan baru di DECISIONS.md, lalu panggil rencana_spec tahap selesai.", p.name),
        "alur" => format!("Revisi {dir}/USER_FLOW.md blueprint \"{}\": tiap alur tetap di bawah \"## Alur n · Nama\" dengan tabel langkah dan satu blok mermaid flowchart TD.{}", p.name, if flow_diagrams(root, &p.name).is_empty() { String::new() } else { " Diagram \"spec …\" di .jarwo/diagrams/ sudah direvisi pemilik dengan tangan: ikuti diagram itu.".to_string() }),
        _ => format!("Revisi desain \"{}\" di kanvas jarwo-terminal dengan kanvas_tulis: ubah hanya yang disebut, salin layar bila mengganti versi, akhiri tiap layar yang berubah dengan kanvas_nilai. Bila catatan menyebut desain generik atau meminta skill, muat skill desain yang kamu punya (mis. ui-craft, frontend-design) sebelum mengubah apa pun dan terapkan aturannya di kanvas.", design_name(p)),
    };
    format!("{task} Hasil review {} (putaran {}): {notes}", label(stage), r.round)
}

/// Who gets a prompt: a session already running in the workspace, or a new
/// session of an agent profile (the phone's "Sesi baru · Claude").
#[derive(Clone, Copy)]
pub enum Receiver<'a> {
    Session(&'a str),
    Agent(&'a str),
}

/// The prompt to the receiver; the session it went to.
pub(super) fn deliver(root: &Path, to: Receiver, title: String, prompt: String) -> Result<String, String> {
    match to {
        Receiver::Session(id) => {
            type_into_in(root, id, &prompt)?;
            Ok(id.to_string())
        }
        Receiver::Agent(agent) => {
            if agent.trim().is_empty() {
                return Err("Pilih agen untuk sesi baru.".into());
            }
            let info = launch::start(Start {
                agent: agent.trim().into(), cwd: root.display().to_string(), title: Some(title),
                cols: 120, rows: 32, resume: None, prompt: Some(prompt), chain: Vec::new(), id: None,
            })?;
            Ok(info.id)
        }
    }
}

/// The review's findings typed into an agent session (the blueprint's writer by default).
pub fn revise(root: &Path, name: &str, stage: &str, session: &str, extra: &str) -> Result<Value, String> {
    revise_to(root, name, stage, Receiver::Session(session), extra)
}

pub fn revise_to(root: &Path, name: &str, stage: &str, to: Receiver, extra: &str) -> Result<Value, String> {
    let p = load(root, name)?;
    gate(root, &p, stage)?;
    let review = p.review(stage)?;
    if extra.trim().is_empty() && !last_votes(&review.votes).iter().any(|vote| matches!(vote.verdict.as_str(), "revisi" | "tolak") && (!vote.notes.trim().is_empty() || vote.findings.iter().any(|finding| !finding.trim().is_empty()))) {
        return Err("Tuliskan catatan revisi atau gunakan temuan reviewer sebelum mengirim ke agen.".into());
    }
    let prompt = revise_prompt(root, &p, stage, extra);
    let session = deliver(root, to, format!("Revisi {} · {}", label(stage), name.trim()), prompt)?;
    edit(root, name, |p| {
        let r = p.review_mut(stage)?;
        r.status = "revisi".into();
        r.revision_sent_to = session;
        r.revision_sent_at = crate::helpers::time::now_ms();
        Ok(())
    })?;
    open(root, name)
}

/// Asks a session to design the blueprint's screens on the canvas.
pub fn design_ui(root: &Path, name: &str, session: &str, target: &str, platform: &str) -> Result<Value, String> {
    design_ui_to(root, name, Receiver::Session(session), target, platform)
}

pub fn design_ui_to(root: &Path, name: &str, to: Receiver, target: &str, platform: &str) -> Result<Value, String> {
    let platform = if platform.is_empty() { spec::load_state(root, name)?.platform } else { platform.to_string() };
    let platform_brief = spec::platform_brief(&platform)?;
    let target = if target.trim().is_empty() { name.trim().to_string() } else { target.trim().to_string() };
    if !project_docs::valid_name(&target) {
        return Err("nama desain hanya huruf, angka, spasi, - dan _".into());
    }
    let p = edit(root, name, |p| {
        gate(root, p, "ui")?;
        if p.ui.status == "berjalan" { return Err("Selesaikan voting UI sebelum meminta desain baru.".into()); }
        if design_name(p) != target {
            if p.orch.running || p.cards.iter().any(|c| c.status != "backlog") { return Err("Eksekusi sudah dimulai. Selesaikan pekerjaan sebelum mengganti desain.".into()); }
            p.ui.status = "revisi".into();
        }
        p.ui.target = target.clone();
          p.ui.platform = platform.clone();
        Ok(p.clone())
    })?;
    // Open a real, empty canvas before asking the agent, without replacing
    // an existing design. The screen gate remains closed while it is empty.
    if !project_docs::list(root, &project_docs::DESIGN).iter().any(|entry| entry.name == target) {
        project_docs::save(root, &project_docs::DESIGN, &target, &json!({"version":2,"screens":[],"components":[],"tokens":{},"numbers":{},"styles":{},"modes":[],"comments":[],"pages":["Page 1"],"sections":[]}))?;
    }
    let dir = format!("docs/spec/{}", spec::slug(&p.name));
    let prompt = if ui_language::agent_language().english() {
        let platform = match platform.as_str() {
            "web-responsive" => "responsive web for desktop (1440×900) and mobile (390×844), including responsive behavior",
            "web-desktop" => "desktop web (1440×900)",
            "desktop" => "desktop app (1440×900), for the operating system and framework recorded in PRD.md/DECISIONS.md",
            _ => "mobile app (390×844), for Android, iOS or mobile web as recorded in PRD.md/DECISIONS.md",
        };
        format!(
            "Design the UI for blueprint \"{}\" in the Jarwo Terminal canvas, design \"{target}\". Platform: {platform}. Use that platform for the brief, screen sizes, and components. Read {dir}/PRD.md, {dir}/USER_FLOW.md, and any matching spec diagrams in .jarwo/diagrams/. Load an available design skill first (such as ui-craft, frontend-design, or a design system skill) and apply its typography, color, and spacing guidance on the canvas. Start with kanvas_referensi, then op brief and op concept. Make one screen per flow step that needs UI. Lay each screen out first with op layout (named boxes placed by hand, with op intent, one main object or scene from the product's subject allowed to leave the grid), then fill the boxes with op fill; nobody approves the boxes in between here, so go on at once. Cover empty/error/success states, and run kanvas_nilai on each screen. Do not ask the owner anything while designing, not with tanya_pengguna and not in chat: the product decisions are in PRD.md and DECISIONS.md, and the owner judges the look in the UI review, so pick the look kanvas_gaya advises yourself and note it in op brief. When a decision is missing, choose the likely one and write it in the brief as an assumption. Finish by calling tampilkan_desain with jenis rancangan and stop for the owner's review. Report back in English.",
            p.name
        )
    } else {
        format!(
        "Rancang UI blueprint \"{}\" di kanvas jarwo-terminal, desain \"{target}\". Target platform: {platform_brief}. Ikuti target platform ini pada brief, ukuran layar dan komponen. Rujukan: {dir}/PRD.md, {dir}/USER_FLOW.md{}. Jika kamu punya skill desain (mis. ui-craft, frontend-design, design system), muat yang cocok lebih dulu dan ikuti aturannya untuk tipografi, warna, spasi dan hal yang dihindari; hasilnya tetap dibangun di kanvas, bukan HTML. Mulai dengan kanvas_referensi, op brief dan op concept, lalu satu layar per langkah alur yang butuh layar (dengan op intent dan keadaan kosong/error/sukses). Tiap layar mulai dari tata letak: op layout (kotak bernama yang ditempatkan sendiri, satu benda atau pemandangan utama dari pokok produknya boleh keluar dari garis), lalu op fill untuk isinya; di sini tidak ada yang menyetujui kotaknya, jadi langsung lanjut. Cek tiap layar dengan kanvas_nilai. Jangan bertanya ke pemilik selama merancang, baik lewat tanya_pengguna maupun di chat: keputusan produk ada di PRD.md dan DECISIONS.md, dan pemilik menilai tampilannya di review UI, jadi pilih sendiri gaya yang disarankan kanvas_gaya dan catat di op brief. Bila ada keputusan yang belum tercatat, ambil yang paling mungkin dan tulis di brief sebagai asumsi. Selesai dengan tampilkan_desain jenis rancangan, lalu berhenti: pemilik mereview UI di Jarwo Terminal.",
        p.name,
        if flow_diagrams(root, &p.name).is_empty() { String::new() } else { " dan diagram \"spec …\" di .jarwo/diagrams/".to_string() },
        )
    };
    // The look decided in Spec's interview (Setelan › Gaya desain), if any.
    let style = spec::load_state(root, name).map(|s| s.style).unwrap_or_default();
    let prompt = match style_line(&style, ui_language::agent_language().english()) {
        Some(line) => format!("{prompt} {line}"),
        None => prompt,
    };
    deliver(root, to, format!("Desain UI · {}", name.trim()), prompt)?;
    open(root, name)
}

/// The design look decided in Spec, for the UI designer: the main look first.
fn style_line(style: &[String], english: bool) -> Option<String> {
    let (main, rest) = style.split_first()?;
    let mixed = if rest.is_empty() { String::new() } else { format!(" + {}", rest.join(" + ")) };
    Some(if english {
        format!("Design look the owner chose in Spec: {main} (main){mixed}. Read each with kanvas_gaya gaya, start from the main look's direction and carry the others' traits.")
    } else {
        format!("Gaya desain pilihan pemilik di Spec: {main} (utama){mixed}. Baca tiap gaya dengan kanvas_gaya gaya, mulai dari arah gaya utama dan bawa ciri gaya lainnya.")
    })
}

/// Typed into the session's CLI, then Enter on its own (else it is a paste).
pub(crate) fn type_into_in(root: &Path, session: &str, text: &str) -> Result<(), String> {
    let live = sessions::live(session).ok_or("Sesi agen itu tidak berjalan.")?;
    let info = sessions::get(session).ok_or("Sesi agen tidak ditemukan.")?;
    let path = std::fs::canonicalize(&info.cwd).map_err(|e| e.to_string())?;
    if !path.starts_with(std::fs::canonicalize(root).map_err(|e| e.to_string())?) {
        return Err("Sesi agen harus berada di workspace blueprint.".into());
    }
    if info.state == "ask" { return Err("Jawab pertanyaan di sesi agen terlebih dahulu.".into()); }
    drop(live);
    launch::send_prompt(session, text, "orchestration")
}
