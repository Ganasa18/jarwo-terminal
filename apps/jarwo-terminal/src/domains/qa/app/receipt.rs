//! A historical observation of one qa_app invocation, never a test-suite verdict.
use super::{json, App, Path, Value};
use sha2::{Digest, Sha256};

#[derive(Clone, serde::Serialize)]
pub(super) struct BuildReceipt {
    pub invocation_id: String,
    command_sha256: String,
    image_sha256: String,
    started_ms: u64,
    pub finished_ms: Option<u64>,
    pub command_started_ms: Option<u64>,
    pub command_finished_ms: Option<u64>,
    pub docker_exit: Option<i32>,
    pub exit: Option<u8>,
    pub source_sha256: Option<String>,
    pub artifact_sha256: Option<String>,
}

impl BuildReceipt {
    pub fn new(app: &App) -> Self {
        Self {
            invocation_id: format!("{:032x}", rand::random::<u128>()),
            command_sha256: format!("{:x}", Sha256::digest(&app.build)),
            image_sha256: format!("{:x}", Sha256::digest(&app.image)),
            started_ms: crate::helpers::time::now_ms(),
            finished_ms: None,
            command_started_ms: None,
            command_finished_ms: None,
            docker_exit: None,
            exit: None,
            source_sha256: None,
            artifact_sha256: None,
        }
    }

    pub fn observation(&self, opened: bool) -> Value {
        json!({
            "tool": "qa_app", "cwd": "/work/src", "receipt": self,
            "scope": "historical_build_only",
            "job": if opened && self.exit == Some(0) { "opened" } else { "failed" },
            "command_status": match self.exit {
                Some(0) => "executed_passed",
                Some(_) => "executed_failed",
                None => "infrastructure_failure",
            }
        })
    }
}

pub(super) fn parse_exit(bytes: &[u8], client: Option<i32>) -> Result<u8, String> {
    std::str::from_utf8(bytes)
        .ok()
        .and_then(|s| s.strip_prefix("exit="))
        .and_then(|s| s.parse::<u8>().ok())
        .filter(|code| Some(i32::from(*code)) == client)
        .ok_or_else(|| "Status build tidak tersedia".into())
}

// Bound extra I/O even for very large packages. Missing digests are explicit.
pub(super) fn digest_archive(path: &Path) -> Option<String> {
    use std::io::Read;
    const LIMIT: u64 = 64 * 1024 * 1024;
    let file = std::fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    if len > LIMIT {
        return None;
    }
    let mut hash = Sha256::new();
    let read = std::io::copy(&mut file.take(LIMIT + 1), &mut hash).ok()?;
    (read == len).then(|| format!("{:x}", hash.finalize()))
}

#[test]
fn docker_errors_are_distinct_from_build_results() {
    for invalid in ["", "PASS", "exit=256", "exit=0\nexit=1"] {
        assert!(parse_exit(invalid.as_bytes(), Some(0)).is_err());
    }
    assert!(parse_exit(b"exit=0", Some(1)).is_err());
    assert!(parse_exit(b"exit=0", None).is_err());
    let app = super::parse(
        &json!({"build":"secret-example","image":"node:22","hasil":"dist","program":"dist/bin"}),
    )
    .unwrap();
    let mut r = BuildReceipt::new(&app);
    assert_eq!(
        r.observation(false)["command_status"],
        "infrastructure_failure"
    );
    r.exit = Some(parse_exit(b"exit=7", Some(7)).unwrap());
    assert_eq!(r.observation(false)["command_status"], "executed_failed");
    r.exit = Some(parse_exit(b"exit=0", Some(0)).unwrap());
    assert_eq!(r.observation(false)["job"], "failed");
    assert_eq!(r.observation(true)["command_status"], "executed_passed");
    assert!(!r.observation(true).to_string().contains("secret-example"));
}
