use anyhow::{Context, Result, bail, ensure};
use rustfft::{FftPlanner, num_complex::Complex32};
use std::{
    fs,
    io::{BufWriter, Write},
    path::Path,
    process::Stdio,
};
use tokio::process::Command;

pub fn youtube(link: &str) -> Result<String> {
    let url = url::Url::parse(link)?;
    let host = url.host_str().unwrap_or_default();
    ensure!(matches!(url.scheme(), "http" | "https"), "scheme");
    let mut path = url.path().trim_matches('/').split('/');
    let id = match (host, path.next()) {
        ("youtu.be", Some(id)) => id.to_owned(),
        ("youtube.com" | "m.youtube.com" | "www.youtube.com", Some(kind)) => match kind {
            "watch" => url
                .query_pairs()
                .find(|(k, _)| k == "v")
                .context("missing v")?
                .1
                .into_owned(),
            "shorts" | "live" | "embed" => path.next().unwrap_or_default().into(),
            _ => bail!("path"),
        },
        _ => bail!("host"),
    };
    ensure!(
        id.len() == 11
            && id
                .bytes()
                .all(|v| v.is_ascii_alphanumeric() || b"-_".contains(&v)),
        "id"
    );
    Ok(format!("https://www.youtube.com/watch?v={id}"))
}
pub(crate) async fn command(dir: &Path, bin: &str, args: &[&str]) -> Result<()> {
    let status = Command::new(bin)
        .env("PATH", crate::setup::tool_path())
        .args(args)
        .current_dir(dir)
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .status()
        .await
        .with_context(|| {
            format!("Could not start {bin}. Open Help → System check to check the installation.")
        })?;
    ensure!(
        status.success(),
        "{bin}: check the video format and availability (up to 10 minutes)"
    );
    Ok(())
}
pub async fn download(dir: &Path, url: &str) -> Result<()> {
    let local = Path::new(".tools/bin/yt-dlp").canonicalize().ok();
    let bin = local.as_deref().and_then(Path::to_str).unwrap_or("yt-dlp");
    command(
        dir,
        bin,
        &[
            "--ignore-config",
            "--js-runtimes",
            "node",
            "--no-playlist",
            "--no-simulate",
            "--print-to-file",
            "before_dl:%(title)s",
            "source-title",
            "--max-filesize",
            "300M",
            "--match-filters",
            "duration <= 600 & !is_live",
            "-f",
            "bv*[height<=720]+ba/b[height<=720]",
            "-o",
            "input",
            "--",
            url,
        ],
    )
    .await?;
    if !dir.join("input").exists() {
        let f = fs::read_dir(dir)?
            .flatten()
            .find(|f| {
                matches!(
                    f.file_name().to_str(),
                    Some("input.mp4" | "input.mkv" | "input.webm")
                )
            })
            .context("Video unavailable or longer than 10 minutes")?;
        fs::rename(f.path(), dir.join("input"))?;
    }
    Ok(())
}
pub async fn convert(dir: &Path) -> Result<()> {
    if !dir.join("video.mp4").exists() {
        let scale = "scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=25";
        command(
            dir,
            "ffmpeg",
            &[
                "-loglevel",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-i",
                "input",
                "-map",
                "0:v:0",
                "-map",
                "0:a:0",
                "-vf",
                scale,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "23",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-ac",
                "2",
                "-t",
                "601",
                "-movflags",
                "+faststart",
                "video.mp4",
            ],
        )
        .await?;
    }
    if dir.join("input").exists() {
        fs::remove_file(dir.join("input"))?;
    }
    Ok(())
}
pub async fn prepare(dir: &Path) -> Result<u64> {
    convert(dir).await?;
    command(
        dir,
        "ffmpeg",
        &[
            "-loglevel",
            "error",
            "-i",
            "video.mp4",
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "work/audio.wav",
            "-vf",
            "fps=1:start_time=0,scale=640:-2",
            "-q:v",
            "3",
            "work/frame%04d.jpg",
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-f",
            "s16le",
            "pcm",
        ],
    )
    .await?;
    let root = dir.to_owned();
    let end = tokio::task::spawn_blocking(move || analyse(&root)).await??;
    fs::remove_file(dir.join("pcm"))?;
    Ok(end)
}
pub fn analyse(dir: &Path) -> Result<u64> {
    let bytes = fs::read(dir.join("pcm"))?;
    let samples: Vec<_> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|p| i16::from_le_bytes([p[0], p[1]]) as f32 / 32768.)
        .collect();
    let end = (samples.len() / 16) as u64;
    ensure!(
        (1000..=600100).contains(&end),
        "Choose a video between 1 second and 10 minutes long"
    );
    let rms = |x: &[f32]| (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt();
    let mut wave: Vec<_> = samples
        .chunks(samples.len().div_ceil(2200))
        .map(rms)
        .collect();
    let max = wave.iter().copied().fold(0.001, f32::max);
    for v in &mut wave {
        *v = (*v / max).sqrt();
    }
    fs::write(dir.join("wave.json"), serde_json::to_vec(&wave)?)?;
    let mut out = BufWriter::new(fs::File::create(dir.join("work/peaks.txt"))?);
    let fft = FftPlanner::new().plan_fft_forward(8192);
    let mut buf = vec![Complex32::default(); 8192];
    for (i, s) in samples.windows(1600).step_by(800).enumerate() {
        buf.fill(Complex32::default());
        for (k, v) in s.iter().enumerate() {
            buf[k].re = v * (std::f32::consts::PI * k as f32 / 1600.).sin().powi(2);
        }
        fft.process(&mut buf);
        let mag = |k: usize| buf[k].norm_sqr();
        let mut peaks: Vec<_> = (30..800)
            .filter(|&k| mag(k) > mag(k - 1) && mag(k) > mag(k + 1) && mag(k) > 0.1)
            .collect();
        peaks.sort_by(|&a, &b| mag(b).total_cmp(&mag(a)));
        write!(out, "{} {:.3}", i * 50, rms(s))?;
        for k in peaks.into_iter().take(7) {
            write!(
                out,
                " {:.1}",
                69. + 12. * (k as f32 * 16000. / 8192. / 440.).log2()
            )?
        }
        writeln!(out)?;
    }
    Ok(end)
}
#[test]
fn links() {
    assert!(youtube("https://youtu.be/123456789ab?t=4").is_ok());
    assert!(youtube("https://youtube.com/watch?v=123456789ab").is_ok());
    assert!(youtube("https://example.com/watch?v=123456789ab").is_err());
}
