//! Stage bounded regular text inputs only. No Git metadata, executables, ambient
//! ignore rules, project baselines or agent task files enter the scan directory.
use super::*;
use std::collections::BTreeMap;

pub struct Input {
    pub revision: String,
    pub paths: BTreeMap<String, String>,
    pub content: BTreeMap<String, String>,
    pub suppression: bool,
}

pub struct Stage(pub PathBuf);
impl Drop for Stage {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
impl Stage {
    pub fn new() -> Result<Self, Status> {
        #[cfg(not(test))]
        let base = platform::state_dir();
        #[cfg(test)]
        let base = std::env::temp_dir();
        fs::create_dir_all(&base)?;
        let dir = base.join(format!("safe-{:032x}", rand::random::<u128>()));
        fs::create_dir(&dir)?;
        Ok(Self(dir))
    }
}

// Validate the opened handle before reading. Checking a path then opening it
// allows a directory replacement to redirect the read outside the workspace.
#[cfg(windows)]
fn source(root: &Path, path: &Path) -> Result<fs::File, Status> {
    use std::os::windows::{ffi::OsStringExt, fs::OpenOptionsExt, io::AsRawHandle};
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, GetFinalPathNameByHandleW, BY_HANDLE_FILE_INFORMATION,
        FILE_FLAG_OPEN_REPARSE_POINT,
    };
    let file = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    let handle = file.as_raw_handle();
    let mut buf = [0u16; 1024];
    let mut info = std::mem::MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::uninit();
    // SAFETY: file owns a live handle and both outputs are sized for these APIs.
    unsafe {
        let len = GetFinalPathNameByHandleW(handle, buf.as_mut_ptr(), buf.len() as u32, 0) as usize;
        if len == 0
            || len >= buf.len()
            || GetFileInformationByHandle(handle, info.as_mut_ptr()) == 0
            || info.assume_init().nNumberOfLinks != 1
        {
            return Err(Status::Unsupported);
        }
        let resolved = PathBuf::from(std::ffi::OsString::from_wide(&buf[..len]));
        if !resolved.starts_with(root) || resolved != path || !regular(&file.metadata()?) {
            return Err(Status::Unsupported);
        }
    }
    Ok(file)
}
#[cfg(not(windows))]
fn source(root: &Path, path: &Path) -> Result<fs::File, Status> {
    if !path.canonicalize()?.starts_with(root) {
        return Err(Status::Unsupported);
    }
    Ok(fs::File::open(path)?)
}

pub fn regular(m: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    !m.is_symlink()
}

fn included(name: &str) -> bool {
    if matches!(
        name,
        ".gitignore" | ".safe-anything-ignore" | ".git" | ".ignore" | ".rgignore"
    ) {
        return false;
    }
    let ext = name.rsplit('.').next().unwrap_or("");
    matches!(
        ext,
        "js" | "ts"
            | "tsx"
            | "jsx"
            | "mjs"
            | "cjs"
            | "mts"
            | "cts"
            | "vue"
            | "svelte"
            | "astro"
            | "html"
            | "htm"
            | "py"
            | "rb"
            | "php"
            | "go"
            | "java"
            | "kt"
            | "kts"
            | "swift"
            | "rs"
            | "cs"
            | "dart"
            | "sh"
            | "ps1"
            | "sql"
            | "toml"
            | "json"
            | "jsonc"
            | "xml"
            | "plist"
            | "gradle"
            | "properties"
            | "tf"
            | "tfvars"
            | "hcl"
            | "yml"
            | "yaml"
            | "ini"
            | "conf"
            | "config"
            | "env"
            | "pem"
            | "key"
            | "lock"
            | "mod"
            | "sum"
            | "dockerfile"
            | "npmrc"
            | "mdc"
    ) || name.starts_with(".env.")
        || name.starts_with("dockerfile.")
        || matches!(
            name,
            "skill.md"
                | "agents.md"
                | "claude.md"
                | "gemini.md"
                | "gemfile"
                | "requirements.txt"
                | "makefile"
                | "jenkinsfile"
        )
}

pub fn collect(root: &Path, stage: Option<&Stage>, budget: &Budget) -> Result<Input, Status> {
    let root = root.canonicalize()?;
    let mut stack = vec![root.clone()];
    let mut files = BTreeMap::new();
    let mut paths = BTreeMap::new();
    let mut total = 0;
    let mut entries = 0;
    let mut suppression = false;
    while let Some(dir) = stack.pop() {
        for item in fs::read_dir(dir)? {
            entries += 1;
            if entries > 50000 {
                return Err(Status::Limit);
            }
            if entries % 64 == 1 {
                budget.check()?;
            }
            let path = item?.path();
            let name = path
                .file_name()
                .and_then(|s| s.to_str())
                .ok_or(Status::Unsupported)?
                .to_ascii_lowercase();
            if matches!(
                name.as_str(),
                ".git"
                    | ".jarwo"
                    | "node_modules"
                    | "target"
                    | "vendor"
                    | "dist"
                    | "build"
                    | ".next"
                    | ".venv"
                    | "venv"
                    | "__pycache__"
                    | "pods"
                    | ".gradle"
            ) {
                continue;
            }
            let meta = path.symlink_metadata()?;
            if !regular(&meta) {
                return Err(Status::Unsupported);
            }
            if meta.is_dir() {
                if name == "worktrees" && path.parent().is_some_and(|p| p.ends_with(".claude")) {
                    continue;
                }
                stack.push(path);
                continue;
            }
            let rel = path.strip_prefix(&root).map_err(|_| Status::Unsupported)?;
            let key = rel.to_str().ok_or(Status::Unsupported)?.replace('\\', "/");
            if !included(&name)
                || name.ends_with(".min.js")
                || (key.starts_with("docs/spec/")
                    && matches!(name.as_str(), "pipeline.json" | "spec.json"))
            {
                continue;
            }
            if !meta.is_file() {
                return Err(Status::Unsupported);
            }
            if meta.len() > 2_097_152 || files.len() >= 10000 {
                return Err(Status::Limit);
            }
            let mut data = Vec::new();
            source(&root, &path)?
                .take(2_097_153)
                .read_to_end(&mut data)?;
            total += data.len();
            if total > 64 * 1024 * 1024 || data.len() > 2_097_152 {
                return Err(Status::Limit);
            }
            if data.contains(&0) {
                return Err(Status::Unsupported);
            }
            // A project-controlled directive cannot satisfy an enforced check.
            suppression |=
                String::from_utf8_lossy(&data).contains(concat!("safe-anything", ":ignore"));
            if let Some(out) = stage {
                let dest = out.0.join(rel);
                fs::create_dir_all(dest.parent().ok_or(Status::Unsupported)?)?;
                fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(dest)?
                    .write_all(&data)?;
            }
            let id = hex(key.as_bytes());
            files.insert(id.clone(), hex(&data));
            paths.insert(key, id);
        }
    }
    let mut h = Sha256::new();
    for (key, value) in &files {
        h.update(key);
        h.update(value);
    }
    budget.check()?;
    Ok(Input {
        revision: format!("{:x}", h.finalize()),
        paths,
        content: files,
        suppression,
    })
}
