use super::*;
use std::collections::BTreeSet;
use std::process::{Command, Stdio};

const PIN: &str = "8279bbbf67fc2d47e24c7eb6bf0787ee00edfc70dc17d6cbd00ea73da055afb1";
const MAX_OUTPUT: u64 = 4 * 1024 * 1024;

pub fn executable() -> PathBuf {
    #[cfg(test)]
    {
        std::env::var_os("JARWO_TEST_SAFE_EXE")
            .map(PathBuf::from)
            .unwrap_or_else(|| std::env::temp_dir().join("jarwo-test-missing.exe"))
    }
    #[cfg(not(test))]
    {
        platform::config_dir().join("safe-anything.exe")
    }
}

fn verify(exe: &Path) -> Result<fs::File, Status> {
    if !cfg!(all(windows, target_arch = "x86_64")) {
        return Err(Status::Unsupported);
    }
    let m = exe.symlink_metadata().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            Status::Missing
        } else {
            e.into()
        }
    })?;
    if !snapshot::regular(&m) || !m.is_file() || m.len() > 32 * 1024 * 1024 {
        return Err(Status::UntrustedVersion);
    }
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1); // lock out replacement and writes until exit
    }
    let mut f = options.open(exe)?;
    let mut hash = Sha256::new();
    std::io::copy(&mut f, &mut hash)?;
    if format!("{:x}", hash.finalize()) != PIN {
        return Err(Status::UntrustedVersion);
    }
    Ok(f)
}

pub fn run(exe: &Path, dir: &Path, budget: &Budget) -> Result<(Option<i32>, Vec<u8>), Status> {
    let _lock = verify(exe)?;
    budget.check()?;
    let mut cmd = Command::new(exe);
    cmd.env_clear()
        .env("PATH", "")
        .current_dir(dir)
        .args([".", "--offline", "--json", "--fail-on", "high"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd.spawn()?;
    let mut stream = child.stdout.take().unwrap().take(MAX_OUTPUT + 1);
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        stream.read_to_end(&mut bytes).map(|_| bytes)
    });
    let result = loop {
        if let Err(e) = budget.check() {
            break Err(e);
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status.code()),
            Ok(None) => std::thread::sleep(Duration::from_millis(20)),
            Err(e) => break Err(e.into()),
        }
    };
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    let bytes = reader.join().map_err(|_| Status::Environment)??;
    Ok((result?, bytes))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Raw {
    findings: Vec<Row>,
    files_scanned: usize,
    packages_checked: u64,
    elapsed_ms: u64,
    dependency_check: Dependency,
    #[serde(default)]
    unreadable: Vec<String>,
    tracked_files_unlisted: Option<String>,
    #[serde(default, rename = "lockfiles_binary")]
    _binary: Vec<String>,
    #[serde(default, rename = "lockfiles_too_large")]
    _large: Vec<String>,
}
#[derive(Deserialize)]
struct Dependency {
    status: String,
}
#[derive(Deserialize)]
struct Row {
    rule: String,
    family: String,
    path: String,
    line: u64,
    severity: Severity,
}

pub fn parse(code: Option<i32>, bytes: &[u8], input: &snapshot::Input) -> Result<Report, Status> {
    if bytes.len() as u64 > MAX_OUTPUT {
        return Err(Status::Limit);
    }
    if !matches!(code, Some(0..=2)) {
        return Err(Status::Environment);
    }
    let raw: Raw = serde_json::from_slice(bytes).map_err(|_| {
        if code == Some(2) && bytes.is_empty() {
            Status::Environment
        } else {
            Status::Invalid
        }
    })?;
    if raw.dependency_check.status == "failed" {
        return Err(Status::AdvisoryUnavailable);
    }
    if raw.dependency_check.status != "skipped" || raw.packages_checked != 0 {
        return Err(Status::Invalid);
    }
    let mut seen = BTreeSet::new();
    let count = raw.findings.len();
    for row in raw.findings {
        let key = row.path.replace('\\', "/");
        let file = input.paths.get(&key).ok_or(Status::Invalid)?;
        if row.line == 0
            || !include_str!("rules.txt").lines().any(|r| r == row.rule)
            || row.rule.split('.').next() != Some(&row.family)
            || row.family == "dependency"
        {
            return Err(Status::Invalid);
        }
        let content = input.content.get(file).ok_or(Status::Invalid)?.clone();
        seen.insert(Finding {
            severity: row.severity,
            rule: row.rule,
            file: file.clone(),
            line: row.line,
            content,
            observed_before: false,
        });
    }
    let high = seen.iter().any(|f| f.severity <= Severity::High);
    let status = if code == Some(2)
        || !raw.unreadable.is_empty()
        || raw.tracked_files_unlisted.is_some()
        || raw.files_scanned != input.paths.len()
        || input.suppression
    {
        Status::Incomplete
    } else if code != Some(i32::from(high)) {
        return Err(Status::Invalid);
    } else if high {
        Status::Threshold
    } else {
        Status::Complete
    };
    Ok(Report {
        status,
        code,
        duplicates: count - seen.len(),
        findings: seen.into_iter().collect(),
        revision: input.revision.clone(),
        files: raw.files_scanned,
        elapsed_ms: raw.elapsed_ms,
        ..Report::new(status)
    })
}
