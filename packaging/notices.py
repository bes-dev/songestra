"""Bundle dependency notices from the exact Cargo resolution and local patches."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
packages = json.loads(subprocess.check_output([
    "cargo", "metadata", "--locked", "--offline", "--format-version", "1",
    "--filter-platform", sys.argv[2] if len(sys.argv)>2 else "aarch64-apple-darwin",
]))["packages"]
texts = {}
for p in packages:
    if p["source"] is None:
        continue
    root = Path(p["manifest_path"]).parent
    files = [f for f in root.iterdir() if f.is_file() and f.name.lower().startswith(
        ("license", "licence", "notice", "copying", "copyright"))]
    if not files and p["repository"] == "https://github.com/madsmtm/objc2":
        files = [Path("packaging/notices/objc2.md")]
    for repo in ["wravery/webview2-rs","OpenByteDev/dlopen2"]:
        if not files and p["repository"] == "https://github.com/" + repo:
            files = [Path("packaging/notices") / (repo.split("/")[1]+".txt")]
    if not files:
        raise SystemExit("Missing license file for " + p["name"])
    title = f"{p['name']} {p['version']} ({p['license']})"
    for f in sorted(files):
        texts.setdefault(f.read_text().strip(), []).append(title)
    if p["license"] == "MPL-2.0":
        shutil.copytree(root, out / p["name"], dirs_exist_ok=True,ignore=shutil.ignore_patterns(".cargo*"))

with (out / "Rust notices.txt").open("w") as stream:
    for text, crates in texts.items():
        print("\n".join(crates), text, "=" * 70, sep="\n\n", file=stream)

archive = Path(".tools/coderline-alphatab-1.9.0.tgz")
if not archive.exists():
    subprocess.run(["npm", "pack", "@coderline/alphatab@1.9.0", "--ignore-scripts",
                    "--silent", "--pack-destination", ".tools"], check=True)
if hashlib.sha256(archive.read_bytes()).hexdigest() != "e9e9b795f9803fda6cf00c0e6c8cb412c6e1033fb7979fc1bc40c1e1ecccaf35":
    raise SystemExit("Unexpected alphaTab package")
with tarfile.open(archive) as tar:
    code = tar.extractfile("package/dist/alphaTab.js").read()
source = out / "alphaTab.js"
source.write_bytes(code)
subprocess.run(["node", "patches/alphatab.mjs", str(source)], check=True)
shutil.copy("patches/alphatab.mjs", out)
shutil.copy("static/alphatab/LICENSE", out / "alphaTab-LICENSE.txt")
shutil.copy("static/alphatab/font/Bravura-OFL.txt", out)
shutil.copy("static/alphatab/soundfont/LICENSE", out / "Sonivox.txt")
shutil.copy("static/LUCIDE-LICENSE", out / "Lucide.txt")
shutil.copy("static/OFL.txt", out / "Manrope-OFL.txt")
print(f"Collected notices for {len(packages)-1} Rust packages and the player assets.")
