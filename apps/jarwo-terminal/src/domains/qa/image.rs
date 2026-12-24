//! The QA desktop image: a small Linux desktop (Xvfb, fluxbox) with Chromium,
//! xdotool to drive it, x11vnc and noVNC for the live view, ffmpeg recording
//! the screen from the start, and the browser's DevTools port inside the VM
//! only (cdp.rs: the element the owner picks, the steps the owner records).
//! Built once, in the background, from the files below; nothing of the PC
//! goes into it. Changed files are a new tag, built when first needed.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use super::cdp::SCRIPT as CDP_SCRIPT;
use super::docker::{docker, text};
use super::page::{DESCRIBE, LIB, SCRIPT as PAGE_SCRIPT};

pub const IMAGE: &str = "jarwo/qa-desktop:6";
/// The image's name without its tag: every older tag of it is ours to remove.
const REPO: &str = "jarwo/qa-desktop";

const DOCKERFILE: &str = r#"FROM debian:bookworm-slim
LABEL jarwo.qa=1
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb x11vnc fluxbox novnc websockify chromium xdotool imagemagick ffmpeg procps python3 python3-websocket \
      libxkbcommon-x11-0 libxcursor1 libxi6 libxrandr2 libgl1 libegl1 libgl1-mesa-dri mesa-vulkan-drivers libgtk-3-0 libwebkit2gtk-4.1-0 libasound2 \
      fonts-noto-core fonts-noto-color-emoji ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN useradd -m -s /bin/sh qa
COPY start.sh /usr/local/bin/start.sh
COPY qa-cdp.py qa-page.py qa-page.js qa-describe.js /usr/local/bin/
COPY search.json /etc/chromium/policies/managed/jarwo-search.json
RUN chmod 755 /usr/local/bin/start.sh /usr/local/bin/qa-cdp.py /usr/local/bin/qa-page.py \
 && chmod 644 /etc/chromium/policies/managed/jarwo-search.json
USER qa
WORKDIR /home/qa
# The whole screen is the app: no window frame or taskbar over it, no wallpaper
# (there is no tool to set one, so fluxbox would leave an error window).
RUN mkdir -p /home/qa/.fluxbox \
 && printf 'session.screen0.toolbar.visible: false\nsession.screen0.defaultDeco: NONE\nsession.styleOverlay: /home/qa/.fluxbox/overlay\n' > /home/qa/.fluxbox/init \
 && printf 'background: none\n' > /home/qa/.fluxbox/overlay
ENV DISPLAY=:0
EXPOSE 6080
CMD ["/usr/local/bin/start.sh"]
"#;

/// Google as the browser's search: Debian's Chromium searches DuckDuckGo,
/// which some networks block (Indonesia among them), so a search typed in
/// the address bar looked like no internet at all.
const SEARCH_POLICY: &str = r#"{
  "DefaultSearchProviderEnabled": true,
  "DefaultSearchProviderName": "Google",
  "DefaultSearchProviderKeyword": "google.com",
  "DefaultSearchProviderSearchURL": "https://www.google.com/search?q={searchTerms}",
  "DefaultSearchProviderSuggestURL": "https://www.google.com/complete/search?client=chrome&q={searchTerms}"
}
"#;

/// The desktop, the live view (noVNC on 6080, the VNC server only inside),
/// the recording (fragmented MP4, playable even when stopped hard) and the
/// browser on the app, its DevTools port on 127.0.0.1 inside the VM (never published).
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
chromium --no-sandbox --test-type --no-first-run --no-default-browser-check --disable-dev-shm-usage --password-store=basic \
  --disable-features=Translate --start-maximized --window-position=0,0 --window-size="$W,$H" --user-data-dir=/home/qa/.chromium \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 --remote-allow-origins=http://127.0.0.1:9222 \
  "${START_URL:-about:blank}" >/dev/null 2>&1 &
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
        // Once per run of the app: what an update or a crash left behind.
        let _ = std::thread::Builder::new().name("qa-image-clean".into()).spawn(clean);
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
                clean();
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

/// Older tags of the image (`IMAGE` changes when its files do).
fn old_tags(listed: &str) -> Vec<String> {
    listed.lines().map(str::trim).filter(|t| t.starts_with(&format!("{REPO}:")) && *t != IMAGE && !t.ends_with(":<none>")).map(String::from).collect()
}

/// Frees what QA no longer uses, only what is ours: older tags of the image,
/// the untagged images a rebuild left (labelled jarwo.qa), and QA VMs that
/// stopped without being removed (the app closed under them). A tag still
/// used by a running VM stays; Docker refuses it.
fn clean() {
    if let Ok(listed) = text(&["images", REPO, "--format", "{{.Repository}}:{{.Tag}}"], 20) {
        for tag in old_tags(&listed) {
            match docker(&["rmi", &tag], 120) {
                Ok(_) => tracing::info!(%tag, "qa: old image removed"),
                Err(e) => tracing::debug!(%tag, %e, "qa: old image kept"),
            }
        }
    }
    let label = format!("label={}", super::vm::LABEL);
    let _ = docker(&["image", "prune", "-f", "--filter", &label], 120);
    let _ = docker(&["container", "prune", "-f", "--filter", &label], 60);
}

fn build_now() -> Result<(), String> {
    let dir = std::env::temp_dir().join("jarwo-qa-image");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // Unix line ends whatever the source checkout has.
    std::fs::write(dir.join("Dockerfile"), DOCKERFILE.replace('\r', "")).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("start.sh"), START.replace('\r', "")).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("qa-cdp.py"), CDP_SCRIPT.replace('\r', "")).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("qa-page.py"), PAGE_SCRIPT.replace('\r', "")).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("qa-page.js"), LIB.replace('\r', "")).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("qa-describe.js"), DESCRIBE.replace('\r', "")).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("search.json"), SEARCH_POLICY.replace('\r', "")).map_err(|e| e.to_string())?;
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
        // The browser's DevTools port answers inside the VM only, and is not exposed.
        assert!(START.contains("--remote-debugging-address=127.0.0.1") && !DOCKERFILE.contains("9222"));
        assert!(DOCKERFILE.contains("qa-cdp.py") && DOCKERFILE.contains("qa-page.py") && DOCKERFILE.contains("python3-websocket"));
    }

    #[test]
    fn the_browser_searches_google() {
        let policy: serde_json::Value = serde_json::from_str(SEARCH_POLICY).expect("the policy is JSON");
        assert_eq!(policy["DefaultSearchProviderEnabled"], true);
        assert!(policy["DefaultSearchProviderSearchURL"].as_str().unwrap().starts_with("https://www.google.com/search?q={searchTerms}"));
        assert!(DOCKERFILE.contains("COPY search.json /etc/chromium/policies/managed/"));
    }

    #[test]
    fn the_browser_fills_the_screen() {
        // No taskbar over the page, no warning bar or translate bubble over it.
        assert!(DOCKERFILE.contains("toolbar.visible: false") && DOCKERFILE.contains("background: none"));
        assert!(START.contains("--start-maximized") && START.contains("--test-type") && START.contains("--disable-features=Translate"));
    }

    #[test]
    fn only_older_tags_of_our_image_are_removed() {
        assert!(DOCKERFILE.contains(&format!("LABEL {}", crate::domains::qa::vm::LABEL)), "untagged rebuilds are found by the label");
        let listed = format!("{REPO}:1\n{IMAGE}\n{REPO}:<none>\n");
        assert_eq!(old_tags(&listed), vec![format!("{REPO}:1")]);
        assert!(old_tags("postgres:16\nartex:local\n").is_empty());
    }
}
