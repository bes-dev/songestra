use crate::{identity, pdf, runtime::Assets};
use anyhow::Result;
use axum::{
    Extension, Json,
    body::Bytes,
    extract::Path,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
pub async fn pdf(Json(score): Json<pdf::Sheet>) -> Response {
    match tokio::task::spawn_blocking(move || pdf::render(&score)).await {
        Ok(Ok(bytes)) => ([("content-type", "application/pdf")], bytes).into_response(),
        _ => StatusCode::UNPROCESSABLE_ENTITY.into_response(),
    }
}
pub async fn save(
    Extension(assets): Extension<Assets>,
    Path(ext): Path<String>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Response {
    use tokio::io::AsyncWriteExt;
    if !(ext == "mid" && bytes.starts_with(b"MThd")
        || ext == "html" && bytes.starts_with(b"<!doctype html>")
        || ext == "gp" && bytes.starts_with(b"PK")
        || ext == "pdf" && bytes.starts_with(b"%PDF"))
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let name = headers
        .get("x-title")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| {
            url::form_urlencoded::parse(s.as_bytes())
                .next()
                .map(|(s, _)| {
                    s.chars()
                        .filter(|c| c.is_alphanumeric() || " _-".contains(*c))
                        .take(80)
                        .collect::<String>()
                })
        })
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| identity::NAME.into());
    let Some(home) = std::env::home_dir() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let downloads = dirs::download_dir().unwrap_or_else(|| home.join("Downloads"));
    if tokio::fs::create_dir_all(&downloads).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    for i in 0..100 {
        let filename = if i == 0 {
            format!("{name}.{ext}")
        } else {
            format!("{name} ({i}).{ext}")
        };
        match tokio::fs::File::create_new(downloads.join(&filename)).await {
            Ok(mut f) => {
                let source = headers.get("x-lesson-source").and_then(|v| v.to_str().ok());
                let saved = if ext == "html"
                    && let Some(source) = source
                {
                    write_lesson(&mut f, &bytes, source, &assets).await
                } else {
                    f.write_all(&bytes).await.map_err(Into::into)
                };
                if saved.is_ok() && f.flush().await.is_ok() {
                    return filename.into_response();
                }
                drop(f);
                let _ = tokio::fs::remove_file(downloads.join(&filename)).await;
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            _ => break,
        }
    }
    StatusCode::INTERNAL_SERVER_ERROR.into_response()
}

// Stream large videos into the document without making multiple copies in the webview.
async fn write_lesson(
    f: &mut tokio::fs::File,
    body: &[u8],
    id: &str,
    assets: &Assets,
) -> Result<()> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    use tokio::io::AsyncWriteExt;
    let (start, end) = std::str::from_utf8(body)?
        .split_once("__VIDEO__")
        .ok_or_else(|| anyhow::anyhow!("Missing video slot"))?;
    let path = assets.video(id)?;
    use tokio::io::AsyncReadExt;
    let mut input = tokio::fs::File::open(path).await?;
    let mut remaining = input.metadata().await?.len();
    let mut buffer = vec![0; 3 * 262144];
    f.write_all(start.as_bytes()).await?;
    while remaining > 0 {
        let n = remaining.min(buffer.len() as u64) as usize;
        input.read_exact(&mut buffer[..n]).await?;
        f.write_all(STANDARD.encode(&buffer[..n]).as_bytes())
            .await?;
        remaining -= n as u64;
    }
    f.write_all(end.as_bytes()).await?;
    Ok(())
}
