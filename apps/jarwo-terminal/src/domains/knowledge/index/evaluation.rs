//! Explicit local benchmark. Only checked-in-style Rust sources in src/domains
//! and selected public design documents. Nothing goes to a provider.
use super::*;
use std::time::Instant;

#[test]
#[ignore = "local retrieval benchmark, run with --ignored --nocapture"]
fn repository_retrieval() {
    let cases = [
        ("reserve_recovery", "pipeline/waits.rs"),
        ("worker_resumed", "pipeline/orchestrator.rs"),
        ("assigned_session", "pipeline/tool.rs"),
        ("pipeline.json rusak", "pipeline/store.rs"),
        ("Docker belum terpasang di PC ini", "qa/docker.rs"),
        (
            "Kriteria atau dokumen blueprint berubah",
            "pipeline/convergence.rs",
        ),
        ("kapan kartu perlu dites di VM", "pipeline/qa_flow.rs"),
        ("cara menyimpan kunci Jev", "jev/mod.rs"),
        ("two devices deciding at once", "pipeline/store.rs"),
        ("merge issue branch dev worktree", "pipeline/branches.rs"),
        (
            "avoid repeating external actions after a crash",
            "pipeline/recovery.rs",
        ),
        ("stop endless repair cycles", "pipeline/convergence.rs"),
        ("why bounded automated rework", "PIPELINE-CONVERGENCE.md"),
        (
            "context continuity history retrieval",
            "CONTEXT-CONTINUITY.md",
        ),
    ];
    let dir = std::env::temp_dir().join(format!("jarwo-eval-{:032x}", rand::random::<u128>()));
    let root = dir.join("corpus");
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/domains");
    for path in walk(&src, MAX_DEPTH, MAX_FILES, &|p| has_ext(p, &["rs"])) {
        let file = rel(&src, &path);
        if file == "knowledge/index/evaluation.rs" {
            continue;
        }
        let target = root.join(file);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(path, target).unwrap();
    }
    for doc in [
        "PIPELINE-CONVERGENCE.md",
        "CONTEXT-CONTINUITY.md",
        "ARCHITECTURE.md",
    ] {
        std::fs::copy(Path::new("../../docs").join(doc), root.join(doc)).unwrap();
    }
    let repo: LinkedRepo =
        serde_json::from_value(serde_json::json!({"name":"local","path":root})).unwrap();
    let start = Instant::now();
    let cold = refresh(&dir, &repo, &|_| {}).unwrap();
    eprintln!(
        "lexical {} files {:?} {} bytes",
        cold.files,
        start.elapsed(),
        std::fs::metadata(index_path(&dir, &repo.path))
            .unwrap()
            .len()
    );
    let start = Instant::now();
    assert_eq!(refresh(&dir, &repo, &|_| {}).unwrap().changed, 0);
    eprintln!("warm {:?}", start.elapsed());
    let index = load(&dir, &repo.path);
    let start = Instant::now();
    let db = rusqlite::Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE VIRTUAL TABLE docs USING fts5(path,body); BEGIN")
        .unwrap();
    let mut symbols = BTreeMap::<String, Vec<String>>::new();
    for path in index.files.keys() {
        let body = std::fs::read_to_string(root.join(path)).unwrap();
        db.execute(
            "INSERT INTO docs VALUES (?1,?2)",
            rusqlite::params![path, body],
        )
        .unwrap();
        for line in body.lines() {
            if let Some((_, tail)) = line.split_once("fn ") {
                let name = tail.split(['(', '<', ' ']).next().unwrap();
                symbols
                    .entry(name.to_lowercase())
                    .or_default()
                    .push(path.clone());
            }
        }
    }
    db.execute_batch("COMMIT").unwrap();
    let bytes: u64 = db
        .query_row(
            "SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()",
            [],
            |r| r.get(0),
        )
        .unwrap();
    eprintln!("fts + definitions {:?} db {bytes} bytes", start.elapsed());
    for method in ["lexical", "fts", "identifier", "path", "hybrid"] {
        let (mut hits, mut rr, mut output, mut first) = (0, 0.0, 0, 0);
        let mut elapsed = Vec::new();
        for (q, expected) in cases {
            assert!(index.files.contains_key(expected), "{expected}");
            let start = Instant::now();
            let terms = query_terms(q);
            let mut names = Vec::new();
            if method == "lexical" {
                names = search(&dir, &repo, &terms, 5)
                    .into_iter()
                    .map(|h| h.file)
                    .collect();
            }
            if matches!(method, "identifier" | "hybrid") {
                names.extend(symbols.get(q).into_iter().flatten().cloned());
            }
            if method == "path" {
                let mut scores: Vec<_> = index
                    .files
                    .keys()
                    .filter_map(|p| {
                        let score = terms
                            .iter()
                            .filter(|w| {
                                p.to_lowercase()
                                    .split(['/', '_', '.'])
                                    .any(|t| t == w.as_str())
                            })
                            .count();
                        (score > 0).then_some((std::cmp::Reverse(score), p))
                    })
                    .collect();
                scores.sort();
                names.extend(scores.into_iter().map(|(_, p)| p.clone()));
            }
            if matches!(method, "fts" | "hybrid") {
                let expr = terms
                    .iter()
                    .map(|t| format!("\"{t}\""))
                    .collect::<Vec<_>>()
                    .join(" OR ");
                let mut stmt = db
                    .prepare_cached(
                        "SELECT path FROM docs WHERE docs MATCH ? ORDER BY bm25(docs),path LIMIT 5",
                    )
                    .unwrap();
                for row in stmt.query_map([expr], |r| r.get::<_, String>(0)).unwrap() {
                    let path = row.unwrap();
                    if !names.contains(&path) {
                        names.push(path);
                    }
                }
            }
            names.truncate(5);
            // Same downstream context budget for all rankers.
            for name in &names {
                let body = std::fs::read_to_string(root.join(name)).unwrap();
                output += name.chars().count()
                    + body
                        .lines()
                        .filter(|l| {
                            let lower = l.to_lowercase();
                            terms.iter().any(|t| lower.contains(t))
                        })
                        .take(3)
                        .map(|s| s.trim().chars().take(160).count())
                        .sum::<usize>();
            }
            elapsed.push(start.elapsed().as_micros());
            if let Some(i) = names.iter().position(|n| n == expected) {
                hits += 1;
                first += usize::from(i == 0);
                rr += 1.0 / (i + 1) as f64;
            } else {
                eprintln!("{method} miss {q}");
            }
        }
        elapsed.sort();
        eprintln!(
            "{method} hits={hits}/{} first={first} mrr={:.3} median_us={} chars={output}",
            cases.len(),
            rr / cases.len() as f64,
            elapsed[elapsed.len() / 2]
        );
    }
    std::fs::remove_dir_all(dir).unwrap();
}
