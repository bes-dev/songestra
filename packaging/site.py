"""Produce a host-independent, versioned static beta site from verified archives."""
from pathlib import Path
import hashlib
import re
import shutil
import tarfile
import zipfile

version=re.search(r'^version = "([^"]+)"',Path("Cargo.toml").read_text(),re.M)[1]
prefix=f"Songestra-{version}-beta-"
files=[
 ("arm64.dmg","macOS · Apple Silicon","14.4 or newer. Local test build, not notarized. Gatekeeper may block it."),
 ("windows-x64.zip","Windows · x64","Requires WebView2. Unsigned, experimental build. Extract the whole ZIP."),
 ("linux-x64.tar.gz","Linux · x64","Debian 13 or compatible. Requires GTK 3, WebKitGTK 4.1 and GStreamer."),
 ("linux-arm64.tar.gz","Linux · ARM64","For ARM-based Linux desktops with GTK 3, WebKitGTK 4.1 and GStreamer.")
]
out=Path("target/site")
bundle=out/"downloads"
bundle.mkdir(parents=True,exist_ok=True)
expected=set()
rows=[]
for suffix,os,info in files:
    name=prefix+suffix
    archive=Path("target/beta")/name
    if name.endswith(".zip"):
        with zipfile.ZipFile(archive) as z:
            if z.testzip() or not all("Songestra/"+f in z.namelist() for f in ["Songestra.exe","WebView2Loader.dll","static/index.html"]):
                raise ValueError(name)
    if name.endswith(".gz"):
        with tarfile.open(archive) as t:
            if not t.getmember("Songestra/songestra").mode & 0o111 or not t.getmember("Songestra/static/index.html"):
                raise ValueError(name)
    sha=hashlib.sha256(archive.read_bytes()).hexdigest()
    if name.endswith(".dmg") and sha!=Path(str(archive)+".sha256").read_text().split()[0]:
        raise ValueError("Mac image hash differs")
    expected.update([name,name+".sha256"])
    shutil.copy(archive,bundle/name)
    (bundle/(name+".sha256")).write_text(f"{sha}  {name}\n")
    rows.append(f'<div class="file"><div><b>{os}</b><small>{info}</small></div><a href="downloads/{name}.sha256">SHA-256</a><a download class="button" href="downloads/{name}">↓ {suffix.split(".",1)[1].upper()} · {archive.stat().st_size/1048576:.1f} MB</a></div>')
for path in bundle.glob("Songestra-*"):
    if path.name not in expected:
        path.unlink()
for source,dest in [("static/icon.svg","icon.svg"),("static/OFL.txt","OFL.txt"),("static/manrope.ttf","manrope.ttf"),("target/lessons/video.html","lesson.html"),("packaging/Setup.txt","setup.txt"),("packaging/Privacy.txt","privacy.txt"),("site/player.png","player.png"),("site/site.css","site.css")]:
    shutil.copy(source,out/dest)
html=Path("site/index.html").read_text().replace("__VERSION__",version).replace("__DOWNLOADS__","\n".join(rows))
for url in re.findall(r'(?:href|src)="(?!#)([^"]+)"',html):
    if not (out/url).is_file():
        raise FileNotFoundError(url)
(out/"index.html").write_text(html)
print(shutil.make_archive("target/Songestra-site-"+version,"zip",out))
