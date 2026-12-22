use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    #[default]
    Fretted,
    Drums,
    Pitched,
}
#[derive(Deserialize)]
struct TechniqueGroup<'a> {
    scope: &'a str,
    key: &'a str,
    #[serde(borrow)]
    choices: Vec<(
        &'a str,
        &'a str,
        serde::de::IgnoredAny,
        serde::de::IgnoredAny,
    )>,
}
static TECHNIQUES: std::sync::LazyLock<Vec<TechniqueGroup<'static>>> =
    std::sync::LazyLock::new(|| {
        serde_json::from_str(include_str!("../static/effects.json"))
            .expect("invalid bundled techniques")
    });
pub fn effect(id: &str) -> Option<(&'static str, &'static str, &'static str)> {
    TECHNIQUES.iter().find_map(|g| {
        g.choices
            .iter()
            .find(|choice| choice.0 == id)
            .map(|choice| (g.scope, g.key, choice.1))
    })
}
pub fn technique_prompt() -> String {
    let mut table = String::new();
    for g in TECHNIQUES.iter() {
        for (id, label, _, _) in &g.choices {
            table.push_str(&format!("{}\t{}\t{id}\t{label}\n", g.scope, g.key));
        }
    }
    table
}
#[derive(Deserialize, Serialize)]
pub struct Score {
    #[serde(
        default,
        rename = "sourceSummary",
        skip_serializing_if = "Option::is_none"
    )]
    pub source_summary: Option<String>,
    pub title: String,
    pub artist: String,
    pub bpm: u16,
    pub meter: u8,
    pub capo: u8,
    pub tuning: Vec<String>,
    #[serde(default)]
    pub kind: Kind,
    #[serde(default, rename = "harpKey", skip_serializing_if = "Option::is_none")]
    pub harp_key: Option<u8>,
    #[serde(
        default,
        rename = "harpDurations",
        skip_serializing_if = "std::ops::Not::not"
    )]
    pub harp_durations: bool,
    pub bars: Vec<Bar>,
    #[serde(default = "default_name")]
    pub name: String,
    #[serde(default = "default_program")]
    pub program: u8,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tracks: Vec<Part>,
}
#[derive(Deserialize, Serialize)]
pub struct Part {
    pub name: String,
    pub program: u8,
    pub tuning: Vec<String>,
    #[serde(default)]
    pub kind: Kind,
    pub capo: u8,
    #[serde(default, rename = "harpKey", skip_serializing_if = "Option::is_none")]
    pub harp_key: Option<u8>,
    #[serde(
        default,
        rename = "harpDurations",
        skip_serializing_if = "std::ops::Not::not"
    )]
    pub harp_durations: bool,
    pub bars: Vec<Bar>,
}
fn default_name() -> String {
    "Guitar".into()
}
fn default_program() -> u8 {
    25
}
#[derive(Deserialize, Serialize)]
pub struct Bar {
    pub ms: u64,
    pub chord: String,
    pub slots: Vec<String>,
    #[serde(default)]
    pub uncertain: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fx: Vec<(usize, usize, String)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub harp: Vec<(usize, usize, String)>,
}
impl Score {
    pub fn validate(&self, end: u64) -> Result<()> {
        ensure!(
            (20..=320).contains(&self.bpm) && (2..=7).contains(&self.meter) && self.capo <= 12,
            "tempo/meter/capo"
        );
        ensure!(
            !self.title.trim().is_empty() && self.title.len() < 300 && self.artist.len() < 300,
            "title"
        );
        ensure!(
            self.source_summary.as_ref().is_none_or(|s| s.len() <= 3000),
            "Shorten the source summary"
        );
        ensure!(self.tracks.len() < 16, "Too many parts");
        validate_harp_metadata(self.kind, self.program, self.harp_key, self.harp_durations)?;
        validate_part(
            self.kind,
            &self.name,
            self.program,
            &self.tuning,
            &self.bars,
            self.meter,
            end,
        )?;
        for part in &self.tracks {
            ensure!(
                part.capo <= 12
                    && part.bars.len() == self.bars.len()
                    && part.bars.iter().zip(&self.bars).all(|(a, b)| a.ms == b.ms),
                "All parts must share bar timestamps"
            );
            validate_harp_metadata(part.kind, part.program, part.harp_key, part.harp_durations)?;
            validate_part(
                part.kind,
                &part.name,
                part.program,
                &part.tuning,
                &part.bars,
                self.meter,
                end,
            )?;
        }
        Ok(())
    }
}
fn validate_harp_metadata(kind: Kind, program: u8, key: Option<u8>, durations: bool) -> Result<()> {
    ensure!(
        !(key.is_some() || durations) || kind == Kind::Pitched && program == 22,
        "Harmonica metadata requires a harmonica part"
    );
    ensure!(
        key.is_none_or(|key| (43..=71).contains(&key)),
        "harpKey must be the MIDI pitch of hole 1 blow on a harmonica"
    );
    Ok(())
}

fn harp_token(code: &str) -> bool {
    let [b'+' | b'-', hole @ b'1'..=b'9', tail @ ..] = code.as_bytes() else {
        return false;
    };
    let tail = match (hole, tail) {
        (b'1', [b'0', rest @ ..]) => rest,
        _ => tail,
    };
    matches!(tail, b"" | b"'" | b"''" | b"'''" | b"o")
}

fn validate_part(
    kind: Kind,
    name: &str,
    program: u8,
    tuning: &[String],
    bars: &[Bar],
    meter: u8,
    end: u64,
) -> Result<()> {
    ensure!(
        !name.trim().is_empty() && name.len() < 120 && program < 128,
        "Invalid instrument"
    );
    ensure!(
        (4..=8).contains(&tuning.len())
            && tuning.iter().all(|n| if kind != Kind::Fretted {
                !n.is_empty() && n.len() <= 10
            } else {
                matches!(
                    n.as_bytes(),
                    [b'A'..=b'G', b'0'..=b'6'] | [b'A'..=b'G', b'#' | b'b', b'0'..=b'6']
                )
            }),
        "tuning"
    );
    ensure!(!bars.is_empty() && bars.len() <= 1500, "bar count");
    let mut prev = None;
    let mut notes = 0;
    let mut previous_slot = [None; 9];
    for b in bars {
        ensure!(
            b.ms < end && prev.is_none_or(|t| b.ms > t),
            "invalid bar time {}",
            b.ms
        );
        prev = Some(b.ms);
        ensure!(
            b.chord.len() < 60
                && [1, 2, 3, 4, 6, 8].contains(&(b.slots.len() / meter as usize))
                && b.slots.len().is_multiple_of(meter as usize),
            "bad subdivision"
        );
        let mut seen = std::collections::HashSet::new();
        for (index, lane, id) in &b.fx {
            let (scope, key, _) =
                effect(id).ok_or_else(|| anyhow::anyhow!("unknown technique {id}"))?;
            ensure!(
                *index < b.slots.len()
                    && (*lane == 0) == (scope == "beat")
                    && seen.insert((*index, *lane, key)),
                "Invalid or duplicate technique {id}"
            );
            if *lane > 0 {
                ensure!(
                    b.slots[*index]
                        .split_whitespace()
                        .any(|pair| pair.starts_with(&format!("{lane}:"))),
                    "Missing target for {id}"
                );
            }
            if kind != Kind::Fretted {
                ensure!(
                    scope != "guitar"
                        && (scope != "beat" || matches!(key, "dynamics" | "crescendo" | "fade"))
                        && !(kind == Kind::Drums && key == "vibrato"),
                    "Unsupported technique {id}"
                );
            }
            if matches!(id.as_str(), "finger" | "thumb" | "chuck") {
                notes += 1
            }
        }
        let mut harp_targets = std::collections::HashSet::new();
        for (index, lane, code) in &b.harp {
            ensure!(
                kind == Kind::Pitched
                    && program == 22
                    && harp_token(code)
                    && *lane > 0
                    && b.slots.get(*index).is_some_and(|slot| {
                        slot.split_whitespace()
                            .any(|pair| pair.starts_with(&format!("{lane}:")))
                    })
                    && harp_targets.insert((*index, *lane)),
                "Invalid or duplicate harmonica tab {code}"
            );
        }
        for slot in &b.slots {
            let mut midi = std::collections::HashSet::new();
            let mut used = [None; 9];
            for pair in slot.split_whitespace() {
                let (s, f) = pair
                    .split_once(':')
                    .ok_or_else(|| anyhow::anyhow!("bad note"))?;
                let s: usize = s.parse()?;
                let tied = f.ends_with('~');
                let n = f.strip_suffix('~').unwrap_or(f).parse::<u8>()?;
                let valid = match kind {
                    Kind::Fretted => n <= 24,
                    Kind::Drums => (35..=81).contains(&n) && midi.insert(n),
                    Kind::Pitched => (12..=119).contains(&n) && midi.insert(n),
                };
                ensure!(
                    (1..=tuning.len()).contains(&s)
                        && used[s].is_none()
                        && valid
                        && (!tied
                            || kind == Kind::Pitched
                                && program == 22
                                && previous_slot[s] == Some(n)),
                    "bad string/fret"
                );
                used[s] = Some(n);
                notes += 1;
            }
            previous_slot = used;
        }
    }
    ensure!(notes > 0, "empty score");
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn check_demo() {
        let mut s: Score = serde_json::from_str(include_str!("../static/demo/score.json")).unwrap();
        s.validate(48000).unwrap();
        s.bars[1].ms = 0;
        assert!(s.validate(48000).is_err());
        s.bars[1].ms = 3000;
        s.bars[0].slots[0] = "6:0 6:2".into();
        assert!(s.validate(48000).is_err());
    }
}

#[derive(Deserialize, Serialize)]
pub struct Review {
    pub title: String,
    summary: String,
    strengths: Vec<String>,
    moments: Vec<Moment>,
    practice: Vec<String>,
}
#[derive(Deserialize, Serialize)]
struct Moment {
    ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    bar: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    cause: Option<Cause>,
    observation: String,
    exercise: String,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Cause {
    Performance,
    Score,
    Unclear,
}
impl Review {
    pub fn validate(&self, end: u64) -> Result<()> {
        ensure!(
            !self.title.trim().is_empty()
                && !self.summary.trim().is_empty()
                && !self.practice.is_empty()
                && !self.moments.is_empty()
                && self
                    .moments
                    .iter()
                    .all(|m| m.ms < end && !m.observation.is_empty() && !m.exercise.is_empty()),
            "Missing feedback or invalid timestamp"
        );
        Ok(())
    }
}

#[test]
fn validate_parts() {
    let mut value: serde_json::Value =
        serde_json::from_str(include_str!("../static/demo/score.json")).unwrap();
    let mut bars = value["bars"].clone();
    for b in bars.as_array_mut().unwrap() {
        b["slots"] = serde_json::json!(["4:0", "", "", ""])
    }
    value["tracks"] = serde_json::json!([{"name":"Bass","program":33,"tuning":["G2","D2","A1","E1"],"capo":0,"bars":bars}]);
    let mut song: Score = serde_json::from_value(value).unwrap();
    song.validate(48000).unwrap();
    song.tracks[0].bars[1].ms += 1;
    assert!(song.validate(48000).is_err());
    song.tracks[0].bars[1].ms -= 1;
    song.tracks[0].bars[1].slots[0] = "5:0".to_string();
    assert!(song.validate(48000).is_err());
    song.tracks[0].tuning.push("B0".to_owned());
    song.validate(48000).unwrap();
}
#[test]
fn review_times() {
    let v = serde_json::json!({"title":"Lesson","summary":"Practice","moments":[{"ms":3000,"observation":"Late","exercise":"Count"}],"practice":["Repeat"],"strengths":[]});
    let r: Review = serde_json::from_value(v).unwrap();
    r.validate(3001).unwrap();
    assert!(r.validate(3000).is_err());
}

#[test]
fn reject_invalid_technique_targets() {
    let mut s: Score =
        serde_json::from_str(include_str!("../static/demo/techniques.json")).unwrap();
    s.validate(12000).unwrap();
    s.tracks[1].bars[0].fx.push((0, 6, "vib".into()));
    assert!(s.validate(12000).is_err());
    s.tracks[1].bars[0].fx.pop();
    s.bars[0].fx.push((0, 5, "full".into()));
    assert!(s.validate(12000).is_err());
}

#[test]
fn validate_harmonica_tab() {
    let source = serde_json::json!({
        "title":"Harp study","artist":"","bpm":96,"meter":4,"capo":0,
        "tuning":["1","2","3","4"],"kind":"pitched","program":22,"harpKey":60,
        "bars":[{"ms":0,"chord":"","slots":["1:69","1:82","1:85",""],
                 "harp":[[0,1,"-3''"],[1,1,"+6o"],[2,1,"-7o"]]}]
    });
    let mut score: Score = serde_json::from_value(source).unwrap();
    score.validate(4000).unwrap();
    score.bars[0].harp.push((3, 1, "+4".into()));
    assert!(score.validate(4000).is_err());
    score.bars[0].harp.pop();
    score.bars[0].slots[3] = "1:85~".into();
    score.validate(4000).unwrap();
    score.bars[0].slots[3] = "1:84~".into();
    assert!(score.validate(4000).is_err());
    score.bars[0].slots[3].clear();
    score.bars[0].harp[1].2 = "+11o".into();
    assert!(score.validate(4000).is_err());
    score.bars[0].harp[1].2 = "+6o".into();
    score.program = 0;
    assert!(score.validate(4000).is_err());
}
