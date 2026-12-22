#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
mod account;
mod acp;
mod ask;
mod desktop;
mod exports;
mod identity;
mod jobs;
mod media;
mod notifications;
mod pdf;
mod practice;
mod runtime;
mod score;
mod setup;
mod sources;
use anyhow::Result;
use axum::{
    Router,
    extract::DefaultBodyLimit,
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
};
use runtime::{Assets, Mode};
use tower_http::services::ServeDir;
use uuid::Uuid;

#[tokio::main]
async fn main() -> Result<()> {
    let mode = Mode::from_args();
    let socket = tokio::net::TcpListener::bind(mode.host()).await?;
    let assets = mode.prepare()?;
    jobs::recover().await?;
    notifications::init(mode == Mode::Desktop);
    let token = Uuid::new_v4().to_string();
    let app = router(mode, assets, token.clone());
    println!("http://{}", mode.host());
    if mode == Mode::Web {
        axum::serve(socket, app).await?;
        return Ok(());
    }
    tokio::spawn(async move {
        let _ = axum::serve(socket, app).await;
    });
    desktop::show(token, mode.host(), mode == Mode::Test)
}

fn router(mode: Mode, assets: Assets, auth: String) -> Router {
    let desktop = mode != Mode::Web;
    let host = mode.host();
    let chat = ask::Chat::new(host, assets.clone());
    Router::new()
        .route(
            "/ask",
            post(ask::ask).layer(DefaultBodyLimit::max(16_000_000)),
        )
        .route(
            "/ask/mcp",
            post(ask::mcp).layer(DefaultBodyLimit::max(2_000_000)),
        )
        .route("/ask/progress", post(ask::progress))
        .layer(axum::Extension(chat))
        .route(
            "/jobs/notifications",
            get(notifications::settings).post(notifications::configure),
        )
        .route("/setup", get(setup::check))
        .route("/account", get(account::status))
        .route("/login", post(account::login))
        .route(
            "/save/{format}",
            post(exports::save).layer(axum::Extension(assets.clone())),
        )
        .route(
            "/export.pdf",
            post(exports::pdf).layer(DefaultBodyLimit::max(32000000)),
        )
        .route("/jobs", post(jobs::submit).get(jobs::library))
        .route("/jobs/{id}", axum::routing::delete(jobs::remove))
        .route("/jobs/{id}/{file}", get(jobs::asset))
        .layer(DefaultBodyLimit::max(300 * 1024 * 1024 + 16_000_000))
        .route(
            "/jobs/batch",
            post(jobs::batch).layer(DefaultBodyLimit::max(1024 * 1024 * 1024)),
        )
        .route("/jobs/{id}/cancel", post(jobs::cancel))
        .with_state(jobs::Queue::start())
        .fallback_service(ServeDir::new(assets.0))
        .layer(axum::middleware::from_fn(
            move |req: axum::extract::Request, next: axum::middleware::Next| {
                let auth = auth.clone();
                async move {
                    let h = req.headers();
                    if !h.get("host").is_some_and(|v| v == host)
                        || h.get("origin")
                            .is_some_and(|v| v != format!("http://{host}").as_str())
                        || h.get("sec-fetch-site").is_some_and(|v| v == "cross-site")
                    {
                        return StatusCode::FORBIDDEN.into_response();
                    }
                    if desktop
                        && req.uri().path() != "/ask/mcp"
                        && (req.uri().path().starts_with("/jobs")
                            || matches!(req.uri().path(), "/account" | "/setup")
                            || req.method() != "GET")
                        && !h
                            .get(identity::SESSION_HEADER)
                            .is_some_and(|v| v == auth.as_str())
                        && !(req.uri().path().ends_with("/video.mp4")
                            && req.uri().query() == Some(auth.as_str()))
                    {
                        return StatusCode::FORBIDDEN.into_response();
                    }
                    if !desktop && req.uri().path().starts_with("/save/") {
                        return StatusCode::FORBIDDEN.into_response();
                    }
                    let mut response = next.run(req).await;
                    response.headers_mut().insert(
                        "cache-control",
                        axum::http::HeaderValue::from_static("no-cache"),
                    );
                    response
                }
            },
        ))
}
