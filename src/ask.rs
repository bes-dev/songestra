use crate::acp;
use anyhow::{Context, Result, ensure};
use axum::{
    Extension, Json,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use uuid::Uuid;

// The per-session MCP credential grants access only to the active snapshot.
// Nothing the model sends is executable. The editor validates each proposal.
#[derive(Clone)]
pub struct Chat(Arc<State>);
struct State {
    url: String,
    assets: crate::runtime::Assets,
    idle: Mutex<HashMap<String, Conversation>>,
    active: Mutex<HashMap<String, Turn>>,
    requests: Mutex<HashMap<String, Progress>>,
}
struct Workspace(PathBuf);
impl Drop for Workspace {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
struct Conversation {
    session: acp::Session,
    workspace: Workspace,
    key: String,
    when: Instant,
}
struct Progress {
    cancel: Option<tokio::sync::oneshot::Sender<()>>,
    label: Arc<Mutex<String>>,
}
struct Running(Chat, String);
impl Drop for Running {
    fn drop(&mut self) {
        self.0.0.requests.lock().unwrap().remove(&self.1);
    }
}
struct Turn {
    label: Arc<Mutex<String>>,
    snapshot: Value,
    actions: Vec<Value>,
}
struct Lease(Chat, String);
impl Drop for Lease {
    fn drop(&mut self) {
        self.0.0.active.lock().unwrap().remove(&self.1);
    }
}
impl Chat {
    pub fn new(host: &str, assets: crate::runtime::Assets) -> Self {
        Self(Arc::new(State {
            url: format!("http://{host}/ask/mcp"),
            assets,
            idle: Mutex::default(),
            active: Mutex::default(),
            requests: Mutex::default(),
        }))
    }
    async fn start(&self) -> Result<Conversation> {
        let key = Uuid::new_v4().to_string();
        let dir =
            std::env::temp_dir().join(format!("{}-{}", crate::identity::PACKAGE, Uuid::new_v4()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            std::fs::DirBuilder::new().mode(0o700).create(&dir)?;
        }
        #[cfg(not(unix))]
        std::fs::create_dir(&dir)?;
        let workspace = Workspace(dir);
        let servers = json!([{
        "name":format!("{}_{}",crate::identity::PACKAGE,Uuid::new_v4().simple()),
        "type":"http",
        "url":self.0.url,
        "headers":[{"name":crate::identity::CHAT_HEADER,"value":key}]
        }]);
        let session = acp::connect_with(&workspace.0, servers).await?;
        Ok(Conversation {
            session,
            workspace,
            key,
            when: Instant::now(),
        })
    }
    async fn run(&self, mut body: Value, label: Arc<Mutex<String>>) -> Result<Value> {
        let id = Uuid::parse_str(
            body["conversation"]
                .as_str()
                .context("Missing conversation")?,
        )?
        .to_string();
        let question = body["question"]
            .as_str()
            .context("Enter a question")?
            .to_owned();
        ensure!(
            !question.trim().is_empty() && question.len() < 32000,
            "Use a shorter message."
        );
        let old = self.0.idle.lock().unwrap().remove(&id);
        let history = if old.is_none() {
            body["history"].take()
        } else {
            json!([])
        };
        let mut chat = match old {
            Some(v) => v,
            None => self.start().await?,
        };
        let snapshot = body["snapshot"].take();
        *label.lock().unwrap() = "Reading your question…".into();
        let mut files = vec![];
        if let Some(media) = body["media"].as_array() {
            ensure!(media.len() <= 4, "Attach up to four videos.");
            for (n, item) in media.iter().enumerate() {
                let source = item.as_str().context("Invalid source")?;
                let name = format!("clip{}.mp4", n + 1);
                tokio::fs::copy(self.0.assets.video(source)?, chat.workspace.0.join(&name))
                    .await
                    .context("Cannot open attached media")?;
                files.push(name);
            }
        }
        if let Some(id) = body["clipId"].as_str() {
            let source = self
                .0
                .assets
                .video(id)?
                .canonicalize()
                .context("Source video not available")?;
            let points = snapshot["project"]["moments"]
                .as_array()
                .context("Missing marks")?;
            ensure!(
                !points.is_empty() && points.len() <= 8,
                "Choose 1–8 moments."
            );
            *label.lock().unwrap() = "Preparing marked clips…".into();
            for (i, m) in points.iter().enumerate() {
                let (ss, len) = clip_bounds(m)?;
                let clip = format!("moment{}.mp4", i + 1);
                crate::media::command(
                    &chat.workspace.0,
                    "ffmpeg",
                    &[
                        "-nostdin",
                        "-loglevel",
                        "error",
                        "-ss",
                        &ss,
                        "-i",
                        source.to_str().context("Invalid source path")?,
                        "-t",
                        &len,
                        "-map_metadata",
                        "-1",
                        "-c:v",
                        "libx264",
                        "-preset",
                        "veryfast",
                        "-c:a",
                        "aac",
                        &clip,
                    ],
                )
                .await?;
                files.push(clip);
            }
        }
        let prompt = format!(
            "{}\nContext: {}\nAttached files in cwd, in listed order: {}\nEarlier discussion: {}\nUser: {}",
            include_str!("ask.txt"),
            snapshot["project"],
            json!(files),
            history,
            question
        );
        self.0.active.lock().unwrap().insert(
            chat.key.clone(),
            Turn {
                label,
                snapshot,
                actions: vec![],
            },
        );
        let lease = Lease(self.clone(), chat.key.clone());
        let answer = chat.session.chat(prompt).await?;
        let actions = self
            .0
            .active
            .lock()
            .unwrap()
            .remove(&chat.key)
            .unwrap()
            .actions;
        drop(lease);
        for file in files {
            tokio::fs::remove_file(chat.workspace.0.join(file)).await?;
        }
        ensure!(
            !answer.trim().is_empty() || !actions.is_empty(),
            "No response from Codex."
        );
        chat.when = Instant::now();
        let when = chat.when;
        {
            let mut idle = self.0.idle.lock().unwrap();
            if idle.len() >= 3
                && let Some(key) = idle
                    .iter()
                    .min_by_key(|(_, c)| c.when)
                    .map(|(key, _)| key.clone())
            {
                idle.remove(&key);
            }
            idle.insert(id.clone(), chat);
        }
        let state = Arc::downgrade(&self.0);
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(600)).await;
            if let Some(state) = state.upgrade() {
                let mut idle = state.idle.lock().unwrap();
                if idle.get(&id).is_some_and(|c| c.when == when) {
                    idle.remove(&id);
                }
            }
        });
        Ok(json!({"answer":answer,"actions":actions}))
    }
}
pub async fn ask(Extension(chat): Extension<Chat>, Json(body): Json<Value>) -> Response {
    let id = body["conversation"].as_str().unwrap_or("").to_string();
    let (cancel, rx) = tokio::sync::oneshot::channel();
    let label = Arc::new(Mutex::new("Connecting to Codex…".to_string()));
    {
        let mut requests = chat.0.requests.lock().unwrap();
        if requests.len() >= 3 || requests.contains_key(&id) {
            return (
                StatusCode::CONFLICT,
                "Wait for the current conversation to finish.",
            )
                .into_response();
        }
        requests.insert(
            id.clone(),
            Progress {
                cancel: Some(cancel),
                label: label.clone(),
            },
        );
    }
    let _guard = Running(chat.clone(), id);
    let response = tokio::select! {
        _=rx=>return StatusCode::NO_CONTENT.into_response(),
        result=tokio::time::timeout(Duration::from_secs(360),chat.run(body,label))=>result,
    };
    match response {
        Ok(Ok(reply)) => Json(reply).into_response(),
        Ok(Err(e)) => (StatusCode::BAD_REQUEST, e.to_string()).into_response(),
        Err(_) => (
            StatusCode::REQUEST_TIMEOUT,
            "Ask AI timed out. Try a shorter passage.",
        )
            .into_response(),
    }
}
pub async fn progress(Extension(chat): Extension<Chat>, Json(body): Json<Value>) -> Json<Value> {
    let id = body["conversation"].as_str().unwrap_or("");
    let mut requests = chat.0.requests.lock().unwrap();
    if body["stop"] == true {
        if let Some(cancel) = requests
            .get_mut(id)
            .and_then(|progress| progress.cancel.take())
        {
            let _ = cancel.send(());
        }
        return Json(Value::Null);
    }
    Json(
        requests
            .get(id)
            .map(|p| json!(p.label.lock().unwrap().clone()))
            .unwrap_or_default(),
    )
}
fn tools() -> Value {
    let number = json!({"type":"integer","minimum":1});
    let bounds = json!({"track":number,"first":number,"last":number});
    let mut playback = bounds.clone();
    playback["speed"] = json!({"type":"number","minimum":0.25,"maximum":2});
    for key in ["loop", "play", "click", "solo"] {
        playback[key] = json!({"type":"boolean"});
    }
    json!([
    {"name":"get_project","description":"Song, selection, transport, techniques, tracks, tuning and linked take summaries.","inputSchema":{"type":"object","properties":{}}},
    {"name":"read_bars","description":"Read up to 32 bars. All indices one-based. String 1 is highest. Voice and beat follow array order. 960 ticks per quarter.","inputSchema":{"type":"object","properties":bounds,"required":["track","first","last"]}},
    {"name":"propose_edits","description":"Stage changes, never directly save. Each edit has track, bar, voice, beat and string (all 1-based). Use fret 0..24 to add or change a note, remove:true to delete, moveTo to relocate, fx and clearFx arrays for techniques. Apply a simultaneous chord move as remove then add. Keep original beat durations.","inputSchema":{"type":"object","properties":{"edits":{"type":"array","items":{"type":"object","properties":{"track":number,"bar":number,"voice":number,"beat":number,"string":number,"fret":{"type":"integer","minimum":0,"maximum":24},"moveTo":number,"remove":{"type":"boolean"},"fx":{"type":"array","items":{"type":"string"}},"clearFx":{"type":"array","items":{"type":"string"}}},"required":["track","bar","beat","string"]}}},"required":["edits"]}},
    {"name":"replace_bar","description":"Replace the full contents of one voice of one existing fretted bar only when changing rhythm. Use duration denominator (4 = quarter), optional dots and triplet, notes=[] for a rest. Fill the meter exactly. Replaces previous effects in this voice.","inputSchema":{"type":"object","properties":{"track":number,"bar":number,"voice":number,"beats":{"type":"array","items":{"type":"object","properties":{"duration":{"type":"integer","enum":[1,2,4,8,16,32,64]},"dots":{"type":"integer"},"triplet":{"type":"boolean"},"notes":{"type":"array","items":{"type":"object","properties":{"string":number,"fret":{"type":"integer"},"fx":{"type":"array","items":{"type":"string"}}},"required":["string","fret"]}}},"required":["duration","notes"]}}},"required":["track","bar","beats"]}},
    {"name":"arrange_track","description":"Propose a whole track operation. Use merge with other, split with cut (last treble string), retune with high-to-low tuning MIDI pitches and optional transpose, duplicate or add a blank part with name after this track. Subsequent edits use updated track numbers.","inputSchema":{"type":"object","properties":{"operation":{"enum":["merge","split","retune","duplicate","add"],"type":"string"},"track":number,"other":number,"cut":number,"name":{"type":"string"},"tuning":{"type":"array","items":{"type":"integer"}},"transpose":{"type":"integer"}},"required":["operation","track"]}},
    {"name":"set_playback","description":"Prepare an exercise, select track, speed as a ratio, bars, loop, click and play state. Only when requested.","inputSchema":{"type":"object","properties":playback}}
    ])
}
impl Turn {
    fn call(&mut self, name: &str, args: &Value) -> Result<Value> {
        *self.label.lock().unwrap() = match name {
            "read_bars" => format!("Reading bars {}–{}…", args["first"], args["last"]),
            "propose_edits" => "Preparing changes…".into(),
            "set_playback" => "Preparing playback…".into(),
            "arrange_track" => "Arranging tracks…".into(),
            _ => "Checking the score…".into(),
        };
        match name {
            "get_project" => Ok(self.snapshot["project"].clone()),
            "read_bars" => {
                let i = args["track"].as_u64().unwrap_or(0) as usize;
                let first = args["first"].as_u64().unwrap_or(0) as usize;
                let last = args["last"].as_u64().unwrap_or(0) as usize;
                ensure!(
                    i > 0 && first > 0 && first <= last && last - first < 32,
                    "Invalid range. Read 1-32 bars."
                );
                let bars = self.snapshot["tracks"][i - 1]
                    .as_array()
                    .context("Unknown track")?;
                Ok(json!(bars.get(first - 1..last).context("Unknown bar")?))
            }
            "propose_edits" | "replace_bar" | "arrange_track" | "set_playback" => {
                ensure!(
                    self.actions.len() < 40 && args.is_object() && args.to_string().len() < 200000,
                    "Proposal too large."
                );
                self.actions.push(json!({"name":name,"args":args}));
                Ok(json!({"status":"staged for user review, pending validation"}))
            }
            _ => anyhow::bail!("Unknown tool"),
        }
    }
}
pub async fn mcp(
    Extension(chat): Extension<Chat>,
    headers: HeaderMap,
    Json(req): Json<Value>,
) -> Response {
    let Some(key) = headers
        .get(crate::identity::CHAT_HEADER)
        .and_then(|v| v.to_str().ok())
    else {
        return StatusCode::FORBIDDEN.into_response();
    };
    if Uuid::parse_str(key).is_err() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let id = &req["id"];
    let method = req["method"].as_str().unwrap_or("");
    let result = match method {
        "initialize" => {
            json!({"protocolVersion":req["params"]["protocolVersion"].as_str().unwrap_or("2025-03-26"),"capabilities":{"tools":{}},"serverInfo":crate::identity::client_info()})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":tools()}),
        "tools/call" => {
            let params = &req["params"];
            let mut active = chat.0.active.lock().unwrap();
            let Some(turn) = active.get_mut(key) else {
                return StatusCode::FORBIDDEN.into_response();
            };
            let result = turn.call(params["name"].as_str().unwrap_or(""), &params["arguments"]);
            let error = result.is_err();
            let text = match result {
                Ok(v) => v.to_string(),
                Err(e) => e.to_string(),
            };
            json!({"isError":error,"content":[{"type":"text","text":text}]})
        }
        _ if id.is_null() => return StatusCode::ACCEPTED.into_response(),
        _ => return Json(
            json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unsupported method"}}),
        )
        .into_response(),
    };
    Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn turn() -> Turn {
        Turn {
            snapshot: json!({"project":{"title":"Study"},"tracks":[[{"number":1},{"number":2}]]}),
            actions: vec![],
            label: Arc::default(),
        }
    }
    #[test]
    fn scoped_reads_and_staged_writes() {
        let mut t = turn();
        let before = t.snapshot.clone();
        assert_eq!(
            t.call("read_bars", &json!({"track":1,"first":2,"last":2}))
                .unwrap(),
            json!([{"number":2}])
        );
        for args in [
            json!({"track":0,"first":1,"last":1}),
            json!({"track":2,"first":1,"last":1}),
            json!({"track":1,"first":2,"last":1}),
            json!({"track":1,"first":1,"last":500}),
        ] {
            assert!(t.call("read_bars", &args).is_err());
        }
        assert!(t.call("delete_song", &json!({})).is_err());
        t.call("propose_edits", &json!({"edits":[{"fret":5}]}))
            .unwrap();
        assert_eq!(t.actions.len(), 1);
        assert_eq!(before, t.snapshot);
    }
    #[tokio::test]
    async fn mcp_tool_calls_are_scoped_to_active_turns() {
        let chat = Chat::new("localhost", crate::runtime::Assets(PathBuf::new()));
        let key = Uuid::new_v4().to_string();
        let mut headers = HeaderMap::new();
        headers.insert(crate::identity::CHAT_HEADER, key.parse().unwrap());
        let body =
            json!({"id":4,"method":"tools/call","params":{"name":"get_project","arguments":{}}});
        let call = || mcp(Extension(chat.clone()), headers.clone(), Json(body.clone()));
        assert_eq!(call().await.status(), StatusCode::FORBIDDEN);
        chat.0.active.lock().unwrap().insert(key.clone(), turn());
        let lease = Lease(chat.clone(), key);
        assert_eq!(call().await.status(), StatusCode::OK);
        drop(lease);
        assert_eq!(call().await.status(), StatusCode::FORBIDDEN);
    }
}

fn clip_bounds(m: &Value) -> Result<(String, String)> {
    let from = m["clipStartMs"].as_u64().context("Missing start")?;
    let to = m["clipEndMs"].as_u64().context("Missing end")?;
    ensure!(
        from < to && to - from <= 90000 && to <= 601000,
        "Invalid clip duration"
    );
    Ok((
        format!("{:.3}", from as f64 / 1000.),
        format!("{:.3}", (to - from) as f64 / 1000.),
    ))
}
#[test]
fn clip_limits() {
    assert_eq!(
        clip_bounds(&json!({"clipStartMs":5020,"clipEndMs":10020})).unwrap(),
        ("5.020".into(), "5.000".into())
    );
    assert!(clip_bounds(&json!({"clipStartMs":0,"clipEndMs":999999})).is_err());
}
