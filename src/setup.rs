use axum::Json;
use serde_json::{Value, json};
use std::time::Duration;
use std::{
    fs,
    path::{Path, PathBuf},
};
use tokio::{process::Command, time::timeout};

fn installed(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        path.metadata()
            .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    {
        path.is_file()
    }
}

// No agent, sign-in or network request is needed to check the local setup.
pub async fn check() -> Json<Value> {
    let find = find_tool;
    let ffmpeg = if let Some(path) = find("ffmpeg") {
        let mut command = Command::new(path);
        command
            .args(["-hide_banner", "-encoders"])
            .kill_on_drop(true);
        match timeout(Duration::from_secs(5), command.output()).await {
            Ok(Ok(out))
                if out.status.success()
                    && String::from_utf8_lossy(&out.stdout)
                        .split_whitespace()
                        .any(|name| name == "libx264") =>
            {
                "Ready"
            }
            _ => "Check libx264",
        }
    } else {
        "Missing"
    };
    let status = |tool| {
        if find(tool).is_some() {
            "Found"
        } else {
            "Missing"
        }
    };
    Json(json!({
    "version":crate::identity::VERSION,"tools":[
    ["FFmpeg",ffmpeg,"Recording and video conversion"],
    ["yt-dlp",status("yt-dlp"),"YouTube import"],
    ["Node.js",status("node"),"YouTube and AI features"],
    ["Poppler",status("pdftoppm"),"PDF input"],
    ["Codex CLI",status("codex"),"ChatGPT sign-in and AI features"],
    ["codex-acp",status("codex-acp"),"Transcription, feedback and Ask AI"]
    ]}))
}

pub fn tool_path() -> std::ffi::OsString {
    let mut dirs = vec![];
    if cfg!(target_os = "macos")
        && let Ok(exe) = std::env::current_exe()
    {
        dirs.push(exe.parent().unwrap().join("../Resources/bin"));
    }
    if let Some(home) = std::env::home_dir() {
        dirs.push(home.join(".local/bin"));
        let mut nodes: Vec<_> = fs::read_dir(home.join(".nvm/versions/node"))
            .into_iter()
            .flatten()
            .flatten()
            .map(|d| d.path().join("bin"))
            .collect();
        nodes.sort_by_key(|p| {
            std::cmp::Reverse(p.parent().unwrap().file_name().unwrap().to_owned())
        });
        dirs.extend(nodes);
    }
    dirs.extend(std::env::split_paths(
        &std::env::var_os("PATH").unwrap_or_default(),
    ));
    #[cfg(unix)]
    {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
    }
    #[cfg(windows)]
    if let Some(data) = dirs::data_dir() {
        dirs.push(data.join("npm"));
    }
    dirs.retain(|d| d.is_absolute());
    std::env::join_paths(dirs).unwrap_or_default()
}

pub(crate) fn find_tool(name: &str) -> Option<PathBuf> {
    #[cfg(windows)]
    let suffixes = [".exe", ".cmd", ".bat"];
    #[cfg(not(windows))]
    let suffixes = [""];
    std::env::split_paths(&tool_path()).find_map(|dir| {
        suffixes
            .iter()
            .map(|suffix| dir.join(format!("{name}{suffix}")))
            .find(|p| installed(p))
    })
}
