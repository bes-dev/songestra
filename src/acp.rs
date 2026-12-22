use crate::jobs::Mode;
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use std::path::Path;
use std::process::Stdio;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{ChildStdin, ChildStdout},
};

pub struct Client {
    answer: String,
    server: Option<String>,
    activity: Option<std::path::PathBuf>,
    last_update: Option<std::time::Instant>,
    input: ChildStdin,
    output: Lines<BufReader<ChildStdout>>,
}
impl Client {
    pub fn new(child: &mut tokio::process::Child) -> Self {
        Self {
            answer: String::new(),
            server: None,
            activity: None,
            last_update: None,
            input: child.stdin.take().unwrap(),
            output: BufReader::new(child.stdout.take().unwrap()).lines(),
        }
    }
    pub async fn send(&mut self, v: Value) -> Result<()> {
        self.input.write_all(format!("{v}\n").as_bytes()).await?;
        Ok(())
    }
    pub async fn call(&mut self, id: i32, method: &str, params: Value) -> Result<Value> {
        self.send(json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}))
            .await?;
        let mut approvals = std::collections::HashSet::new();
        while let Some(line) = self.output.next_line().await? {
            let msg: Value = serde_json::from_str(&line)?;
            if let Some(req) = msg.get("method") {
                let u = &msg["params"]["update"];
                if u["_meta"]["is_mcp_tool_call"] == true
                    && self
                        .server
                        .as_deref()
                        .is_some_and(|name| u["rawInput"]["server"] == name)
                    && let Some(id) = u["toolCallId"].as_str()
                {
                    approvals.insert(id.to_owned());
                    if !self.answer.is_empty() && !self.answer.ends_with('\n') {
                        self.answer.push_str("\n\n");
                    }
                }
                if let Some(dir) = &self.activity
                    && self.last_update.is_none_or(|t| t.elapsed().as_secs() >= 4)
                {
                    let event = match u["sessionUpdate"].as_str() {
                        Some("tool_call") | Some("tool_call_update") => {
                            Some("Working with source files")
                        }
                        Some("agent_message_chunk") => Some("Updating the analysis"),
                        _ => None,
                    };
                    if let Some(event) = event {
                        let time = std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_millis();
                        let _ = std::fs::write(
                            dir.join("activity"),
                            json!({"event":event,"at":time}).to_string(),
                        );
                        self.last_update = Some(std::time::Instant::now());
                    }
                }
                if u["sessionUpdate"] == "agent_message_chunk" {
                    self.answer
                        .push_str(u["content"]["text"].as_str().unwrap_or_default());
                }
                if let Some(key) = msg.get("id") {
                    let reply = if req == "session/request_permission" {
                        let p = &msg["params"];
                        let outcome = if p["_meta"]["is_mcp_tool_approval"] == true
                            && p["toolCall"]["toolCallId"]
                                .as_str()
                                .is_some_and(|id| approvals.remove(id))
                            && let Some(option) = p["options"]
                                .as_array()
                                .and_then(|opts| opts.iter().find(|o| o["kind"] == "allow_once"))
                        {
                            json!({"outcome":"selected","optionId":option["optionId"]})
                        } else {
                            json!({"outcome":"cancelled"})
                        };
                        json!({"jsonrpc":"2.0","id":key,"result":{"outcome":outcome}})
                    } else {
                        json!({"jsonrpc":"2.0","id":key,"error":{"code":-32601,"message":"Unsupported"}})
                    };
                    self.send(reply).await?;
                }
                continue;
            }
            if msg["id"] == id {
                if let Some(error) = msg.get("error") {
                    bail!("ACP {method}: {}", error["message"])
                }
                return Ok(msg["result"].clone());
            }
        }
        bail!("Codex ACP disconnected")
    }
}
const MODEL: &str = "gpt-6.3-astra[high]";
pub struct Session {
    _child: tokio::process::Child,
    client: Client,
    sid: Value,
    path: std::path::PathBuf,
}
pub async fn connect(path: &Path) -> Result<Session> {
    connect_with(path, json!([])).await
}
pub async fn connect_with(path: &Path, servers: Value) -> Result<Session> {
    let codex =
        crate::setup::find_tool("codex").context("Requires Codex CLI with gpt-6.3-astra")?;
    let path = path.canonicalize()?;
    let mut child = crate::account::cli("codex-acp")
        .env("CODEX_PATH", codex)
        .current_dir(&path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context("Install codex-acp")?;
    let mut client = Client::new(&mut child);
    client.server = servers[0]["name"].as_str().map(str::to_owned);
    client.call(1,"initialize",json!({"protocolVersion":1,"clientCapabilities":{},"clientInfo":crate::identity::client_info()})).await?;
    let session = client
        .call(2, "session/new", json!({"cwd":path,"mcpServers":servers}))
        .await?;
    let sid = &session["sessionId"];
    ensure!(sid.is_string(), "missing ACP session");
    client
        .call(
            3,
            "session/set_mode",
            json!({"sessionId":sid,"modeId":"read-only"}),
        )
        .await?;
    ensure!(
        session["models"]["availableModels"]
            .as_array()
            .is_some_and(|models| models.iter().any(|m| m["modelId"] == MODEL)),
        "gpt-6.3-astra is unavailable. Check your version of Codex CLI and model access."
    );
    client
        .call(
            6,
            "session/set_model",
            json!({"sessionId":sid,"modelId":MODEL}),
        )
        .await?;
    Ok(Session {
        _child: child,
        client,
        sid: sid.clone(),
        path,
    })
}
fn build_prompt(mode: Mode, end: u64) -> String {
    if mode == Mode::Coach {
        return include_str!("coach.txt").replace("$END", &end.to_string());
    }
    let mut prompt = include_str!("prompt.txt").replace("$END", &end.to_string());
    prompt.push_str(&crate::score::technique_prompt());
    if matches!(mode, Mode::Auto | Mode::Band) {
        prompt = prompt.replace(
            "Transcribe the complete six-string guitar performance in this working directory into playable guitar tablature.",
            "Transcribe the complete performance in this working directory. Represent fretted instruments as playable tabs, pitched instruments as notes and drum kits as distinct hits.",
        );
        prompt.push_str(include_str!("parts.txt"));
        if mode == Mode::Band {
            prompt.push_str("Explicit practice split requested. If a single guitar carries melody and accompaniment, divide the actual notes into complementary study parts. Use identical bar subdivisions, tuning, capo and instrument for those parts so they can be merged. Do not invent a second part for a monophonic performance.")
        } else {
            prompt.push_str("Auto-detect instruments. One fingerstyle guitar is ONE track, including its melody, chords, alternating bass and harmonics. Put simultaneous notes in the same slot. Only separate independently played instruments or clearly independent overdubs supported by evidence. When uncertain prefer one track.")
        }
    } else if mode == Mode::Solo {
        prompt.push_str("Return exactly one playable guitar track combining all voices, with no additional tracks.");
    }
    prompt
}

pub async fn run(session: Session, end: u64, mode: Mode) -> Result<Value> {
    let Session {
        mut client,
        sid,
        path,
        _child,
    } = session;
    let mut prompt = build_prompt(mode, end);
    client.activity = path.parent().map(Path::to_owned);
    if path.join("sources.json").exists() {
        prompt.push_str(include_str!("sources.txt"));
    }
    if mode == Mode::Coach && path.join("reference.json").is_file() {
        prompt.push_str(include_str!("guided.txt"));
        if path.join("original.mp4").is_file() {
            prompt.push_str("Also compare the original performance in original.mp4 with the player's take in performance.mp4 and reference.json. The reference sourceTimesMs are original video bar starts. Use the actual recording for articulation and phrasing. Do not penalize intentional changes of speed, tuning or arrangement. If the score appears incorrect, clearly distinguish a transcription discrepancy from a playing mistake.");
        }
    }
    for id in 4..=5 {
        if id == 5
            && let Some(dir) = path.parent()
        {
            crate::jobs::status(dir, "Correcting score validation errors", false)?;
        }
        client.answer.clear();
        let response = client
            .call(
                id,
                "session/prompt",
                json!({"sessionId":sid,"prompt":[{"type":"text","text":prompt}]}),
            )
            .await?;
        ensure!(
            response["stopReason"] == "end_turn",
            "Codex: {}",
            response["stopReason"]
        );
        let reply = client
            .answer
            .trim()
            .trim_start_matches("```json")
            .trim_end_matches("```")
            .trim();
        if std::env::var_os("SONGESTRA_DEBUG").is_some() {
            eprintln!("ACP: {}", reply.chars().take(400).collect::<String>());
        }
        match read(&path)
            .or_else(|_| {
                serde_json::from_str(reply)
                    .context("No valid response from Codex. Check account limits.")
            })
            .and_then(|value| validate(value, end, mode))
        {
            Ok(score) => return Ok(score),
            Err(e) if id == 4 => {
                prompt = format!(
                    "Overwrite result.json with corrected JSON. Validation failed: {e}. Follow original schema."
                )
            }
            Err(e) => return Err(e),
        }
    }
    unreachable!()
}
fn read(path: &Path) -> Result<Value> {
    let file = path.join("result.json");
    let meta = file.symlink_metadata()?;
    ensure!(meta.is_file() && meta.len() < 4_000_000, "invalid result");
    Ok(serde_json::from_slice(&std::fs::read(file)?)?)
}
fn validate(value: Value, end: u64, mode: Mode) -> Result<Value> {
    if mode == Mode::Coach {
        let review: crate::score::Review = serde_json::from_value(value)?;
        review.validate(end)?;
        Ok(serde_json::to_value(review)?)
    } else {
        let score: crate::score::Score = serde_json::from_value(value)?;
        score.validate(end)?;
        ensure!(
            mode != Mode::Solo || score.tracks.is_empty(),
            "Solo guitar requires a single track"
        );
        Ok(serde_json::to_value(score)?)
    }
}

#[test]
fn one_instrument_can_remain_one_track() {
    let demo: Value = serde_json::from_str(include_str!("../static/demo/score.json")).unwrap();
    for mode in [Mode::Auto, Mode::Solo, Mode::Band] {
        assert!(validate(demo.clone(), 48000, mode).is_ok());
    }
}

#[test]
fn every_transcription_includes_techniques() {
    let mut data: Value =
        serde_json::from_str(include_str!("../static/demo/techniques.json")).unwrap();
    for mode in [Mode::Auto, Mode::Band, Mode::Solo] {
        let prompt = build_prompt(mode, 12000);
        assert!(
            prompt.contains("performance.mp4")
                && prompt.contains(&crate::score::technique_prompt())
        );
        if mode == Mode::Solo {
            data["tracks"] = json!([]);
        }
        let result = validate(data.clone(), 12000, mode).unwrap();
        assert_eq!(result["bars"][0]["fx"], data["bars"][0]["fx"]);
        assert_eq!(
            result["tracks"][0]["bars"][0]["fx"],
            data["tracks"][0]["bars"][0]["fx"]
        );
    }
}

impl Session {
    pub async fn chat(&mut self, prompt: String) -> Result<String> {
        self.client.answer.clear();
        let result = self
            .client
            .call(
                7,
                "session/prompt",
                json!({"sessionId":self.sid,"prompt":[{"type":"text","text":prompt}]}),
            )
            .await?;
        ensure!(
            result["stopReason"] == "end_turn",
            "Chat stopped: {}",
            result["stopReason"]
        );
        Ok(std::mem::take(&mut self.client.answer))
    }
}
