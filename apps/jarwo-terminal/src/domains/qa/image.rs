//! The QA desktop image: a small Linux desktop (Xvfb, fluxbox) with Chromium,
//! xdotool to drive it, x11vnc and noVNC for the live view, ffmpeg recording
//! the screen from the start. Built once, in the background, from the files
//! below; nothing of the PC goes into it.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use super::docker::{docker, text};

pub const IMAGE: &str = "jarwo/qa-desktop:1";

const DOCKERFILE: &str = r#"FROM debian:bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb x11vnc fluxbox novnc websockify chromium xdotool imagemagick ffmpeg procps \
      fonts-noto-core fonts-noto-color-emoji ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN useradd -m -s /bin/sh qa
COPY start.sh /usr/local/bin/start.sh
RUN chmod 755 /usr/local/bin/start.sh
USER qa
WORKDIR /home/qa
ENV DISPLAY=:0
EXPOSE 6080
CMD ["/usr/local/bin/start.sh"]
"#;

/// The desktop, the live view (noVNC on 6080, the VNC server only inside),
/// the recording (fragmented MP4, playable even when stopped hard) and the
/// browser on the app.
const START: &str = r#"#!/bin/sh
SCREEN="${SCREEN:-1280x800}"
Xvfb :0 -screen 0 "${SCREEN}x24" -nolisten tcp >/dev/null 2>&1 &
for i in 1 2 3 4 5 6 7 8 9 10; do xdpyinfo >/dev/null 2>&1 && break; xdotool getdisplaygeometry >/dev/null 2>&1 && break; sleep 0.3; done
fluxbox >/dev/null 2>&1 &
x11vnc -display :0 -forever -shared -nopw -localhost -quiet -rfbport 5900 >/dev/null 2>&1 &
websockify --web /usr/share/novnc 6080 localhost:5900 >/dev/null 2>&1 &
mkdir -p /home/qa/rec
ffmpeg -loglevel error -f x11grab -video_size "$SCREEN" -framerate 8 -i :0 -c:v libx264 -preset ultrafast -crf 30 -pix_fmt yuv420p -movflags +frag_keyframe+empty_moov /home/qa/rec/run.mp4 >/dev/null 2>&1 &
W="${SCREEN%x*}"; H="${SCREEN#*x}"
chromium --no-sandbox --no-first-run --no-default-browser-check --disable-dev-shm-usage --password-store=basic \
  --window-position=0,0 --window-size="$W,$H" --user-data-dir=/home/qa/.chromium "${START_URL:-about:blank}" >/dev/null 2>&1 &
wait
"#;

enum Build {
    Idle,
    Running(Instant),
    Failed(String, Instant),
}

static BUILD: Mutex<Build> = Mutex::new(Build::Idle);
static PRESENT: Mutex<bool> = Mutex::new(false);

/// How long a failed build waits before it is tried again.
const RETRY: Duration = Duration::from_secs(120);

/// Ok when the image is there; otherwise starts building it (once) and says why QA waits.
pub fn ensure() -> Result<(), String> {
    if *PRESENT.lock().unwrap() {
        return Ok(());
    }
    if docker(&["image", "inspect", IMAGE, "--format", "{{.Id}}"], 20).is_ok() {
        *PRESENT.lock().unwrap() = true;
        return Ok(());
    }
    let mut build = BUILD.lock().unwrap();
    match &*build {
        Build::Running(since) => return Err(format!("Menyiapkan image QA ({} menit; unduhan pertama beberapa menit)…", since.elapsed().as_secs() / 60)),
        Build::Failed(e, at) if at.elapsed() < RETRY => return Err(format!("Image QA gagal dibuat: {e}")),
        _ => {}
    }
    *build = Build::Running(Instant::now());
    drop(build);
    let _ = std::thread::Builder::new().name("qa-image".into()).spawn(|| {
        let result = build_now();
        *BUILD.lock().unwrap() = match result {
            Ok(()) => {
                *PRESENT.lock().unwrap() = true;
                Build::Idle
            }
            Err(e) => {
                tracing::warn!(%e, "qa image build");
                Build::Failed(e, Instant::now())
            }
        };
    });
    Err("Menyiapkan image QA (unduhan pertama beberapa menit)…".into())
}

/// The build state for the QA page: "ada", "dibuat", or the failure.
pub fn state() -> String {
    if *PRESENT.lock().unwrap() {
        return "ada".into();
    }
    match &*BUILD.lock().unwrap() {
        Build::Running(_) => "dibuat".into(),
        Build::Failed(e, _) => e.clone(),
        Build::Idle => "belum".into(),
    }
}

fn build_now() -> Result<(), String> {
    let dir = std::env::temp_dir().join("jarwo-qa-image");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // Unix line ends whatever the source checkout has.
    std::fs::write(dir.join("Dockerfile"), DOCKERFILE.replace('\r', "")).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("start.sh"), START.replace('\r', "")).map_err(|e| e.to_string())?;
    let path = dir.to_string_lossy().to_string();
    text(&["build", "--pull", "-t", IMAGE, &path], 45 * 60).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_image_runs_as_its_own_user_and_shows_only_the_live_view() {
        assert!(DOCKERFILE.contains("USER qa"));
        assert!(DOCKERFILE.contains("EXPOSE 6080") && !DOCKERFILE.contains("EXPOSE 5900"));
        // The VNC server listens inside the VM only; noVNC is what is published.
        assert!(START.contains("-localhost") && START.contains("websockify"));
        assert!(START.contains("x11grab") && START.contains("frag_keyframe"));
    }
}
