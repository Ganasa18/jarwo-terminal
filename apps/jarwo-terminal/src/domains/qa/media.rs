//! Read-only evidence for paired phones. A spectator never advances tester progress.
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::Mutex;

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};

use super::{playground, tool, vm};

pub(crate) fn screen(tester: &str, name: &str) -> Result<Value, String> {
    static CAPTURE: Mutex<()> = Mutex::new(());
    let bound = || tool::bound().iter().any(|(s, v)| s == tester && v == name);
    if tester.is_empty() || !vm::ours(name) || !bound() {
        return Err("Layar QA tidak aktif.".into());
    }
    let _guard = CAPTURE.try_lock().map_err(|_| "Layar QA sedang diambil.")?;
    let png = vm::capture(name)?;
    if !bound() || png.len() > 2 * 1024 * 1024 {
        return Err("Layar QA tidak tersedia.".into());
    }
    Ok(json!({"kind":"screen","offset":0,"size":png.len(),"data":STANDARD.encode(png)}))
}

pub(crate) fn video(root: &Path, file: &str, body: &Value) -> Result<Value, String> {
    let offset = body["offset"].as_u64().ok_or("Posisi wajib.")?;
    let (bytes, size) = chunk(root, file, offset)?;
    Ok(json!({"kind":"video","offset":offset,"size":size,"data":STANDARD.encode(bytes)}))
}

fn chunk(root: &Path, file: &str, offset: u64) -> Result<(Vec<u8>, u64), String> {
    let path = playground::recording_file(root, file)?;
    let canonical = |p: &Path| p.canonicalize().map_err(|e| e.to_string());
    if canonical(&path)?.parent() != Some(canonical(root)?.join(playground::RECORDINGS).as_path()) {
        return Err("Lokasi rekaman tidak sah.".into());
    }
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    if size > 128 * 1024 * 1024 {
        return Err("Rekaman melebihi 128 MB. Buka dari QA di PC.".into());
    }
    if offset >= size {
        return Err("Posisi rekaman tidak valid.".into());
    }
    let mut bytes = vec![0; (size - offset).min(384 * 1024) as usize];
    f.seek(SeekFrom::Start(offset))
        .and_then(|_| f.read_exact(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok((bytes, size))
}

#[test]
fn recording_chunks_match_phone_offsets() {
    let root = std::env::temp_dir().join(format!(
        "qa-media-{}",
        crate::domains::session::launch::new_id()
    ));
    let path = playground::recording_path(&root, "ISS-001");
    let file = path.file_name().unwrap().to_str().unwrap();
    let n = 384 * 1024;
    std::fs::write(&path, vec![7u8; n + 1]).unwrap();
    let first = video(&root, file, &json!({"offset":0})).unwrap();
    assert_eq!(
        STANDARD
            .decode(first["data"].as_str().unwrap())
            .unwrap()
            .len(),
        n
    );
    assert_eq!(
        video(&root, file, &json!({"offset":n})).unwrap(),
        json!({"kind":"video","size":n+1,"offset":n,"data":"Bw=="})
    );
    assert!(video(&root, file, &json!({"offset":n+1})).is_err());
    assert!(video(&root, "../other.mp4", &json!({"offset":0})).is_err());
    assert!(screen("unknown", &vm::name_for(&root, "test", "ISS-001")).is_err());
    std::fs::remove_dir_all(root).unwrap();
}
