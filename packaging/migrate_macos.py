"""Copy an existing Songestra installation to its new macOS app identity once.

Run with both versions closed, before the first launch under the new ID.
The old profile remains untouched. Existing destinations are never merged.
"""
import argparse
import filecmp
import json
from pathlib import Path
import plistlib
import re
import shutil
import socket
import tempfile


def copy_checked(source, target):
    if source.is_symlink() or any(p.is_symlink() for p in source.rglob("*")):
        raise ValueError(f"Unexpected symlink in {source}")
    shutil.copytree(source, target)
    for path in source.rglob("*"):
        if path.is_file() and not filecmp.cmp(
            path, target / path.relative_to(source), shallow=False
        ):
            raise IOError(f"Copy verification failed for {path.name}")


def build_profile(source, target):
    # WebKit hashes directory names using this profile salt. Only bring the
    # production loopback origin, never another profile or smoke-test data.
    target.mkdir()
    shutil.copy2(source / "salt", target / "salt")
    port = (3740).to_bytes(2, "little")
    matches = [
        f for f in source.glob("*/*/origin")
        if b"127.0.0.1\x01" + port in f.read_bytes()
    ]
    if len(matches) != 1:
        raise ValueError("Cannot identify a unique production WebKit origin")
    origin = matches[0]
    dest = target / origin.parent.relative_to(source)
    dest.mkdir(parents=True)
    shutil.copy2(origin, dest)
    for name in ("IndexedDB", "LocalStorage"):
        folder = origin.parent / name
        if folder.is_dir():
            copy_checked(folder, dest / name)


def migrate(old_app, old_data, library):
    old = plistlib.loads((old_app / "Contents/Info.plist").read_bytes())
    new = plistlib.loads(Path(__file__).with_name("Info.plist").read_bytes())
    previous = old["CFBundleIdentifier"]
    if not re.fullmatch(r"[a-zA-Z0-9.-]+", previous) or old["CFBundleName"] != new["CFBundleName"]:
        raise ValueError("Choose a previous Songestra.app")
    if previous == new["CFBundleIdentifier"]:
        raise ValueError("This app already uses the new identifier")
    if not (old_data / "data").is_dir():
        raise ValueError("Choose the previous application support directory")
    for path in old_data.glob("data/*/status.json"):
        job = json.loads(path.read_bytes())
        if job["stage"] != "ready" and not job.get("error"):
            raise ValueError("Finish pending jobs before migration")
    for port in (3738, 3739, 3740):
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                raise ValueError("Quit the app and any desktop tests first")

    def webkit(identifier):
        return library / "WebKit" / identifier / "WebsiteData/Default"

    dest = library / "Application Support" / new["CFBundleName"]
    profile = webkit(new["CFBundleIdentifier"])
    if dest.exists() or profile.exists():
        raise FileExistsError("Destination exists. Refusing to overwrite an existing profile.")
    with tempfile.TemporaryDirectory(dir=library) as staging:
        work = Path(staging)
        copy_checked(old_data, work / "library")
        source = webkit(previous)
        if source.exists():
            build_profile(source, work / "profile")
            profile.parent.mkdir(parents=True, exist_ok=True)
        dest.parent.mkdir(parents=True, exist_ok=True)
        (work / "library").rename(dest)
        try:
            if source.exists():
                (work / "profile").rename(profile)
        except OSError:
            dest.rename(work / "library")
            raise
    print("Copied and verified Songestra data. The previous installation remains available.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous_app", type=Path)
    parser.add_argument("previous_data", type=Path)
    args = parser.parse_args()
    migrate(args.previous_app, args.previous_data, Path.home() / "Library")
