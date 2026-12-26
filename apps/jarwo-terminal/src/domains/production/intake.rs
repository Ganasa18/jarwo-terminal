//! Which files a composition may bring to a render: only its own folder, of
//! the kinds a video is made from, and nothing linked in from outside.

use std::path::Path;

const KINDS: [&str; 27] = [
    "html", "css", "js", "mjs", "json", "svg", "txt", "md", "srt", "vtt", "png", "jpg", "jpeg", "webp", "gif", "avif", "mp4", "webm", "mov", "wav", "mp3", "m4a", "ogg", "woff2", "woff", "ttf", "otf",
];
const MAX_FILES: usize = 2_000;
const MAX_BYTES: u64 = 4 * 1024 * 1024 * 1024;

pub fn check(composition: &Path) -> Result<(), String> {
    if !composition.join("index.html").is_file() {
        return Err("composition/index.html belum ada.".into());
    }
    let (mut files, mut bytes) = (0, 0);
    walk(composition, composition, &mut files, &mut bytes)
}

fn walk(top: &Path, dir: &Path, files: &mut usize, bytes: &mut u64) -> Result<(), String> {
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        let name = path.strip_prefix(top).unwrap_or(&path).to_string_lossy().replace('\\', "/");
        let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
        if linked(&meta) {
            return Err(format!("{name} adalah tautan ke tempat lain. Salin berkasnya ke folder komposisi."));
        }
        if meta.is_dir() {
            // What HyperFrames keeps for itself.
            if name != ".hyperframes" { walk(top, &path, files, bytes)?; }
            continue;
        }
        let kind = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !KINDS.contains(&kind.as_str()) {
            return Err(format!("{name}: jenis berkas ini tidak dipakai di video."));
        }
        *files += 1;
        *bytes += meta.len();
        if *files > MAX_FILES || *bytes > MAX_BYTES {
            return Err("Komposisi terlalu besar (paling banyak 2.000 berkas dan 4 GB).".into());
        }
    }
    Ok(())
}

/// A symbolic link, or on Windows any reparse point: a junction is not a symlink to Rust.
fn linked(meta: &std::fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const REPARSE_POINT: u32 = 0x400;
        meta.file_attributes() & REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    meta.file_type().is_symlink()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_its_own_files_of_known_kinds() {
        let root = super::super::store::temp_root("intake");
        let dir = root.join("composition");
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        assert!(check(&dir).is_err(), "no index.html");
        std::fs::write(dir.join("index.html"), "x").unwrap();
        std::fs::write(dir.join("assets/a.PNG"), "x").unwrap();
        check(&dir).unwrap();
        std::fs::write(dir.join("assets/run.exe"), "x").unwrap();
        assert!(check(&dir).unwrap_err().contains("assets/run.exe"));
        std::fs::remove_file(dir.join("assets/run.exe")).unwrap();
        let secret = root.join("rahasia");
        std::fs::create_dir_all(&secret).unwrap();
        #[cfg(windows)]
        assert!(crate::infra::shell::run(&root, "mklink /J composition\\lain rahasia", std::time::Duration::from_secs(10)).unwrap().code == Some(0));
        #[cfg(not(windows))]
        std::os::unix::fs::symlink(&secret, dir.join("lain")).unwrap();
        assert!(check(&dir).unwrap_err().contains("tautan"));
        std::fs::remove_dir_all(root).unwrap();
    }
}
