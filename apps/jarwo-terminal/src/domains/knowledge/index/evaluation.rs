//! Explicit local benchmark of the file search: the index in use against the
//! word index it replaced ("before"), on this repo's own sources. TUNED queries
//! were used to choose the method and its limits. HELD_OUT ones, over the UI
//! sources, were written before the first run on them and decide nothing but
//! whether the change holds. ABSENT ones are about things this repo has not.
//! Nothing goes to a provider.
//!
//!   cargo test --offline repository_retrieval -- --ignored --nocapture
use super::*;
use std::time::Instant;

const TUNED: &[(&str, &str)] = &[
    ("reserve_recovery", "pipeline/waits.rs"),
    ("worker_resumed", "pipeline/orchestrator.rs"),
    ("assigned_session", "pipeline/tool.rs"),
    ("pipeline.json rusak", "pipeline/store.rs"),
    ("Docker belum terpasang di PC ini", "qa/docker.rs"),
    ("Kriteria atau dokumen blueprint berubah", "pipeline/convergence.rs"),
    ("kapan kartu perlu dites di VM", "pipeline/qa_flow.rs"),
    ("cara menyimpan kunci Jev", "jev/mod.rs"),
    ("two devices deciding at once", "pipeline/store.rs"),
    ("merge issue branch dev worktree", "pipeline/branches.rs"),
    ("avoid repeating external actions after a crash", "pipeline/recovery.rs"),
    ("stop endless repair cycles", "pipeline/convergence.rs"),
    ("why bounded automated rework", "PIPELINE-CONVERGENCE.md"),
    ("context continuity history retrieval", "CONTEXT-CONTINUITY.md"),
];

const HELD_OUT: &[(&str, &str)] = &[
    ("issueSchedule", "domains/pipeline/model/timeline.ts"),
    ("createState", "shared/state/create-state.ts"),
    ("moveCard", "domains/pipeline/components/kanban/parts/card.ts"),
    ("workspacePicker", "domains/workspace/components/workspace-picker/workspace-picker.ts"),
    ("Tugas dikunci selama dikerjakan agen", "dev/fixtures/kanban.ts"),
    ("Estimasi belum tersedia", "domains/pipeline/components/kanban/parts/work-list.ts"),
    ("Lepas repo apa yang terjadi dengan catatannya", "domains/orchestration/components/orchestration-page/parts/knowledge-dialogs.ts"),
    ("translate the page text when the language changes", "shared/i18n/index.ts"),
    ("polling while a repo is being indexed", "domains/orchestration/hooks/use-knowledge.ts"),
    ("drag a card to another lane", "domains/pipeline/components/kanban/parts/board.ts"),
    ("show a toast message", "shared/ui/organisms/toast/toast.ts"),
    ("pill status tone", "shared/ui/atoms/pill/pill.ts"),
    ("which agent runs a card by its label", "domains/pipeline/components/kanban/context.ts"),
    ("tema plugin mengubah warna aplikasi", "app/plugin-theme.ts"),
];

/// Indonesian questions about the English Rust sources, written before the first
/// run with translated words and not used to choose any.
const INDONESIAN: &[(&str, &str)] = &[
    ("hitung pemakaian token per model", "usage/tokens.rs"),
    ("lanjutkan sesi di agen lain", "session/handoff.rs"),
    ("hapus worktree yang sudah digabung", "workspace/worktrees.rs"),
    ("gambar layar vm saat pengujian", "qa/vm.rs"),
    ("simpan catatan usulan agen", "knowledge/store.rs"),
    ("jalankan ulang kartu setelah aplikasi ditutup", "pipeline/recovery.rs"),
    ("pilih model sesuai tingkat kesulitan issue", "pipeline/levels.rs"),
    ("rekam layar pengujian desktop", "qa/image.rs"),
    ("perbarui cli agen otomatis", "session/self_update.rs"),
    ("lampirkan berkas ke sesi", "session/attach.rs"),
    ("cabang git untuk setiap issue", "pipeline/branches.rs"),
    ("pencarian riwayat kartu yang selesai", "pipeline/history.rs"),
];

const ABSENT: &[&str] = &["kubernetes helm chart rollout", "stripe subscription invoice webhook", "bluetooth pairing handshake", "resep rendang daging sapi"];

/// The word index before it was a database: up to 600 different words a file,
/// and more than half of the query's terms in the file or its path.
struct Before(Vec<(String, HashSet<String>)>);

impl Before {
    fn build(root: &Path, files: &[String]) -> Self {
        let read = |f: &String| {
            let text = std::fs::read_to_string(root.join(f)).unwrap();
            let mut seen = HashSet::new();
            for w in words(&text, 3) {
                if seen.len() >= 600 {
                    break;
                }
                seen.insert(w);
            }
            (f.clone(), seen)
        };
        Self(files.iter().map(read).collect())
    }

    fn search(&self, root: &Path, query: &str) -> Vec<(String, usize)> {
        let terms = query_terms(query);
        let score = |(name, words): &(String, HashSet<String>)| {
            let lower = name.to_lowercase();
            (terms.iter().filter(|t| lower.contains(t.as_str()) || words.contains(*t)).count(), name.clone())
        };
        let mut scored: Vec<_> = self.0.iter().map(score).filter(|(s, _)| *s * 2 > terms.len() || (*s > 0 && terms.len() == 1)).collect();
        scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        scored.truncate(5);
        let shown = |name: &str| {
            let text = std::fs::read_to_string(root.join(name)).unwrap();
            let hit = |l: &&str| terms.iter().any(|t| l.to_lowercase().contains(t));
            name.chars().count() + text.lines().filter(hit).take(3).map(|l| l.trim().chars().take(160).count()).sum::<usize>()
        };
        scored.into_iter().map(|(_, n)| { let size = shown(&n); (n, size) }).collect()
    }
}

fn copy(from: &Path, to: &Path, ext: &[&str]) {
    for path in walk(from, MAX_DEPTH, MAX_FILES, &|p| has_ext(p, ext)) {
        let file = rel(from, &path);
        // The queries themselves, and a list with every word of theirs.
        if file.ends_with("evaluation.rs") || file.ends_with("indonesian.rs") {
            continue;
        }
        let target = to.join(file);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(path, target).unwrap();
    }
}

fn measure(name: &str, cases: &[(&str, &str)], search: &dyn Fn(&str) -> Vec<(String, usize)>) {
    let (mut hits, mut first, mut rr, mut chars) = (0, 0, 0.0, 0);
    let mut elapsed = Vec::new();
    for (q, expected) in cases {
        let start = Instant::now();
        let found = search(q);
        elapsed.push(start.elapsed().as_micros());
        chars += found.iter().map(|(_, n)| n).sum::<usize>();
        match found.iter().position(|(f, _)| f == expected) {
            Some(i) => {
                hits += 1;
                first += usize::from(i == 0);
                rr += 1.0 / (i + 1) as f64;
            }
            None => eprintln!("  {name} miss: {q} -> {:?}", found.iter().map(|(f, _)| f).collect::<Vec<_>>()),
        }
    }
    elapsed.sort();
    let absent: usize = ABSENT.iter().map(|q| search(q).len()).sum();
    eprintln!("{name}: hits={hits}/{} first={first} mrr={:.3} chars={chars} median_us={} files_for_absent={absent}", cases.len(), rr / cases.len() as f64, elapsed[elapsed.len() / 2]);
}

#[test]
#[ignore = "local retrieval benchmark, run with --ignored --nocapture"]
fn repository_retrieval() {
    let dir = std::env::temp_dir().join(format!("jarwo-eval-{:032x}", rand::random::<u128>()));
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
    let (rust, ui) = (dir.join("rust"), dir.join("ui"));
    copy(&here.join("src/domains"), &rust, &["rs"]);
    for doc in ["PIPELINE-CONVERGENCE.md", "CONTEXT-CONTINUITY.md", "ARCHITECTURE.md"] {
        std::fs::copy(here.join("../../docs").join(doc), rust.join(doc)).unwrap();
    }
    copy(&here.join("ui/src"), &ui, &["ts", "css"]);
    for (name, root, cases) in [("tuned", &rust, TUNED), ("indonesian", &rust, INDONESIAN), ("held-out", &ui, HELD_OUT)] {
        let repo: LinkedRepo = serde_json::from_value(serde_json::json!({ "name": name, "path": root })).unwrap();
        let start = Instant::now();
        let cold = refresh(&dir, &repo, &|_| {}).unwrap();
        let built = start.elapsed();
        let start = Instant::now();
        assert_eq!(refresh(&dir, &repo, &|_| {}).unwrap().changed, 0);
        let files: Vec<String> = db::files(&index_path(&dir, &repo.path)).unwrap().into_keys().collect();
        eprintln!("{name}: {} files built in {built:?}, unchanged {:?}, {} bytes", cold.files, start.elapsed(), std::fs::metadata(index_path(&dir, &repo.path)).unwrap().len());
        for (_, expected) in cases {
            assert!(files.iter().any(|f| f == expected), "{expected}");
        }
        let before = Before::build(root, &files);
        measure(&format!("{name} before"), cases, &|q| before.search(root, q));
        let shown = |h: FileHit| {
            let size = h.file.chars().count() + h.lines.iter().map(|(_, l)| l.chars().count()).sum::<usize>();
            (h.file, size)
        };
        measure(&format!("{name} now"), cases, &|q| search(&dir, &repo, q, 5).into_iter().map(shown).collect());
    }
    std::fs::remove_dir_all(dir).unwrap();
}
