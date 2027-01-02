//! What a card changed in the things that judge it: the project's rules (CI,
//! the blueprint) and the tests that were there before it.
//!
//! The owner decides on a changed rule and on a test that is gone or switched
//! off. An existing test that was only edited is judged by the AI reviewer,
//! who says for each file why the edit is right:
//! `TEST_CHANGE | path | reason`.

use super::*;
use crate::domains::workspace::worktrees;

#[derive(Default, Debug, PartialEq)]
pub(super) struct Edits {
    /// Files that decide how work is judged, changed in any way.
    pub rules: Vec<String>,
    /// Existing test files with lines taken out or rewritten.
    pub edited: Vec<String>,
    /// Of those, the ones that lost a test or switched one off.
    pub weaker: Vec<String>,
}

fn rule_file(path: &str, scanned: bool) -> bool {
    path.starts_with(".github/workflows/") || path == ".gitlab-ci.yml"
        || path.starts_with("docs/spec/") || path == ".jarwo/orchestration.json"
        || (scanned && matches!(path.rsplit('/').next(),
            Some(".safe-anything-ignore" | ".safe-anything-baseline.json" | ".gitignore")))
}

pub(super) fn test_file(path: &str) -> bool {
    path.split('/').any(|s| matches!(s, "test" | "tests" | "__tests__" | "spec")
        || s.starts_with("test_") || s.contains(".test.") || s.contains(".spec.")
        || s.contains("_test.") || s == "tests.rs")
}

/// What `head` changed since it left `dev`. None when it changed nothing.
pub(super) fn between(root: &Path, dev: &str, head: &str, scanned: bool) -> Result<Option<Edits>, String> {
    let range = format!("{dev}...{head}");
    let stats = worktrees::git(root, &["diff", "--no-renames", "--numstat", "-z", &range], 15)?;
    if stats.is_empty() {
        return Ok(None);
    }
    let mut out = Edits::default();
    let mut tests = Vec::new();
    for line in stats.split_terminator('\0') {
        let mut cols = line.splitn(3, '\t');
        let (_, deleted, file) = (cols.next(), cols.next(), cols.next());
        let file = file.ok_or("Statistik Git tidak terbaca")?;
        let path = file.to_ascii_lowercase();
        if rule_file(&path, scanned) {
            out.rules.push(file.into());
        } else if test_file(&path) {
            tests.push(file);
            if deleted != Some("0") {
                out.edited.push(file.into());
            }
        }
    }
    if out.edited.is_empty() {
        return Ok(Some(out));
    }
    let base = worktrees::git(root, &["merge-base", dev, head], 15)?;
    let at = |rev: &str, file: &str| worktrees::git(root, &["show", &format!("{}:{file}", rev.trim())], 15).ok();
    // A test may move to another file: it only counts as gone when no changed file has it.
    let now: HashSet<String> = tests.iter().filter_map(|f| at(head, f)).flat_map(|text| names(&text)).collect();
    for file in &out.edited {
        let Some(old) = at(&base, file) else { continue };
        let had = names(&old);
        let weaker = match at(head, file) {
            None => had.is_empty() || had.iter().any(|n| !now.contains(n)),
            Some(new) => had.iter().any(|n| !now.contains(n)) || off(&new) > off(&old),
        };
        if weaker {
            out.weaker.push(file.clone());
        }
    }
    Ok(Some(out))
}

/// The tests a file holds: Rust, JavaScript/TypeScript, Python, Go and Dart.
fn names(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut attribute = false;
    let lines: Vec<&str> = text.lines().map(str::trim).collect();
    for (i, line) in lines.iter().enumerate() {
        if let Some(inner) = line.strip_prefix("#[") {
            let name = inner.split(['(', ']', '=']).next().unwrap_or_default().trim();
            attribute |= name == "test" || name.ends_with("::test") || name == "rstest" || name == "test_case";
            // `#[test] fn a() {}` on one line goes on below.
            if !line.contains(" fn ") { continue; }
        }
        if attribute {
            if let Some(rest) = line.split_once("fn ").map(|(_, rest)| rest) {
                out.push(word(rest));
                attribute = false;
                continue;
            }
            if line.is_empty() || line.starts_with("//") { continue; }
        }
        attribute = false;
        let code = line.trim_start_matches("async ");
        if let Some(rest) = code.strip_prefix("def ").filter(|r| r.starts_with("test")) {
            out.push(word(rest));
        } else if let Some(rest) = code.strip_prefix("func ").filter(|r| r.starts_with("Test")) {
            out.push(word(rest));
        } else if ["test", "it", "testWidgets"].iter().any(|k| code.strip_prefix(k).is_some_and(|r| r.starts_with(['(', '.']))) {
            // The title may stand on the next line.
            if let Some(title) = quoted(code).or_else(|| lines.get(i + 1).and_then(|l| quoted(l))) {
                out.push(title);
            }
        }
    }
    out
}

fn word(text: &str) -> String {
    text.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect()
}

fn quoted(line: &str) -> Option<String> {
    let start = line.find(['"', '\'', '`'])?;
    let mark = line[start..].chars().next()?;
    let rest = &line[start + mark.len_utf8()..];
    Some(rest[..rest.find(mark)?].to_string())
}

/// How often a file switches a test off, or all the others (`.only`).
fn off(text: &str) -> usize {
    ["#[ignore", ".skip(", ".only(", "xit(", "xtest(", "xdescribe(", "mark.skip", "unittest.skip", "t.Skip(", "skip: true", ".todo("]
        .iter().map(|mark| text.matches(mark).count()).sum()
}

/// The report gives a reason for the edit of `file`.
fn explained(report: &str, file: &str) -> bool {
    report.lines().any(|line| {
        let mut parts = line.trim_start_matches([' ', '\t', '-', '*']).splitn(3, '|').map(str::trim);
        parts.next().is_some_and(|tag| tag.eq_ignore_ascii_case("TEST_CHANGE"))
            && parts.next().is_some_and(|path| path.trim_matches('`').replace('\\', "/").eq_ignore_ascii_case(file))
            && parts.next().is_some_and(|why| why.split_whitespace().count() >= 3)
    })
}

/// Why the owner has to look before this is merged; `report` is the AI
/// reviewer's, None when no AI reviewer checked the work. `alone`: nobody
/// waits for the owner, so a reason of the reviewer counts for every file, and
/// the ones that were the owner's are noted on the card (`noted`).
pub(super) fn objection(edits: &Edits, report: Option<&str>, alone: bool) -> Option<String> {
    let owners = (!alone).then(|| edits.rules.first().or(edits.weaker.first())).flatten().cloned();
    let file = owners.or_else(|| unexplained(edits, report.unwrap_or_default()))?;
    Some(format!("Periksa alasan perubahan validasi di {file} sebelum menyetujui."))
}

/// The first changed rule or test `report` gives no reason for.
pub(super) fn unexplained(edits: &Edits, report: &str) -> Option<String> {
    edits.rules.iter().chain(&edits.weaker).chain(&edits.edited).find(|f| !explained(report, f)).cloned()
}

/// For the owner to read on the done card: rules and tests changed on the reviewer's word.
pub(super) fn noted(edits: &Edits) -> Vec<String> {
    let rules = edits.rules.iter().map(|f| format!("Aturan proyek diubah: {f}"));
    rules.chain(edits.weaker.iter().map(|f| format!("Tes dihapus atau dimatikan: {f}"))).collect()
}

/// What the card changed there, as it is committed now.
pub(super) fn of(root: &Path, s: &Orchestration, p: &Pipeline, c: &Card) -> Edits {
    if !branches::active(root, s) {
        return Edits::default();
    }
    between(root, &branches::dev_branch(p), &branches::issue_branch(c), false).ok().flatten().unwrap_or_default()
}

/// A worker that changed the project's rules is told so once, while it is
/// here: taking them back costs a minute, waiting for the owner costs hours.
pub(super) fn hold_worker(edits: &Edits, p: &Pipeline, c: &Card) -> Option<(String, String)> {
    let line = format!("Aturan proyek ikut berubah ({}); pekerja diminta mengembalikannya.", edits.rules.join(", "));
    if edits.rules.is_empty() || c.notes.contains(&line) {
        return None;
    }
    let (files, dev) = (edits.rules.join(", "), branches::dev_branch(p));
    let reply = say(
        format!("Belum diterima: pekerjaanmu mengubah file yang dipakai untuk menilainya: {files}. Kembalikan seperti di titik awal branch ini (git checkout $(git merge-base {dev} HEAD) -- <file>, atau hapus file baru), commit, lalu lapor selesai lagi. Hanya bila issue ini memang meminta perubahan itu, lapor lagi apa adanya: pemilik yang memutuskan."),
        format!("Not accepted yet: your work changed files it is judged by: {files}. Put them back as they were where this branch began (git checkout $(git merge-base {dev} HEAD) -- <file>, or delete a new file), commit, then report selesai again. Only if this issue really asks for that change, report again as it is: the owner decides."),
    );
    Some((line, reply))
}

/// A reviewer that passes changed tests without a reason for each is asked once.
pub(super) fn hold_reviewer(edits: &Edits, c: &Card, note: &str, alone: bool) -> Option<(String, String)> {
    let rules = edits.rules.iter().filter(|_| alone);
    let missing: Vec<&str> = rules.chain(&edits.edited).map(String::as_str).filter(|f| !explained(note, f)).collect();
    // The owner looks anyway: nothing the reviewer writes changes that.
    if missing.is_empty() || (!alone && (!edits.rules.is_empty() || !edits.weaker.is_empty())) {
        return None;
    }
    let files = missing.join(", ");
    let line = format!("Reviewer {} diminta alasan perubahan tes: {files}.", c.reviewer);
    if c.notes.contains(&line) {
        return None;
    }
    let reply = say(
        format!("Belum diterima: pekerjaan ini mengubah tes lama tanpa penilaianmu di: {files}. Periksa perubahannya. Bila tesnya masih memeriksa hal yang sama ketatnya, lapor selesai lagi dengan satu baris per file: TEST_CHANGE | path | alasan. Bila dilonggarkan, lapor revisi dengan BLOCKING."),
        format!("Not accepted yet: this work changed existing tests you did not judge: {files}. Look at the change. If the tests still check as much, report selesai again with one line per file: TEST_CHANGE | path | reason. If they were weakened, report revisi with BLOCKING."),
    );
    Some((line, reply))
}

/// The reviewer's task on the existing tests this work changed.
pub(super) fn review_rule(edits: &Edits, alone: bool, english: bool) -> String {
    let rules = if !alone || edits.rules.is_empty() {
        String::new()
    } else if english {
        format!(" It also changed files the project is judged by: {}. Pass that only when the issue asks for it, with a TEST_CHANGE line for each; else it is BLOCKING.", edits.rules.join(", "))
    } else {
        format!(" Pekerjaan ini juga mengubah file yang dipakai untuk menilai proyek: {}. Luluskan hanya bila issue memintanya, dengan satu baris TEST_CHANGE untuk tiap file; bila tidak, itu BLOCKING.", edits.rules.join(", "))
    };
    if edits.edited.is_empty() {
        return rules;
    }
    let files = edits.edited.join(", ");
    let tests = if english {
        format!(" This work changed existing tests in: {files}. Judge each change: the tests must still check as much as before. When you pass it, add one line per file to catatan: TEST_CHANGE | path | why the change is right. A test that was weakened to pass is BLOCKING.")
    } else {
        format!(" Pekerjaan ini mengubah tes lama di: {files}. Nilai tiap perubahannya: tesnya harus tetap memeriksa seketat sebelumnya. Bila kamu meluluskannya, tambahkan satu baris per file di catatan: TEST_CHANGE | path | alasan perubahan itu benar. Tes yang dilonggarkan supaya lulus adalah BLOCKING.")
    };
    rules + &tests
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tests_are_found_in_the_languages_we_work_in() {
        let rust = "#[test]\nfn adds() {}\n\n#[tokio::test(flavor = \"x\")]\n#[ignore]\nasync fn waits() {}\nfn helper() {}\n#[test] fn short() {}\n#[cfg(test)]\nfn not_one() {}\n";
        assert_eq!(names(rust), ["adds", "waits", "short"]);
        let script = "test('pays once', () => {\n  item(1);\n  it(\n    \"refunds\",\n  );\n  it.each([1])('rounds', f);\n});\nitem('no');\n";
        assert_eq!(names(script), ["pays once", "refunds", "rounds"]);
        assert_eq!(names("def test_total():\n    pass\nasync def test_wait():\n    pass\ndef helper():\n"), ["test_total", "test_wait"]);
        assert_eq!(names("func TestSum(t *testing.T) {}\nfunc sum() {}\n"), ["TestSum"]);
    }

    #[test]
    fn a_reason_names_the_file_and_says_something() {
        let file = "src/Cart/tests.rs";
        assert!(explained("PASS | cargo test | 9 passed\n- TEST_CHANGE | `src/cart/tests.rs` | the total now includes tax", file));
        assert!(!explained("TEST_CHANGE | src/cart/tests.rs | ok", file));
        assert!(!explained("TEST_CHANGE | src/other/tests.rs | the total now includes tax", file));
        assert!(!explained("src/cart/tests.rs changed because of tax", file));
    }
}
