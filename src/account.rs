use crate::acp::Client;
use anyhow::{Result, ensure};
use axum::{Json, http::StatusCode};
use serde_json::{Value, json};
use std::process::Stdio;
use tokio::{
    process::Command,
    time::{Duration, timeout},
};

pub fn cli(name: &str) -> Command {
    let mut c = Command::new(crate::setup::find_tool(name).unwrap_or_else(|| name.into()));
    #[cfg(windows)]
    c.creation_flags(0x08000000);
    c.env("PATH", crate::setup::tool_path())
        .env_remove("CODEX_API_KEY")
        .env_remove("OPENAI_API_KEY")
        .env_remove("CODEX_ACCESS_TOKEN")
        .kill_on_drop(true);
    c
}
async fn info() -> Result<Value> {
    let mut child = cli("codex")
        .arg("app-server")
        .arg("--listen")
        .arg("stdio://")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    let mut client = Client::new(&mut child);
    client
        .call(
            1,
            "initialize",
            json!({"clientInfo":crate::identity::client_info()}),
        )
        .await?;
    client.send(json!({"method":"initialized"})).await?;
    let reply = client
        .call(2, "account/read", json!({"refreshToken":false}))
        .await?;
    let a = &reply["account"];
    let logged_in = a["type"] == "chatgpt";
    let mut data = json!({"loggedIn":logged_in,"plan":a["planType"],"model":"gpt-6.3-astra"});
    if logged_in
        && let Ok(v) = timeout(
            Duration::from_secs(5),
            client.call(3, "account/rateLimits/read", json!({})),
        )
        .await
        && let Ok(v) = v
    {
        for kind in ["primary", "secondary"] {
            let w = &v["rateLimits"][kind];
            if w["usedPercent"].is_number() {
                data[kind] = json!({"used":w["usedPercent"],"minutes":w["windowDurationMins"],"reset":w["resetsAt"]});
            }
        }
    }
    Ok(data)
}
pub async fn status() -> Json<Value> {
    Json(match timeout(Duration::from_secs(12), info()).await {
        Ok(Ok(v)) => v,
        _ => json!({"error":"Cannot connect to Codex CLI. Check your installation and version."}),
    })
}
pub async fn check() -> Result<()> {
    let status = cli("codex").args(["login", "status"]).output().await?;
    ensure!(
        status.status.success()
            && [status.stdout, status.stderr]
                .iter()
                .any(|b| String::from_utf8_lossy(b).contains("ChatGPT")),
        "Sign in with ChatGPT in the account menu."
    );
    Ok(())
}
pub async fn login() -> StatusCode {
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let Ok(_guard) = LOCK.try_lock() else {
        return StatusCode::CONFLICT;
    };
    if check().await.is_ok() {
        return StatusCode::NO_CONTENT;
    }
    let mut c = cli("codex");
    c.arg("login")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    match timeout(Duration::from_secs(300), c.status()).await {
        Ok(Ok(s)) if s.success() => StatusCode::NO_CONTENT,
        _ => StatusCode::BAD_GATEWAY,
    }
}
