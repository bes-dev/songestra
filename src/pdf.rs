use anyhow::Result;
use pdf_writer::{Content, Finish, Name, Pdf, Rect, Ref};
use serde::Deserialize;
use std::collections::HashMap;
use std::fmt::Write;
use svg2pdf::usvg;

fn label(text: &str, limit: usize) -> String {
    text.chars()
        .filter(|c| !c.is_control())
        .take(limit)
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
#[derive(Deserialize)]
pub struct Sheet {
    title: String,
    subtitle: String,
    systems: Vec<System>,
}
#[derive(Deserialize)]
struct System {
    width: f32,
    height: f32,
    svg: String,
    labels: Vec<(f32, String)>,
}
pub fn render(sheet: &Sheet) -> Result<Vec<u8>> {
    anyhow::ensure!(
        !sheet.systems.is_empty() && sheet.systems.len() <= 1500,
        "invalid page count"
    );
    let mut opt = usvg::Options::default();
    opt.image_href_resolver.resolve_string = Box::new(|_, _| None);
    opt.fontdb_mut()
        .load_font_data(include_bytes!("../packaging/Manrope-Bold.ttf").to_vec());
    opt.fontdb_mut()
        .load_font_data(include_bytes!("../packaging/Bravura.otf").to_vec());
    let mut pdf = Pdf::new();
    let mut alloc = Ref::new(1);
    let catalog = alloc.bump();
    let pages = alloc.bump();
    pdf.catalog(catalog).pages(pages);
    let mut ids = Vec::new();
    let mut pages_svg = vec![];
    let mut page = String::new();
    let mut top = 0.;
    for system in &sheet.systems {
        anyhow::ensure!(
            system.width > 0. && system.height > 0. && !system.svg.contains("href"),
            "invalid system"
        );
        let scale = (535. / system.width).min(675. / system.height);
        let h = scale * system.height;
        if page.is_empty() || top + h + 22. > 796. {
            if !page.is_empty() {
                page.push_str("</svg>");
                pages_svg.push(page)
            }
            page = format!(
                r##"<svg xmlns="http://www.w3.org/2000/svg" width="595" height="842" font-family="Manrope" fill="#17243a">
 <text x="30" y="40" font-size="16">{}</text>
 <text x="30" y="60" font-size="10">{}</text>
 <text x="565" y="40" font-size="12" text-anchor="end" fill="#bb421f">Songestra</text>
 <text x="565" y="816" text-anchor="end" font-size="9">{}</text>"##,
                label(&sheet.title, 41),
                label(&sheet.subtitle, 85),
                pages_svg.len() + 1
            );
            top = 82.;
        }
        write!(
            page,
            r#"<g transform="translate(30 {top}) scale({scale})">{}</g>"#,
            system.svg
        )?;
        top += h;
        for (x, caption) in &system.labels {
            write!(
                page,
                r##"<text x="{}" y="{}" fill="#55667c" font-size="8">{}</text>"##,
                30. + x * scale,
                top + 6.,
                label(caption, 20)
            )?;
        }
        top += 28.;
    }
    page.push_str("</svg>");
    pages_svg.push(page);
    for svg in pages_svg {
        let tree = usvg::Tree::from_str(&svg, &opt)?;
        let (chunk, id) =
            svg2pdf::to_chunk(&tree, Default::default()).map_err(|e| anyhow::anyhow!("{e:?}"))?;
        let mut map = HashMap::new();
        let chunk = chunk.renumber(|old| *map.entry(old).or_insert_with(|| alloc.bump()));
        let pid = alloc.bump();
        let stream = alloc.bump();
        ids.push(pid);
        let mut p = pdf.page(pid);
        p.parent(pages)
            .media_box(Rect::new(0., 0., 595., 842.))
            .contents(stream);
        let name = Name(b"Tab");
        p.resources().x_objects().pair(name, map[&id]);
        p.finish();
        let mut content = Content::new();
        content
            .transform([595., 0., 0., 842., 0., 0.])
            .x_object(name);
        pdf.stream(stream, &content.finish());
        pdf.extend(&chunk);
    }
    pdf.pages(pages)
        .kids(ids.iter().copied())
        .count(ids.len() as i32);
    Ok(pdf.finish())
}
#[test]
fn export_demo() {
    let s = Sheet {
        title: "A & B".into(),
        subtitle: "Guitar".into(),
        systems: vec![System {
            width: 800.,
            height: 240.,
            labels: vec![(22., "1 · 0:00".into())],
            svg: r#"<path stroke="black" d="M5 5h100"/>"#.into(),
        }],
    };
    assert!(render(&s).unwrap().starts_with(b"%PDF"));
}
