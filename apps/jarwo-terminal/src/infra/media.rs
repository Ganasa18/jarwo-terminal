//! Files on their way to the window: a video or picture in pieces, and a copy
//! in the owner's Downloads.

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD, Engine};

/// The longest file the window plays, and one piece of it before base64.
const MAX: u64 = 256 * 1024 * 1024;
const PIECE: u64 = 2 * 1024 * 1024;

/// The file's size and the piece at `offset`; None when it is too big to play here.
pub fn piece(path: &Path, offset: u64) -> Result<Option<(u64, String)>, String> {
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    if size > MAX {
        return Ok(None);
    }
    let mut bytes = Vec::new();
    f.seek(SeekFrom::Start(offset)).and_then(|_| f.take(PIECE).read_to_end(&mut bytes)).map_err(|e| e.to_string())?;
    Ok(Some((size, STANDARD.encode(bytes))))
}

/// A copy under a free name, shown in Explorer; where it went.
pub fn to_downloads(from: &Path, name: &str, extension: &str) -> Result<PathBuf, String> {
    let downloads = super::platform::home().ok_or("Folder Downloads tidak ditemukan.")?.join("Downloads");
    std::fs::create_dir_all(&downloads).map_err(|e| e.to_string())?;
    let target = free(&downloads, name, extension).ok_or("Folder Downloads penuh dengan nama ini.")?;
    std::fs::copy(from, &target).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let _ = std::process::Command::new("explorer.exe").arg(format!("/select,{}", target.display())).spawn();
    Ok(target)
}

fn free(dir: &Path, name: &str, extension: &str) -> Option<PathBuf> {
    (0..100).map(|n| dir.join(if n == 0 { format!("{name}.{extension}") } else { format!("{name}-{n}.{extension}") })).find(|p| !p.exists())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pieces_put_together_are_the_file_and_a_name_in_use_is_kept() {
        let dir = std::env::temp_dir().join(format!("jt-media-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.mp4");
        let whole: Vec<u8> = (0..PIECE + 10).map(|n| (n % 251) as u8).collect();
        std::fs::write(&file, &whole).unwrap();
        let mut got = Vec::new();
        while got.len() < whole.len() {
            let (size, data) = piece(&file, got.len() as u64).unwrap().unwrap();
            assert_eq!(size, whole.len() as u64);
            got.extend(STANDARD.decode(data).unwrap());
        }
        assert!(got == whole);
        assert_eq!(free(&dir, "a", "mp4"), Some(dir.join("a-1.mp4")));
        assert_eq!(free(&dir, "b", "mp4"), Some(dir.join("b.mp4")));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
