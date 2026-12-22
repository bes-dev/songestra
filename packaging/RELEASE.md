# macOS release checklist

## Local candidate

Run `packaging/release.sh beta` on an Apple Silicon Mac with Xcode, Rust, Python 3, Node, npm and an FFmpeg build with libx264. The build obtains alphaTab's readable distribution from a checksum-pinned npm archive and collects third-party notices from the locked Cargo graph. It runs the Rust, JavaScript and native WebKit suites, creates an ad hoc signed DMG and verifies the checksum and app signature from a read-only mount. The smoke test uses a separate temporary library and generated camera and microphone streams.

The target is macOS 14.4 or newer on arm64. Verify the minimum OS on actual hardware before claiming compatibility. Gatekeeper may block downloaded beta copies. Label the ad hoc signature and lack of notarization wherever the beta is offered.

The existing developer build remains available through `packaging/build.sh`. Only this developer build contains the downloaded yt-dlp executable. Release images use external tools. See [the user guide](ReadMe.txt) and [privacy information](Privacy.txt). Use Help → System check on a new installation.

## Before public distribution

- Approve the product name and review similar marks in the intended markets. Retain the existing bundle identifier, WebKit origin and data directory for upgrades unless an explicit migration is tested.
- Review third-party attribution, included source, demo media rights and the privacy statement. Confirm support contact and distribution terms.
- Test on a clean Mac with no optional tools, then with the documented setup. Check offline editing, GP and PDF export, account sign-in, model availability, a permitted video import, recording permission prompts, opt-out and task cancellation.
- Test upgrading from build 11 with an existing library. Confirm only one copy is running and that drafts, playback position and recordings survive the upgrade.
- Increment CFBundleVersion before each public build. Match CFBundleShortVersionString to Cargo.toml.
- Set SIGN_IDENTITY to the exact Developer ID Application identity and NOTARY_PROFILE to an existing notarytool keychain profile. Do not store credentials in this repository.
- With authorization to submit the signed image to Apple, run `packaging/release.sh distribution`. This signs with Hardened Runtime and timestamping, submits the DMG to Apple, staples and validates the ticket, runs Gatekeeper assessment and verifies the mounted app. Artifacts stay under target/distribution. The script never publishes to GitHub.
- Verify the downloaded, quarantined DMG on a separate Mac, including launch offline, before publishing the checksum and release notes.

## Windows, Linux and the beta download site

Run from the root of the checkout. The builder needs Docker with Linux containers and cross-architecture emulation, Cargo, Python 3, npm and Node.js. The macOS step needs a Mac. Keep the four archives on the same release version. Replace the first command with a copy of the corresponding beta DMG and its checksum if the Mac builds separately. Run tests/sharing.mjs with Node to regenerate the example in that case.

```sh
packaging/release.sh beta
packaging/portable.sh linux-arm64
packaging/portable.sh linux-x64
packaging/portable.sh windows-x64
python3 packaging/site.py
python3 -m http.server 3799 -b 127.0.0.1 -d target/site
```

The Windows ZIP includes WebView2Loader.dll and requires the Edge WebView2 Evergreen Runtime. The cross-build produces an unsigned x64 executable. Validate on a native Windows machine before announcing support, including the installer prerequisites, PATH discovery, media permissions, playback, file export and upgrade. The Linux smoke test uses Xvfb and generated camera and microphone streams. Verify on a physical desktop as well.

The beta generator checks package contents, emits SHA-256 files and verifies internal links. Serve only the contents of target/site, or unpack the generated Songestra-site ZIP at the chosen static host. Do not expose the repository, development server, private library or build cache. The beta page labels unsigned and unnotarized packages explicitly. The site generator does not publish or submit files. Use the reviewed signed artifacts and update those labels before production publication.
