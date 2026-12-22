use anyhow::{Context, Result, ensure};
use axum::{body::Bytes, http::HeaderMap};
use serde_json::Value;
use std::path::Path;
use tokio::fs;

// Length-delimited JSON, local GP snapshot, then the original video bytes.
pub struct Take {
    reference: Bytes,
    score: Bytes,
    media: Bytes,
    title: String,
}
impl Take {
    pub fn parse(headers: &HeaderMap, body: Bytes) -> Result<Self> {
        let length = |name: &str| -> Result<usize> {
            let n = headers
                .get(name)
                .context("missing size")?
                .to_str()?
                .parse()?;
            ensure!((1..=8_000_000).contains(&n), "invalid size");
            Ok(n)
        };
        let r = length("x-reference-bytes")?;
        let g = length("x-score-bytes")?;
        ensure!(r + g < body.len(), "incomplete take");
        let reference = body.slice(..r);
        let score = body.slice(r..r + g);
        ensure!(score.starts_with(b"PK"), "invalid GP snapshot");
        let data: Value = serde_json::from_slice(&reference)?;
        let title = data["title"].as_str().context("missing title")?;
        let part = data["track"].as_str().context("missing part")?;
        ensure!(
            data["bars"]
                .as_array()
                .is_some_and(|bars| !bars.is_empty() && bars.len() <= 5000),
            "invalid practice range"
        );
        ensure!(
            data["speed"]
                .as_f64()
                .is_some_and(|v| (0.1..=4.0).contains(&v)),
            "invalid playback speed"
        );
        Ok(Self {
            reference,
            score,
            media: body.slice(r + g..),
            title: format!("{} · {}", title, part),
        })
    }
    pub async fn save(self, dir: &Path) -> Result<()> {
        fs::write(dir.join("reference.json"), self.reference).await?;
        fs::write(dir.join("song.gp"), self.score).await?;
        fs::write(dir.join("title"), self.title).await?;
        fs::write(dir.join("input"), self.media).await?;
        Ok(())
    }
}

// Both the take and its lesson can be deleted independently.
pub async fn link_take(source: &Path, dir: &Path) -> Result<()> {
    ensure!(
        fs::read_to_string(source.join("mode")).await? == "take",
        "not a practice recording"
    );
    let state: Value = serde_json::from_slice(&fs::read(source.join("status.json")).await?)?;
    ensure!(state["stage"] == "ready", "recording is not ready");
    for name in ["reference.json", "song.gp", "video.mp4"] {
        if fs::hard_link(source.join(name), dir.join(name))
            .await
            .is_err()
        {
            fs::copy(source.join(name), dir.join(name)).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn separate_score_and_recording() {
        let reference = br#"{"title":"Test","track":"Guitar","speed":0.75,"bars":[{"number":3}]}"#;
        let mut h = HeaderMap::new();
        h.insert("x-reference-bytes", reference.len().into());
        h.insert("x-score-bytes", 4.into());
        let bytes = Bytes::from([reference.as_slice(), b"PK00", b"clip"].concat());
        let t = Take::parse(&h, bytes.clone()).unwrap();
        assert_eq!(t.reference.as_ref(), reference);
        assert_eq!(t.score.as_ref(), b"PK00");
        assert_eq!(t.media.as_ref(), b"clip");
        h.insert("x-score-bytes", 8.into());
        assert!(Take::parse(&h, bytes).is_err());
    }
}
