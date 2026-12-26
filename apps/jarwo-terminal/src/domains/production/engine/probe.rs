//! What a file really holds, read by FFprobe: every frame is counted, a
//! length written in the header is not taken for true.

use std::path::Path;
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use serde_json::Value;

use super::process::{self, End};

#[derive(Debug, PartialEq)]
pub struct Probe {
    pub width: u32,
    pub height: u32,
    pub frames: u32,
    /// "30/1"
    pub rate: String,
    pub sound: bool,
}

pub fn probe(file: &Path) -> Result<Probe, String> {
    let ffprobe = crate::domains::agent::host::find_on_path("ffprobe").ok_or("FFprobe belum terpasang di PC ini.")?;
    let mut cmd = Command::new(ffprobe);
    cmd.args(["-v", "error", "-count_frames", "-show_entries", "stream=codec_type,width,height,r_frame_rate,nb_read_frames", "-of", "json"]).arg(file);
    let done = process::run(cmd, Duration::from_secs(600), &AtomicBool::new(false))?;
    if done.end != End::Code(0) {
        return Err(format!("Hasil render tidak bisa dibaca: {}", done.log.join(" ")));
    }
    parse(&done.out)
}

fn parse(text: &str) -> Result<Probe, String> {
    let v: Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    let streams = v["streams"].as_array().ok_or("Hasil render kosong.")?;
    let video = streams.iter().find(|s| s["codec_type"] == "video").ok_or("Hasil render tidak berisi gambar.")?;
    let number = |key: &str| video[key].as_u64().or_else(|| video[key].as_str()?.parse().ok()).and_then(|n| u32::try_from(n).ok()).unwrap_or(0);
    Ok(Probe {
        width: number("width"),
        height: number("height"),
        frames: number("nb_read_frames"),
        rate: video["r_frame_rate"].as_str().unwrap_or_default().into(),
        sound: streams.iter().any(|s| s["codec_type"] == "audio"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_come_from_the_count_and_a_file_without_a_picture_is_refused() {
        let p = parse(r#"{"streams":[{"codec_type":"audio","nb_read_frames":"9"},{"codec_type":"video","width":1280,"height":720,"r_frame_rate":"30/1","nb_read_frames":"120"}]}"#).unwrap();
        assert_eq!(p, Probe { width: 1280, height: 720, frames: 120, rate: "30/1".into(), sound: true });
        assert!(parse(r#"{"streams":[{"codec_type":"audio"}]}"#).is_err());
    }
}
