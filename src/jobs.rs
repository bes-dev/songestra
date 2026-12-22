use crate::{account, acp, media};
use anyhow::Result;
use axum::{
    Json,
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::{
    fs,
    path::PathBuf,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use tower_http::services::ServeFile;
use uuid::Uuid;

#[derive(Clone, Copy, PartialEq, Debug, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Auto,
    Solo,
    Band,
    Coach,
    Local,
    Take,
}

struct Task {
    dir: PathBuf,
    mode: Mode,
    url: Option<String>,
}
#[derive(Default)]
struct Line {
    waiting: std::collections::VecDeque<Task>,
    running: Option<(PathBuf, tokio::sync::oneshot::Sender<()>)>,
}
#[derive(Default)]
pub struct Queue {
    line: tokio::sync::Mutex<Line>,
    wake: tokio::sync::Notify,
}
type Slots = Arc<Queue>;
impl Queue {
    pub fn start() -> Slots {
        let queue = Arc::new(Self::default());
        tokio::spawn(queue.clone().run());
        queue
    }
    async fn add(&self, task: Task) {
        if matches!(task.mode, Mode::Take | Mode::Local) {
            tokio::spawn(execute(task, None));
        } else {
            self.line.lock().await.waiting.push_back(task);
            self.wake.notify_one();
        }
    }
    async fn run(self: Arc<Self>) {
        loop {
            let next = {
                let mut line = self.line.lock().await;
                line.running = None;
                line.waiting.pop_front().map(|task| {
                    let (tx, rx) = tokio::sync::oneshot::channel();
                    line.running = Some((task.dir.clone(), tx));
                    (task, rx)
                })
            };
            if let Some((task, cancel)) = next {
                execute(task, Some(cancel)).await
            } else {
                self.wake.notified().await
            }
        }
    }
}
async fn cleanup(dir: &std::path::Path) {
    let _ = tokio::fs::remove_dir_all(dir.join("work")).await;
    for i in 1..8 {
        let _ = tokio::fs::remove_dir_all(dir.join(format!("extra-{i}"))).await;
    }
    for file in ["input", "pcm"] {
        let _ = tokio::fs::remove_file(dir.join(file)).await;
    }
}
async fn execute(task: Task, cancel: Option<tokio::sync::oneshot::Receiver<()>>) {
    let Task { dir, mode, url } = task;
    let ai = cancel.is_some();
    let _ = fs::write(dir.join("running"), now().to_string());
    let run = tokio::time::timeout(Duration::from_secs(1800), process(&dir, url, mode));
    let outcome = match cancel {
        Some(rx) => tokio::select! {
          biased;
          _=rx=>None,
          result=run=>Some(result),
        },
        None => Some(run.await),
    }
    .map(|result| {
        result.unwrap_or_else(|_| {
            Err(anyhow::anyhow!(
                "Processing timed out after 30 minutes. Try a shorter clip."
            ))
        })
    });
    let Some(result) = outcome else {
        cleanup(&dir).await;
        let _ = status(&dir, "Cancelled", true);
        return;
    };
    if let Err(e) = &result {
        eprintln!("{e:?}");
        let _ = status(&dir, &format!("{e:#}"), true);
    }
    if ai && let Some(s) = entry(dir.clone()) {
        let name = s["videoTitle"]
            .as_str()
            .or_else(|| s["label"].as_str())
            .or_else(|| s["title"].as_str())
            .unwrap_or("Recording");
        let title = if result.is_err() {
            "Analysis failed"
        } else if mode == Mode::Coach {
            "Feedback ready"
        } else {
            "Tabs ready"
        };
        crate::notifications::send(s["id"].as_str().unwrap_or_default(), title, name);
    }
    cleanup(&dir).await;
}
pub async fn cancel(State(queue): State<Slots>, Path(id): Path<String>) -> StatusCode {
    let Some(dir) = root(&id) else {
        return StatusCode::NOT_FOUND;
    };
    let mut line = queue.line.lock().await;
    if let Some(index) = line.waiting.iter().position(|t| t.dir == dir) {
        line.waiting.remove(index);
        drop(line);
        cleanup(&dir).await;
        let _ = status(&dir, "Cancelled", true);
        return StatusCode::NO_CONTENT;
    }
    if line.running.as_ref().is_some_and(|(path, _)| *path == dir)
        && let Some((_, tx)) = line.running.take()
    {
        let _ = tx.send(());
        return StatusCode::ACCEPTED;
    }
    StatusCode::CONFLICT
}
pub async fn batch(State(queue): State<Slots>, form: axum::extract::Multipart) -> Response {
    let id = Uuid::new_v4().to_string();
    let dir = PathBuf::from("data").join(&id);
    if tokio::fs::create_dir(&dir).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let setup = async {
        let bundle = crate::sources::Bundle::receive(&dir, form).await?;
        fs::write(
            dir.join("mode"),
            json!(bundle.mode).as_str().unwrap_or("auto"),
        )?;
        status(&dir, "Queued", false)?;
        Ok::<_, anyhow::Error>(Task {
            url: bundle.primary(),
            mode: bundle.mode,
            dir: dir.clone(),
        })
    }
    .await;
    match setup {
        Ok(task) => {
            queue.add(task).await;
            Json(json!({"id":id})).into_response()
        }
        Err(e) => {
            let _ = tokio::fs::remove_dir_all(&dir).await;
            (StatusCode::BAD_REQUEST, format!("{e:#}")).into_response()
        }
    }
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn root(id: &str) -> Option<PathBuf> {
    Uuid::parse_str(id)
        .ok()
        .map(|v| PathBuf::from("data").join(v.to_string()))
}
pub(crate) fn status(dir: &std::path::Path, stage: &str, error: bool) -> Result<()> {
    fs::write(
        dir.join("pending"),
        json!({"stage":stage,"error":error,"started":created(dir),"updated":now()}).to_string(),
    )?;
    fs::rename(dir.join("pending"), dir.join("status.json"))?;
    Ok(())
}
async fn process(dir: &std::path::Path, url: Option<String>, mode: Mode) -> Result<()> {
    if matches!(mode, Mode::Local | Mode::Take) {
        status(dir, "Preparing local video", false)?;
        media::convert(dir).await?;
        return status(dir, "ready", false);
    }
    let work = dir.join("work");
    fs::create_dir(&work)?;
    status(dir, "Connecting to gpt-6.3-astra", false)?;
    account::check().await?;
    let session = acp::connect(&work).await?;
    if let Some(link) = url {
        status(dir, "Downloading video from YouTube", false)?;
        media::download(dir, &link).await?;
    }
    status(dir, "Analyzing audio and extracting frames", false)?;
    let end = media::prepare(dir).await?;
    if dir.join("sources.json").exists() {
        crate::sources::Bundle::read(dir)
            .await?
            .prepare(dir)
            .await?;
    }
    let guided = mode == Mode::Coach && dir.join("reference.json").is_file();
    if guided {
        tokio::fs::copy(dir.join("reference.json"), work.join("reference.json")).await?;
    }
    if guided || mode != Mode::Coach {
        tokio::fs::copy(dir.join("video.mp4"), work.join("performance.mp4")).await?;
    }
    if guided && dir.join("compare").is_file() {
        let reference: Value = serde_json::from_slice(&fs::read(dir.join("reference.json"))?)?;
        let id = reference["sourceId"]
            .as_str()
            .and_then(root)
            .ok_or_else(|| anyhow::anyhow!("No original performance available."))?;
        tokio::fs::copy(id.join("video.mp4"), work.join("original.mp4"))
            .await
            .map_err(|_| {
                anyhow::anyhow!("Original video unavailable. Request feedback without it.")
            })?;
    }
    status(
        dir,
        match mode {
            Mode::Coach if guided => "Comparing your performance with the selected tabs",
            Mode::Coach => "Reviewing your performance",
            Mode::Auto => "Identifying instruments and transcribing",
            Mode::Band => "Separating practice parts",
            _ => "Transcribing guitar and checking fingering",
        },
        false,
    )?;
    let mut score = acp::run(session, end, mode).await?;
    if let Some(text) = score["sourceSummary"].as_str() {
        fs::write(dir.join("summary"), text)?;
    }
    if guided {
        score["reference"] = serde_json::from_slice(&fs::read(dir.join("reference.json"))?)?;
    }
    fs::write(
        dir.join(if mode == Mode::Coach {
            "review.json"
        } else {
            "score.json"
        }),
        serde_json::to_vec(&score)?,
    )?;
    if let Some(name) = score["title"].as_str() {
        let _ = fs::write(dir.join("title"), name);
    }
    status(dir, "ready", false)
}
pub async fn submit(State(slots): State<Slots>, headers: HeaderMap, body: Bytes) -> Response {
    let url = if headers.contains_key("x-youtube") {
        match media::youtube(std::str::from_utf8(&body).unwrap_or_default()) {
            Ok(s) => Some(s),
            Err(_) => {
                return (
                    StatusCode::BAD_REQUEST,
                    "Paste a single video URL from YouTube",
                )
                    .into_response();
            }
        }
    } else if body.is_empty() && !headers.contains_key("x-take-id") {
        return StatusCode::BAD_REQUEST.into_response();
    } else {
        None
    };
    let mode = match headers.get("x-mode") {
        None => Mode::Auto,
        Some(header) => {
            match serde_json::from_value::<Mode>(json!(header.to_str().unwrap_or_default())) {
                Ok(Mode::Local | Mode::Take) if url.is_some() => {
                    return StatusCode::BAD_REQUEST.into_response();
                }
                Ok(m) => m,
                Err(_) => {
                    return (StatusCode::BAD_REQUEST, "Unsupported analysis mode").into_response();
                }
            }
        }
    };
    let linked = if let Some(value) = headers.get("x-take-id") {
        let Some(source) = value
            .to_str()
            .ok()
            .and_then(root)
            .filter(|_| mode == Mode::Coach && url.is_none() && body.is_empty())
        else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        Some(source)
    } else {
        None
    };
    let take = if mode == Mode::Take {
        match crate::practice::Take::parse(&headers, body.clone()) {
            Ok(value) => Some(value),
            Err(_) => {
                return (StatusCode::BAD_REQUEST, "Invalid practice recording").into_response();
            }
        }
    } else {
        if body.len() > 300 * 1024 * 1024 {
            return StatusCode::PAYLOAD_TOO_LARGE.into_response();
        }
        None
    };
    let id = Uuid::new_v4().to_string();
    let dir = PathBuf::from("data").join(&id);
    let setup = async {
        tokio::fs::create_dir(&dir).await?;
        fs::write(dir.join("mode"), json!(mode).as_str().unwrap_or("auto"))?;
        if let Some(take) = take {
            take.save(&dir).await?;
        } else if let Some(source) = linked {
            crate::practice::link_take(&source, &dir).await?;
            fs::write(
                dir.join("take-id"),
                source.file_name().unwrap().as_encoded_bytes(),
            )?;
            if headers.get("x-compare").is_some_and(|v| v == "yes") {
                fs::write(dir.join("compare"), "yes")?;
            }
        } else if url.is_none() {
            tokio::fs::write(dir.join("input"), body).await?
        }
        let label = headers
            .get("x-label")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| {
                url::form_urlencoded::parse(v.as_bytes())
                    .next()
                    .map(|(name, _)| name.chars().take(120).collect::<String>())
            })
            .or_else(|| fs::read_to_string(dir.join("title")).ok())
            .or_else(|| url.clone());
        if let Some(label) = label {
            fs::write(dir.join("label"), label)?;
        }
        status(&dir, "Queued", false)
    };
    if setup.await.is_err() {
        let _ = tokio::fs::remove_dir_all(&dir).await;
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    slots.add(Task { dir, mode, url }).await;
    Json(json!({"id":id})).into_response()
}
fn created(dir: &std::path::Path) -> u64 {
    let timestamp = fs::metadata(dir)
        .and_then(|m| m.created().or_else(|_| m.modified()))
        .unwrap_or_else(|_| SystemTime::now());
    timestamp
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn entry(dir: PathBuf) -> Option<Value> {
    let id = dir.file_name()?.to_str()?;
    Uuid::parse_str(id).ok()?;
    let mut s: Value = serde_json::from_slice(&fs::read(dir.join("status.json")).ok()?).ok()?;
    if !s.is_object() {
        return None;
    }
    s["id"] = json!(id);
    let mode = fs::read_to_string(dir.join("mode")).unwrap_or_else(|_| "solo".into());
    s["created"] = json!(created(&dir));
    if mode == "take" || mode == "coach" {
        if let Ok(take) = fs::read_to_string(dir.join("take-id")) {
            s["takeId"] = json!(take);
        }
        if let Ok(bytes) = fs::read(dir.join("reference.json"))
            && let Ok(reference) = serde_json::from_slice::<Value>(&bytes)
        {
            for field in [
                "projectId",
                "sourceId",
                "first",
                "last",
                "speed",
                "track",
                "trackIndex",
            ] {
                s[field] = reference[field].clone();
            }
            s["songTitle"] = reference["title"].clone();
        }
    }
    if let Ok(raw) = fs::read(dir.join("sources.json"))
        && let Ok(bundle) = serde_json::from_slice::<Value>(&raw)
    {
        for key in ["label", "description", "sources"] {
            s[key] = bundle[key].clone();
        }
    }
    for (name, key) in [
        ("label", "label"),
        ("summary", "summary"),
        ("source-title", "videoTitle"),
    ] {
        if let Ok(v) = fs::read_to_string(dir.join(name)) {
            s[key] = json!(v.trim());
        }
    }
    if let Ok(raw) = fs::read_to_string(dir.join("running"))
        && let Ok(t) = raw.parse::<u64>()
    {
        s["running"] = json!(t);
    }
    if let Ok(raw) = fs::read(dir.join("activity"))
        && let Ok(activity) = serde_json::from_slice::<Value>(&raw)
    {
        s["activity"] = activity;
    }

    if s["stage"] == "ready" {
        if mode == "local" {
            s["title"] = json!("Local video")
        } else {
            let title_file = dir.join("title");
            if let Ok(title) = fs::read_to_string(&title_file) {
                s["title"] = json!(title)
            } else {
                // Read old scores once and cache only the field that the list needs.
                #[derive(serde::Deserialize)]
                struct Header {
                    title: String,
                }
                let file = if mode == "coach" {
                    "review.json"
                } else {
                    "score.json"
                };
                if let Ok(file) = fs::File::open(dir.join(file))
                    && let Ok(h) =
                        serde_json::from_reader::<_, Header>(std::io::BufReader::new(file))
                {
                    let _ = fs::write(title_file, &h.title);
                    s["title"] = json!(h.title);
                }
            }
        }
    }
    s["mode"] = json!(mode);
    Some(s)
}
pub async fn library() -> Json<Vec<Value>> {
    let list = tokio::task::spawn_blocking(|| {
        let mut list = fs::read_dir("data")
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|item| entry(item.path()))
            .collect::<Vec<_>>();
        list.sort_by_key(|s| std::cmp::Reverse(s["created"].as_u64()));
        list
    })
    .await
    .unwrap_or_default();
    Json(list)
}
pub async fn asset(
    Path((id, file)): Path<(String, String)>,
    request: axum::extract::Request,
) -> Response {
    let Some(dir) = root(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !matches!(
        file.as_str(),
        "status.json"
            | "reference.json"
            | "song.gp"
            | "review.json"
            | "video.mp4"
            | "wave.json"
            | "score.json"
    ) {
        return StatusCode::NOT_FOUND.into_response();
    }
    match ServeFile::new(dir.join(file)).try_call(request).await {
        Ok(r) => r.into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}
pub async fn remove(Path(id): Path<String>) -> StatusCode {
    let Some(dir) = root(&id) else {
        return StatusCode::NOT_FOUND;
    };
    let Ok(data) = tokio::fs::read(dir.join("status.json")).await else {
        return if dir.exists() {
            StatusCode::INTERNAL_SERVER_ERROR
        } else {
            StatusCode::NOT_FOUND
        };
    };
    let Ok(s) = serde_json::from_slice::<Value>(&data) else {
        return StatusCode::INTERNAL_SERVER_ERROR;
    };
    if s["error"] != true && s["stage"] != "ready" {
        return StatusCode::CONFLICT;
    }
    match tokio::fs::remove_dir_all(dir).await {
        Ok(()) => StatusCode::NO_CONTENT,
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR,
    }
}
pub async fn recover() -> Result<()> {
    for s in library().await.0 {
        if s["stage"] != "ready" && s["error"] != true {
            let Some(dir) = s["id"].as_str().and_then(root) else {
                continue;
            };
            status(
                &dir,
                "Processing interrupted. Import the video again.",
                true,
            )?
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn queued_job_cancels_without_touching_its_neighbor() {
        let queue = Arc::new(Queue::default());
        let ids = [Uuid::new_v4().to_string(), Uuid::new_v4().to_string()];
        for id in &ids {
            let dir = root(id).unwrap();
            fs::create_dir_all(&dir).unwrap();
            status(&dir, "Queued", false).unwrap();
            queue
                .add(Task {
                    dir,
                    mode: Mode::Solo,
                    url: None,
                })
                .await;
        }
        assert_eq!(remove(Path(ids[0].clone())).await, StatusCode::CONFLICT);
        assert_eq!(
            cancel(State(queue.clone()), Path(ids[1].clone())).await,
            StatusCode::NO_CONTENT
        );
        assert_eq!(entry(root(&ids[1]).unwrap()).unwrap()["stage"], "Cancelled");
        assert_eq!(entry(root(&ids[0]).unwrap()).unwrap()["stage"], "Queued");
        assert_eq!(queue.line.lock().await.waiting.len(), 1);
        assert_eq!(
            cancel(State(queue), Path(ids[0].clone())).await,
            StatusCode::NO_CONTENT
        );
        for id in ids {
            assert_eq!(remove(Path(id)).await, StatusCode::NO_CONTENT);
        }
    }
}
