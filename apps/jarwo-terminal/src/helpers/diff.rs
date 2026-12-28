//! A line diff for previews: what the owner reads before a config file is
//! changed (the hook installer). Taken from Jarwo Buddy's file proposals.

use serde::Serialize;

/// Lines of the full diff handed to the panel.
const MAX_DIFF_LINES: usize = 4000;
/// Above this many old×new lines the middle of the file is shown as one
/// replaced block instead of a line-by-line diff (keeps the LCS bounded).
const MAX_LCS_CELLS: usize = 4_000_000;
/// Lines of context around each change in the compact excerpt.
const CONTEXT: usize = 2;
const MAX_EXCERPT_LINES: usize = 16;

/// What the panel renders: counts, a short excerpt and the full diff.
/// Every diff line starts with ' ', '-' or '+'.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Preview {
    pub path: String,
    pub created: bool,
    pub added: usize,
    pub removed: usize,
    pub excerpt: String,
    pub diff: String,
    /// The full diff was cut at `MAX_DIFF_LINES`.
    pub truncated: bool,
    /// FNV-1a of the bytes before the change; `None` = the file did not exist.
    pub old_hash: Option<String>,
    /// Runs of changed lines in `diff`, reviewed one by one.
    pub hunks: Vec<Hunk>,
    /// Hunks can be applied one by one: a text file and the whole diff shown.
    pub partial: bool,
}

/// One run of consecutive changed lines: `diff` line indexes `first..=last`.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Hunk {
    pub first: usize,
    pub last: usize,
    pub added: usize,
    pub removed: usize,
}

pub fn fnv(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        hash ^= u64::from(*b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

fn split(text: &str) -> Vec<&str> {
    if text.is_empty() { Vec::new() } else { text.lines().collect() }
}

/// Line diff of `old` → `new`. Common head and tail are kept as context;
/// the middle gets an LCS diff when small enough.
pub fn preview(path: &str, old: Option<&str>, new: &str) -> Preview {
    preview_ops(path, old, new).0
}

fn preview_ops(path: &str, old: Option<&str>, new: &str) -> (Preview, Vec<(char, String)>) {
    let a = split(old.unwrap_or(""));
    let b = split(new);
    let head = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let tail = a[head..].iter().rev().zip(b[head..].iter().rev()).take_while(|(x, y)| x == y).count();
    let (mid_a, mid_b) = (&a[head..a.len() - tail], &b[head..b.len() - tail]);

    let mut lines: Vec<(char, &str)> = a[..head].iter().map(|l| (' ', *l)).collect();
    if mid_a.len().saturating_mul(mid_b.len()) <= MAX_LCS_CELLS {
        lines.extend(lcs_diff(mid_a, mid_b));
    } else {
        lines.extend(mid_a.iter().map(|l| ('-', *l)));
        lines.extend(mid_b.iter().map(|l| ('+', *l)));
    }
    lines.extend(a[a.len() - tail..].iter().map(|l| (' ', *l)));

    let added = lines.iter().filter(|(k, _)| *k == '+').count();
    let removed = lines.iter().filter(|(k, _)| *k == '-').count();
    let truncated = lines.len() > MAX_DIFF_LINES;
    let diff = lines.iter().take(MAX_DIFF_LINES).map(|(k, l)| format!("{k}{l}")).collect::<Vec<_>>().join("\n");
    let hunks = hunks(&lines);
    let preview = Preview {
        path: path.to_owned(),
        created: old.is_none(),
        added,
        removed,
        excerpt: excerpt(&lines),
        diff,
        truncated,
        old_hash: old.map(|o| fnv(o.as_bytes())),
        partial: !truncated && added + removed > 1,
        hunks: hunks.into_iter().filter(|h| h.last < MAX_DIFF_LINES).collect(),
    };
    (preview, lines.into_iter().map(|(k, l)| (k, l.to_owned())).collect())
}

/// A run of changes with the lines around it, as a unified diff shows it.
/// The ranges count from 0; the context is the same on both sides.
#[derive(Debug, Clone, PartialEq)]
pub struct Part {
    pub old: std::ops::Range<usize>,
    pub new: std::ops::Range<usize>,
    /// Each line with its ' ', '-' or '+'.
    pub lines: Vec<String>,
}

const PART_CONTEXT: usize = 3;

pub fn parts(old: &str, new: &str) -> Vec<Part> {
    let (_, lines) = preview_ops("", Some(old), new);
    let changed: Vec<usize> = lines.iter().enumerate().filter(|(_, (k, _))| *k != ' ').map(|(i, _)| i).collect();
    let mut spans: Vec<(usize, usize)> = Vec::new();
    for i in changed {
        let (from, to) = (i.saturating_sub(PART_CONTEXT), (i + PART_CONTEXT + 1).min(lines.len()));
        match spans.last_mut() {
            Some(last) if from <= last.1 => last.1 = to,
            _ => spans.push((from, to)),
        }
    }
    let (mut o, mut n, mut at) = (0, 0, 0);
    let mut out = Vec::new();
    for (from, to) in spans {
        // Between two parts nothing changed.
        o += from - at;
        n += from - at;
        let (o0, n0) = (o, n);
        for (kind, _) in &lines[from..to] {
            o += usize::from(*kind != '+');
            n += usize::from(*kind != '-');
        }
        out.push(Part { old: o0..o, new: n0..n, lines: lines[from..to].iter().map(|(k, l)| format!("{k}{l}")).collect() });
        at = to;
    }
    out
}

fn hunks(lines: &[(char, &str)]) -> Vec<Hunk> {
    let mut out: Vec<Hunk> = Vec::new();
    for (i, (kind, _)) in lines.iter().enumerate() {
        if *kind == ' ' {
            continue;
        }
        let hunk = match out.last_mut() {
            Some(h) if h.last + 1 == i => h,
            _ => {
                out.push(Hunk { first: i, last: i, added: 0, removed: 0 });
                out.last_mut().unwrap()
            }
        };
        hunk.last = i;
        if *kind == '+' { hunk.added += 1 } else { hunk.removed += 1 }
    }
    out
}

fn lcs_diff<'a>(a: &[&'a str], b: &[&'a str]) -> Vec<(char, &'a str)> {
    let (n, m) = (a.len(), b.len());
    // table[i][j] = LCS length of a[i..] and b[j..]
    let mut table = vec![0u32; (n + 1) * (m + 1)];
    let at = |i: usize, j: usize| i * (m + 1) + j;
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            table[at(i, j)] = if a[i] == b[j] { table[at(i + 1, j + 1)] + 1 } else { table[at(i + 1, j)].max(table[at(i, j + 1)]) };
        }
    }
    let (mut i, mut j, mut out) = (0, 0, Vec::with_capacity(n + m));
    while i < n && j < m {
        if a[i] == b[j] {
            out.push((' ', a[i]));
            i += 1;
            j += 1;
        } else if table[at(i + 1, j)] >= table[at(i, j + 1)] {
            out.push(('-', a[i]));
            i += 1;
        } else {
            out.push(('+', b[j]));
            j += 1;
        }
    }
    out.extend(a[i..].iter().map(|l| ('-', *l)));
    out.extend(b[j..].iter().map(|l| ('+', *l)));
    out
}

/// The changed lines with a little context, gaps marked `…`.
fn excerpt(lines: &[(char, &str)]) -> String {
    let changed: Vec<usize> = lines.iter().enumerate().filter(|(_, (k, _))| *k != ' ').map(|(i, _)| i).collect();
    let mut keep = vec![false; lines.len()];
    for i in &changed {
        for k in i.saturating_sub(CONTEXT)..(i + CONTEXT + 1).min(lines.len()) {
            keep[k] = true;
        }
    }
    let mut out = Vec::new();
    let mut gap = false;
    for (i, (k, l)) in lines.iter().enumerate() {
        if !keep[i] {
            gap = true;
            continue;
        }
        if gap && !out.is_empty() {
            out.push("…".to_owned());
        }
        gap = false;
        out.push(format!("{k}{l}"));
        if out.len() >= MAX_EXCERPT_LINES {
            out.push("…".to_owned());
            break;
        }
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diff_preserves_replacement_lines() {
        let view = preview("a.txt", Some("old\n"), "new\n");
        assert_eq!(view.removed, 1);
        assert_eq!(view.added, 1);
        assert!(view.diff.contains("-old"));
        assert!(view.diff.contains("+new"));
    }

    #[test]
    fn parts_keep_their_place_in_both_files() {
        let old: String = (1..=30).map(|i| format!("l{i}\n")).collect();
        let new = old.replace("l3\n", "L3\nmore\n").replace("l25\n", "");
        let parts = parts(&old, &new);
        assert_eq!(parts.len(), 2);
        assert_eq!((parts[0].old.clone(), parts[0].new.clone()), (0..6, 0..7));
        assert_eq!((parts[1].old.clone(), parts[1].new.clone()), (21..28, 22..28));
        assert_eq!(parts[1].lines[3], "-l25");
        assert_eq!(super::parts("", "a\n")[0].new, 0..1);
        assert!(super::parts("a\r\n", "a\n").is_empty());
    }

    #[test]
    fn absent_file_is_not_empty_existing_file() {
        let created = preview("a.txt", None, "x\n");
        let emptied = preview("a.txt", Some(""), "x\n");
        assert!(created.created && created.old_hash.is_none());
        assert!(!emptied.created && emptied.old_hash.is_some());
    }

    #[test]
    fn unchanged_lines_are_context_and_excerpt_marks_gaps() {
        let old: String = (1..=30).map(|i| format!("l{i}\n")).collect();
        let new = old.replace("l3\n", "L3\n").replace("l25\n", "L25\n");
        let view = preview("a.txt", Some(&old), &new);
        assert_eq!((view.added, view.removed), (2, 2));
        assert!(view.excerpt.contains("-l3") && view.excerpt.contains("+L25") && view.excerpt.contains('…'));
        assert!(!view.excerpt.contains("l15"));
    }
}
