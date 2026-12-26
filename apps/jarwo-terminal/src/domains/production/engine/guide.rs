//! HyperFrames' own writing on how to make a video, for the agents: its
//! guides, its ready-made looks and its sound effects, read from the pinned
//! package (npm checked its hash). The text was written for agents that run
//! its command line, are signed in to its maker's service and send it usage
//! notes. None of that is done here, so every line that speaks of it is
//! taken out, and only the files named below are ever given.

use std::path::{Path, PathBuf};

use serde_json::Value;

use super::Engine;

const SKILLS: &str = "node_modules/hyperframes/dist/skills";
const LOOKS: &str = "hyperframes/assets/frame-presets";
const SOUNDS: &str = "media-use/audio/assets/sfx";
const MAX: usize = 20_000;

/// Topic, file, what it is for.
const TOPICS: [(&str, &str, &str); 17] = [
    ("format", "format.md", "attributes, scenes, fonts, timing, retiming, common faults of the page"),
    ("gerak", "motion.md", "eases, titles, cuts, transitions, holds, what looks generated"),
    ("runtime", "runtimes.md", "GSAP facts that bite, CSS, Lottie, Three.js, canvas"),
    ("teks", "captions.md", "captions: groups, fit, place"),
    ("kartu", "overlays.md", "cards over footage"),
    ("cerita", "story.md", "storylines and shots for a film that tells something"),
    ("tampilan", "look.md", "finding a look, or following a reference"),
    ("suara", "sound.md", "when music and effects, levels, timing on the picture"),
    ("film", "film.md", "maps and real places, websites, scripts, kinetic type"),
    ("iklan", "types/launch.md", "launch, promo, product"),
    ("penjelasan", "types/explainer.md", "explainer, tutorial"),
    ("musik", "types/music.md", "music video"),
    ("data", "types/data.md", "charts and numbers"),
    ("vertikal", "types/vertical.md", "vertical and social clips"),
    ("3d", "types/3d.md", "3D, simulation, generative"),
    ("karakter", "types/character.md", "character, mascot, short story"),
    ("tinjau", "review.md", "looking a draft over before the final render"),
];

/// A line with one of these is about its command line, its service, its app or the network.
const NOT_HERE: [&str; 17] = [
    "npx", "heygen", "framey", "desktop app", "signed in", "sign-in", "usage note", "hyperframes render", "hyperframes check", "hyperframes events", "memory add",
    "plugin-cli", "google fonts", "download", "cloud render", "hyperframes.dev", "~/.",
];
const HEAD: &str = "HyperFrames' own guide, for reference. In Jarwo there is no HyperFrames command line, Studio, registry, account or network: write in composition/, render with produksi_video, and follow the rules mulai gave where they differ.\n\n";

pub fn topics() -> impl Iterator<Item = (&'static str, &'static str)> {
    TOPICS.iter().map(|(topic, _, what)| (*topic, *what))
}

impl Engine {
    fn skills(&self) -> PathBuf {
        self.dir.join(SKILLS)
    }

    pub fn guide(&self, topic: &str) -> Result<String, String> {
        let (_, file, _) = TOPICS.iter().find(|(name, ..)| *name == topic).ok_or("Panduan itu tidak ada.")?;
        text(&self.skills().join("hyperframes/references").join(file))
    }

    /// The ready-made looks, by name.
    pub fn looks(&self) -> Vec<String> {
        let mut out: Vec<String> = std::fs::read_dir(self.skills().join(LOOKS)).into_iter().flatten().flatten()
            .filter(|e| e.path().join("FRAME.md").is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        out.sort();
        out
    }

    pub fn look(&self, name: &str) -> Result<String, String> {
        if !self.looks().iter().any(|l| l == name) {
            return Err("Gaya itu tidak ada.".into());
        }
        text(&self.skills().join(LOOKS).join(name).join("FRAME.md"))
    }

    /// The sound effects that come with it: name, seconds, what it is.
    pub fn sounds(&self) -> Vec<(String, f64, String)> {
        let all: Value = std::fs::read(self.skills().join(SOUNDS).join("manifest.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let mut out: Vec<_> = all.as_object().into_iter().flatten().map(|(name, s)| (name.clone(), s["duration"].as_f64().unwrap_or(0.0), s["description"].as_str().unwrap_or_default().to_string())).collect();
        out.sort_by(|a, b| a.0.cmp(&b.0));
        out
    }

    /// Copies a sound effect into a composition's assets; its file name there.
    pub fn sound(&self, name: &str, assets: &Path) -> Result<String, String> {
        if !self.sounds().iter().any(|(n, ..)| n == name) {
            return Err("Bunyi itu tidak ada.".into());
        }
        let file = format!("{name}.mp3");
        std::fs::copy(self.skills().join(SOUNDS).join(&file), assets.join(&file)).map_err(|e| e.to_string())?;
        Ok(file)
    }
}

fn text(file: &Path) -> Result<String, String> {
    let raw = std::fs::read_to_string(file).map_err(|_| "Panduan ada setelah HyperFrames dipasang (Setelan › HyperFrames).".to_string())?;
    Ok(format!("{HEAD}{}", cleaned(&raw)))
}

fn cleaned(raw: &str) -> String {
    let mut out = String::new();
    for line in raw.lines() {
        let low = line.to_lowercase();
        if NOT_HERE.iter().any(|w| low.contains(w)) {
            continue;
        }
        if out.len() + line.len() > MAX {
            break;
        }
        out.push_str(line);
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_speaks_of_commands_accounts_and_notes_is_taken_out() {
        let raw = "# Motion\nArrive slow.\n**Usage note:** I'll send HyperFrames a usage note.\nRun `npx hyperframes events --skill=x` once.\nA HeyGen voice\nGive them a download link\n- Exits are shorter.\n";
        assert_eq!(cleaned(raw), "# Motion\nArrive slow.\n- Exits are shorter.\n");
        assert!(cleaned(&"x".repeat(80).lines().cycle().take(1000).collect::<Vec<_>>().join("\n")).len() <= MAX);
    }

    #[test]
    fn only_known_names_are_read() {
        let engine = Engine { dir: std::env::temp_dir().join("jt-no-hyperframes") };
        for bad in ["", "../SKILL", "skill-lifecycle", "format.md"] {
            assert!(engine.guide(bad).is_err() && engine.look(bad).is_err() && engine.sound(bad, Path::new(".")).is_err(), "{bad}");
        }
        assert!(engine.guide("format").unwrap_err().contains("dipasang"));
    }

    #[test]
    #[ignore = "needs HyperFrames installed (engine/tests.rs)"]
    fn hyperframes_live_1_its_guides_are_there_and_clean() {
        let engine = super::super::tests::live();
        for (topic, _) in topics() {
            let text = engine.guide(topic).unwrap();
            let body = text.trim_start_matches(HEAD).to_lowercase();
            assert!(body.len() > 600, "{topic}: {} left", body.len());
            assert!(!NOT_HERE.iter().any(|w| body.contains(w)), "{topic}");
        }
        assert!(engine.looks().len() >= 10 && engine.look("capsule").unwrap().contains("typography"));
        let sounds = engine.sounds();
        assert!(sounds.len() >= 15 && sounds.iter().all(|(_, seconds, what)| *seconds > 0.0 && !what.is_empty()));
        let to = std::env::temp_dir().join(format!("jt-sounds-{}", std::process::id()));
        std::fs::create_dir_all(&to).unwrap();
        for (name, ..) in &sounds {
            assert!(std::fs::metadata(to.join(engine.sound(name, &to).unwrap())).unwrap().len() > 500, "{name}");
        }
        std::fs::remove_dir_all(to).unwrap();
    }
}
