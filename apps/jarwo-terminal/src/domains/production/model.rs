//! What a production is, and which state may follow which. Time is counted in
//! frames everywhere; seconds are only how people and HyperFrames write it.

use serde::{Deserialize, Serialize};

pub const RATES: [u32; 5] = [24, 25, 30, 50, 60];
/// The sizes a video is made in, by the name the owner knows.
pub const SIZES: [(&str, u32, u32); 4] = [("16:9", 1920, 1080), ("9:16", 1080, 1920), ("4:5", 1080, 1350), ("1:1", 1080, 1080)];
/// Ten minutes: a longer one is a film, which is a later blueprint.
pub const MAX_SECONDS: u32 = 600;
pub const MAX_SCENES: usize = 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// Asked for, no plan yet.
    Draft,
    /// The storyboard waits for the owner.
    Waiting,
    /// An agent writes the composition.
    Building,
    Rendering,
    /// The last final render passed its checks.
    Ready,
    /// The last render did not work; `problem` says why.
    Failed,
    Stopped,
}

impl State {
    pub fn may_become(self, next: State) -> bool {
        use State::*;
        match self {
            Draft => matches!(next, Waiting | Building | Stopped),
            // Planned anew while it waits, approved, or dropped.
            Waiting => matches!(next, Waiting | Building | Stopped),
            Building => matches!(next, Waiting | Building | Rendering | Stopped),
            // A preview goes back to building, a final one is ready.
            Rendering => matches!(next, Building | Ready | Failed | Stopped),
            Ready | Failed | Stopped => matches!(next, Waiting | Building | Rendering),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Scene {
    pub name: String,
    /// What is seen and heard, for the storyboard.
    #[serde(default)]
    pub about: String,
    /// First frame, and how many.
    pub from: u32,
    pub frames: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Version {
    pub n: u32,
    /// A small quick one to look at, or the real size.
    pub draft: bool,
    /// Beside production.json.
    pub file: String,
    pub width: u32,
    pub height: u32,
    pub frames: u32,
    pub sound: bool,
    pub bytes: u64,
    pub sha256: String,
    pub at: u64,
    /// How long the render took.
    pub took_ms: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Production {
    pub id: String,
    pub title: String,
    /// The owner's own words.
    pub ask: String,
    /// The chat session it belongs to: no other session changes it.
    pub session: String,
    pub state: State,
    pub size: String,
    pub fps: u32,
    #[serde(default)]
    pub scenes: Vec<Scene>,
    #[serde(default)]
    pub versions: Vec<Version>,
    /// Why it failed or stopped, for the owner.
    #[serde(default)]
    pub problem: String,
    pub created: u64,
    pub updated: u64,
}

impl Production {
    pub fn pixels(&self) -> (u32, u32) {
        SIZES.iter().find(|(name, ..)| *name == self.size).map_or((1920, 1080), |(_, w, h)| (*w, *h))
    }

    pub fn frames(&self) -> u32 {
        self.scenes.iter().map(|s| s.frames).sum()
    }

    pub fn seconds(&self, frames: u32) -> f64 {
        f64::from(frames) / f64::from(self.fps)
    }

    pub fn go(&mut self, next: State) -> Result<(), String> {
        if !self.state.may_become(next) {
            return Err(format!("Produksi ini sedang {}, jadi belum bisa {}.", word(self.state), word(next)));
        }
        self.state = next;
        self.problem.clear();
        Ok(())
    }

    /// The scenes in order, each given in seconds, laid end to end in whole frames.
    pub fn plan(&mut self, scenes: &[(String, String, f64)]) -> Result<(), String> {
        if scenes.is_empty() || scenes.len() > MAX_SCENES {
            return Err(format!("Rencana berisi 1 sampai {MAX_SCENES} adegan."));
        }
        let (mut at, mut out) = (0, Vec::new());
        for (name, about, seconds) in scenes {
            if name.trim().is_empty() {
                return Err("Setiap adegan butuh nama.".into());
            }
            if !seconds.is_finite() || *seconds <= 0.0 || *seconds > f64::from(MAX_SECONDS) {
                return Err(format!("Lama adegan \"{name}\" tidak sah."));
            }
            let frames = (seconds * f64::from(self.fps)).round().max(1.0) as u32;
            out.push(Scene { name: name.trim().into(), about: about.trim().into(), from: at, frames });
            at += frames;
        }
        if at > MAX_SECONDS * self.fps {
            return Err(format!("Video paling lama {} menit.", MAX_SECONDS / 60));
        }
        self.scenes = out;
        Ok(())
    }
}

/// The state in the owner's words.
pub fn word(state: State) -> &'static str {
    match state {
        State::Draft => "disiapkan",
        State::Waiting => "menunggu persetujuan",
        State::Building => "dikerjakan",
        State::Rendering => "dirender",
        State::Ready => "siap",
        State::Failed => "gagal",
        State::Stopped => "dihentikan",
    }
}

#[cfg(test)]
pub(super) fn sample(id: &str) -> Production {
    Production {
        id: id.into(), title: "Iklan uji".into(), ask: "Buat iklan".into(), session: "t1".into(), state: State::Draft, size: "16:9".into(), fps: 30,
        scenes: Vec::new(), versions: Vec::new(), problem: String::new(), created: 1, updated: 1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scenes_lie_end_to_end_in_whole_frames() {
        let mut p = sample("p1");
        p.plan(&[("Pembuka".into(), String::new(), 1.51), ("Isi".into(), String::new(), 2.0), ("Kilat".into(), String::new(), 0.001)]).unwrap();
        assert_eq!(p.scenes.iter().map(|s| (s.from, s.frames)).collect::<Vec<_>>(), [(0, 45), (45, 60), (105, 1)]);
        assert_eq!(p.frames(), 106);
        for bad in [f64::NAN, 0.0, -1.0, 601.0] {
            assert!(p.plan(&[("x".into(), String::new(), bad)]).is_err(), "{bad}");
        }
        assert!(p.plan(&[]).is_err());
        assert_eq!(p.frames(), 106, "a refused plan changes nothing");
    }

    #[test]
    fn a_state_only_follows_the_ones_before_it() {
        let mut p = sample("p1");
        assert!(p.go(State::Rendering).is_err() && p.go(State::Ready).is_err());
        assert_eq!(p.state, State::Draft);
        for next in [State::Waiting, State::Building, State::Rendering, State::Ready, State::Building, State::Rendering, State::Failed, State::Rendering, State::Stopped, State::Building] {
            p.go(next).unwrap();
        }
        assert!(p.go(State::Ready).is_err(), "ready only comes from a render");
    }
}
