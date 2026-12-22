"""Build a self-contained app folder from a release binary and the pinned assets."""
from pathlib import Path
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile

parser = argparse.ArgumentParser()
parser.add_argument("target", choices=["x86_64-pc-windows-gnu", "x86_64-unknown-linux-gnu", "aarch64-unknown-linux-gnu"])
parser.add_argument("binary", type=Path)
args = parser.parse_args()
target = args.target
windows = "windows" in target
arch = "arm64" if target.startswith("aarch64") else "x64"
version = re.search(r'^version = "([^"]+)"', Path("Cargo.toml").read_text(), re.M)[1]
out = Path("target/beta")
out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory(dir=out) as folder:
    root = Path(folder) / "Songestra"
    root.mkdir()
    exe = root / ("Songestra.exe" if windows else "songestra")
    shutil.copyfile(args.binary, exe)
    exe.chmod(0o755)
    with exe.open("rb") as f:
        header = f.read(1024)
    if windows:
        pointer = int.from_bytes(header[60:64], "little")
        if header[pointer:pointer+6] != b"PE\0\0\x64\x86":
            raise ValueError("Expected Windows x64")
        deps = json.loads(subprocess.check_output(["cargo","metadata","--offline","--locked","--format-version","1","--filter-platform",target]))
        webview = next(p for p in deps["packages"] if p["name"]=="webview2-com-sys")
        shutil.copy(Path(webview["manifest_path"]).parent / "x64/WebView2Loader.dll",root)
    elif not header.startswith(b"\x7fELF") or header[18] != (183 if arch=="arm64" else 62):
        raise ValueError("Wrong Linux machine type")
    shutil.copytree("static",root/"static",ignore=shutil.ignore_patterns(".DS_Store"))
    for name in ["Privacy.txt","Setup.txt"]:
        shutil.copy(Path("packaging") / name,root)
    subprocess.run([sys.executable,"packaging/notices.py",str(root/"Notices"),target],check=True)
    shutil.copy("LICENSE",root/"Notices/Songestra-LICENSE.txt")
    # Cargo source archives can have normalized times before the ZIP epoch.
    for entry in root.rglob("*"):
        if entry.stat().st_mtime < 347155200:
            entry.touch()
    platform = "windows" if windows else "linux"
    print(shutil.make_archive(str(out / f"Songestra-{version}-beta-{platform}-{arch}"),"zip" if windows else "gztar",folder,"Songestra"))
