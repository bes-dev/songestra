use crate::{
    jobs::{Mode, status},
    media,
};
use anyhow::{Context, Result, ensure};
use axum::extract::Multipart;
use serde::{Deserialize, Serialize};
use std::path::Path;
use tokio::{fs, io::AsyncWriteExt};

#[derive(Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Youtube,
    Video,
    Audio,
    Score,
    Image,
    Pdf,
}
#[derive(Serialize, Deserialize)]
struct Source {
    kind: Kind,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    url: Option<String>,
}
#[derive(Serialize, Deserialize)]
pub struct Bundle {
    pub mode: Mode,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub description: String,
    sources: Vec<Source>,
}
impl Bundle {
    fn validate(&mut self) -> Result<()> {
        ensure!(
            matches!(self.mode, Mode::Auto | Mode::Band | Mode::Solo),
            "Select a transcription mode."
        );
        ensure!((1..=8).contains(&self.sources.len()), "Choose 1–8 sources.");
        ensure!(
            self.label.chars().count() <= 120 && self.description.chars().count() <= 600,
            "Shorten the title or notes."
        );
        ensure!(
            matches!(self.sources[0].kind, Kind::Youtube | Kind::Video),
            "Choose a main video to set the timeline."
        );
        for source in &mut self.sources {
            ensure!(
                !source.name.is_empty() && source.name.chars().count() <= 300,
                "Invalid source name."
            );
            if source.kind == Kind::Youtube {
                let url = media::youtube(source.url.as_deref().unwrap_or_default())
                    .context("Use a single YouTube video URL for each link.")?;
                source.name = url.clone();
                source.url = Some(url);
            } else {
                ensure!(source.url.is_none(), "Only YouTube videos may use links.")
            }
        }
        if self.label.trim().is_empty() {
            self.label = self.sources[0].name.clone()
        }
        Ok(())
    }
    pub async fn read(dir: &Path) -> Result<Self> {
        Ok(serde_json::from_slice(
            &fs::read(dir.join("sources.json")).await?,
        )?)
    }
    pub async fn receive(dir: &Path, mut form: Multipart) -> Result<Self> {
        let header = form.next_field().await?.context("Missing source list")?;
        ensure!(header.name() == Some("manifest"), "Missing source list");
        let mut manifest = Vec::new();
        let mut header = header;
        while let Some(bytes) = header.chunk().await? {
            ensure!(
                manifest.len() + bytes.len() <= 32768,
                "Source list too large"
            );
            manifest.extend(bytes);
        }
        drop(header);
        let mut bundle: Self = serde_json::from_slice(&manifest)?;
        bundle.validate()?;
        for (index, source) in bundle.sources.iter().enumerate() {
            if source.kind == Kind::Youtube {
                continue;
            }
            let mut field = form.next_field().await?.context("Missing file")?;
            ensure!(field.name() == Some("file"), "Unexpected upload");
            let folder = if index == 0 {
                dir.to_path_buf()
            } else {
                dir.join(format!("extra-{index}"))
            };
            fs::create_dir_all(&folder).await?;
            let mut file = fs::File::create(folder.join("input")).await?;
            let max = match source.kind {
                Kind::Video | Kind::Audio => 300,
                _ => 32,
            } * 1024
                * 1024;
            let mut size = 0;
            while let Some(bytes) = field.chunk().await? {
                size += bytes.len();
                ensure!(size <= max, "{} is too large", source.name);
                file.write_all(&bytes).await?;
            }
            ensure!(size > 0, "{} is empty", source.name);
            file.flush().await?;
        }
        ensure!(form.next_field().await?.is_none(), "Unexpected extra file");
        fs::write(dir.join("sources.json"), serde_json::to_vec(&bundle)?).await?;
        Ok(bundle)
    }
    pub fn primary(&self) -> Option<String> {
        self.sources[0].url.clone()
    }
    pub async fn prepare(&self, dir: &Path) -> Result<()> {
        let work = dir.join("work");
        let mut guide = vec![
            serde_json::json!({"role":"primary timeline","name":self.sources[0].name,"folder":"."}),
        ];
        for (index, s) in self.sources.iter().enumerate().skip(1) {
            status(
                dir,
                &format!(
                    "Preparing source {} of {} · {}",
                    index + 1,
                    self.sources.len(),
                    s.name
                ),
                false,
            )?;
            let path = dir.join(format!("extra-{index}"));
            fs::create_dir_all(&path).await?;
            let folder = format!("reference-{index}");
            let out = work.join(&folder);
            fs::create_dir(&out).await?;
            async{
 match s.kind{
 Kind::Youtube|Kind::Video=>{
 if let Some(url)=s.url.as_ref(){media::download(&path,url).await?;}
 fs::create_dir(path.join("work")).await?;
 media::prepare(&path).await?;
 fs::rename(path.join("video.mp4"),path.join("work/performance.mp4")).await?;
 fs::rename(path.join("work"),out.join("media")).await?;
 }
 Kind::Audio=>{
 fs::create_dir(path.join("work")).await?;
 media::command(&path,"ffmpeg",&["-loglevel","error","-protocol_whitelist","file,pipe","-i","input","-vn","-t","601","-ar","16000","-ac","1","work/audio.wav","-vn","-t","601","-ar","16000","-ac","1","-f","s16le","pcm"]).await?;
 let root=path.clone();
 tokio::task::spawn_blocking(move||media::analyse(&root)).await??;
 fs::rename(path.join("work"),out.join("audio")).await?;
 }
 Kind::Score=>{
 let text=fs::read_to_string(path.join("input")).await.context("Expected text notation")?;
 fs::write(out.join("score.txt"),text).await?;
 }
 Kind::Image=>{
 media::command(&path,"ffmpeg",&["-loglevel","error","-protocol_whitelist","file,pipe","-i","input","-frames:v","1","-vf","scale=w='min(iw,2048)':h='min(ih,2048)':force_original_aspect_ratio=decrease","sheet.png"]).await?;
 fs::rename(path.join("sheet.png"),out.join("sheet.png")).await?;
 }
 Kind::Pdf=>{
 media::command(&path,"pdftoppm",&["-scale-to","1700","-jpeg","-l","32","input","page"]).await.context("PDF rendering requires Poppler (pdftoppm) and an unlocked PDF")?;
 let mut files=fs::read_dir(&path).await?;
 let mut pages=0;
 while let Some(f)=files.next_entry().await?{
 if f.path().extension().is_some_and(|ext|ext=="jpg"){fs::rename(f.path(),out.join(f.file_name())).await?;pages+=1;}
 }
 ensure!(pages>0,"No readable PDF pages");
 }
 }
 Ok::<_,anyhow::Error>(())
 }.await.with_context(||format!("Could not prepare {}",s.name))?;
            guide.push(
                serde_json::json!({"role":"reference","kind":s.kind,"name":s.name,"folder":folder}),
            );
        }
        let info =
            serde_json::json!({"sources":guide,"song":self.label,"musical_notes":self.description});
        fs::write(work.join("sources.json"), serde_json::to_vec_pretty(&info)?).await?;
        Ok(())
    }
}

#[test]
fn validate_source_order() {
    let mut bundle:Bundle=serde_json::from_str(r#"{"mode":"auto","sources":[{"kind":"pdf","name":"book.pdf"},{"kind":"youtube","url":"https://youtu.be/abcd1234XYZ?t=23","name":"a"}]}"#).unwrap();
    assert!(bundle.validate().is_err());
    bundle.sources.swap(0, 1);
    bundle.validate().unwrap();
    assert_eq!(
        bundle.primary().unwrap(),
        "https://www.youtube.com/watch?v=abcd1234XYZ"
    );
}
