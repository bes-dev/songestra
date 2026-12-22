use crate::identity;
use anyhow::{Context, Result};
use std::{fs, path::PathBuf};
use uuid::Uuid;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Desktop,
    Web,
    Test,
}

impl Mode {
    pub fn from_args() -> Self {
        if std::env::args().any(|a| a == "--web") {
            Self::Web
        } else if std::env::args().any(|a| a == "--smoke-test") {
            Self::Test
        } else {
            Self::Desktop
        }
    }
    pub fn host(self) -> &'static str {
        match self {
            Self::Desktop => "127.0.0.1:3740",
            Self::Test => "127.0.0.1:3739",
            Self::Web => "127.0.0.1:3737",
        }
    }

    pub fn prepare(self) -> Result<Assets> {
        let local = std::path::absolute("static")?;
        let root = if self == Self::Web {
            local
        } else {
            let exe = std::env::current_exe()?;
            let dir = exe.parent().context("Missing executable directory")?;
            [
                dir.join("static"),
                dir.join("../Resources/static"),
                dir.join("../share").join(identity::PACKAGE).join("static"),
                local,
            ]
            .into_iter()
            .find(|p| p.join("index.html").is_file())
            .context("Missing Songestra resources")?
        };
        let data = match self {
            Self::Desktop => dirs::data_local_dir()
                .context("Missing application data directory")?
                .join(identity::NAME),
            Self::Test => std::path::absolute("target/desktop-test")?,
            Self::Web => std::env::current_dir()?,
        };
        fs::create_dir_all(data.join("data"))?;
        std::env::set_current_dir(data)?;
        Ok(Assets(root))
    }
}

#[derive(Clone)]
pub struct Assets(pub PathBuf);
impl Assets {
    pub fn video(&self, id: &str) -> Result<PathBuf> {
        let dir = if id == "demo" {
            self.0.join("demo")
        } else {
            PathBuf::from("data").join(Uuid::parse_str(id)?.to_string())
        };
        Ok(dir.join("video.mp4"))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn demo_and_recordings_resolve_from_their_own_roots() {
        let assets = Assets(PathBuf::from("public"));
        assert_eq!(
            assets.video("demo").unwrap(),
            assets.0.join("demo/video.mp4")
        );
        let id = Uuid::new_v4().to_string();
        assert_eq!(
            assets.video(&id).unwrap(),
            PathBuf::from("data").join(id).join("video.mp4")
        );
        assert!(assets.video("unknown").is_err());
    }
}
