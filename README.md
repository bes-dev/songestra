# Songestra

**Cursor for musicians.**

[Walkthrough and downloads](https://bes-dev.com/songestra/) · [GitHub Releases](https://github.com/bes-dev/songestra/releases)

Songestra is a desktop workspace for learning songs on guitar, bass, piano, banjo, harmonica and drums. Open a score or transcribe a performance, edit individual parts, then play along with the video. Record a take to compare it with the original or ask for feedback on a particular phrase.

The player, editor and score exports work offline without an account. AI transcription, chat and coaching are optional.

![Songestra playing Amber Skies with the original video, interactive fretboard and synchronized tab](site/player.png)

[Installation guide](packaging/Setup.txt) · [Privacy](packaging/Privacy.txt) · [Release guide](packaging/RELEASE.md)

## Install the desktop beta

| Platform | Package | Setup |
| --- | --- | --- |
| macOS 14.4 or newer, Apple Silicon | DMG | Drag Songestra into Applications. The beta has an ad hoc signature and is not notarized. |
| Windows x64 | ZIP | Extract the entire folder and run `Songestra.exe`. Requires WebView2 Evergreen. This unsigned build is experimental. |
| Linux x64 and ARM64 | TAR.GZ | Extract the archive and run `./songestra`. Requires GTK 3, WebKitGTK 4.1 and GStreamer codecs. See the installation guide for Debian packages. |

If you are upgrading an existing Mac installation from before 0.11.2, see [Library and upgrades](#library-and-upgrades) before the first launch.

## Requirements and AI setup

Open **Help → System check** to see which tools Songestra can find.

| Feature | Requirements |
| --- | --- |
| Local scores, playback, editing and export | The desktop app and the platform requirements above |
| Recording, video conversion and clip extraction | FFmpeg with libx264 |
| YouTube import | yt-dlp, Node.js and FFmpeg |
| Reading reference PDFs | Poppler with pdftoppm |
| Transcription, Ask AI and take feedback | Node.js with npm, Codex CLI, the Codex ACP adapter and a ChatGPT account with access to `gpt-6.3-astra` |

1. Install [Node.js LTS](https://nodejs.org/en/download), then run:

   ```sh
   npm install -g @openai/codex @agentclientprotocol/codex-acp
   codex --version
   codex-acp --version
   codex login
   ```

2. Complete ChatGPT sign-in in the browser. Ensure the npm global binaries are on your PATH, then restart Songestra.
3. Open **Account** to check connection and quota. Use **Transcribe video** for a new arrangement or **Ask AI** on an open score. Songestra starts the ACP agent itself for each conversation or job.

[Codex setup](https://developers.openai.com/codex/cli/) · [Codex ACP adapter](https://github.com/agentclientprotocol/codex-acp) · [Platform-specific installation](packaging/Setup.txt)

## Try a song

1. Open **Amber Skies** in Library to try synchronized video, or **Touch & Tone** to explore guitar, bass and drums. **Open tabs** accepts GP, MusicXML, alphaTex and ASCII tabs. **New score** starts a blank arrangement.
2. Select a track. Check other tracks to display them alongside it. **M** mutes a track and **S** solos it. Choose **Tab only**, **Notes + tab** or **Notes only** beside Follow. Songestra remembers this choice for each song.
3. Double-click the video for full screen. **Fretboard** shows the current fingering. Click a fret to jump to the next matching note. Use the zoom button on the video to enlarge the player's hands.
4. Choose **Original** for the recording, **Synth** for the score, or **Mix** to hear both. The sliders beside Fretboard open balance, sync, guitar tone and echo controls. If the synth stalls while starting, Songestra can switch audio output and preserve your position and loop. Press Play again after Audio restored. Use **Song settings → Restart audio** to reconnect after a device change.
5. Drag across beats or Shift-drag the waveform to select a passage. Use **One bar** to isolate a measure, **A** and **B** for a loop, or **Practice** to rehearse with the other parts or just the click. Speed ranges from 25% to 200%. **Count-in** offers Off, one bar or two bars in every playback mode. It is shared with Practice and Record and also appears in exported HTML lessons. It runs once at the start of playback.

| Shortcut | Action |
| --- | --- |
| Space | Play, pause or stop a take |
| `[` and `]` | Previous and next bar |
| Comma and period | Step back or forward one video frame |
| Shift + comma or period | Jump two seconds |
| Cmd/Ctrl + J | Open Ask AI for this song |
| Shift + M | Mark the current moment for review |
| Cmd/Ctrl + Z or Cmd/Ctrl + Shift + Z | Undo or redo |
| Esc | Exit full screen or close the current panel |

## Play along with another instrument

Use **Auto-detect instruments** when importing a performance. Select a track to open its view. You can also use **Tracks → Add instrument** to start a part.

| Track | Score view | Practice controls |
| --- | --- | --- |
| Piano and other pitched parts | Standard notation | Full 88-key keyboard (A0–C8) with the current notes highlighted. Click a key to jump to its next occurrence. |
| Drum kit | Percussion notation | Hit groups light up together, such as kick and hi-hat. Click a pad to find the next hit. |
| Bass guitar | Bass tabs or standard notation | Dedicated bass fretboard. Add four-string (EADG) or five-string (BEADG) bass from the track menu. Alternate tunings are supported. |
| Banjo and other fretted parts | Tabs, notation or both | Fretboard with the track’s actual tuning. Five-string banjo has an open-G preset. |
| Diatonic harmonica | Ten-hole Richter tab | Choose the key of your instrument. Read bare hole numbers for blow and a minus sign for draw. Chords share one symbol, bends use primes, and beat lines mark timing. Full screen follows playback along one horizontal line. Hover a dotted tab symbol for alternate positions. Switch to Notes only for standard notation. |

The views follow the selected track in the normal and full-screen players. Songestra uses the pitches and hits in the score. Harmonica positions are mapped from pitch when the transcription has no position annotation. The tab indicates an assumed key and flags pitches that are unavailable on the selected harmonica. It does not infer a pianist’s hands or fingering, a drummer’s sticking, or the key of a harmonica from pitches alone.

## Transcribe a performance

Choose **Transcribe video** and supply a YouTube link or local video. **Add sources** accepts up to eight inputs including additional recordings, sheet images, PDFs, GP, MusicXML, alphaTex or text. The main video provides the timeline. Use material you have permission to process and share.

- **Auto-detect instruments** keeps the melody, bass and chords of a solo fingerstyle performance together.
- **Solo guitar** asks for a single playable arrangement.
- **Split for practice** requests complementary parts that can be studied separately.

Check **Queue** for elapsed time, activity and cancellation. You can play another song while analysis runs. Keep Songestra open until the job finishes. System notifications are optional on macOS. A finished job never changes the open song automatically.

One queued analysis runs at a time with a 30-minute timeout. A source batch accepts up to 1 GB of files. Individual recordings are limited to 300 MB and ten minutes, documents to 32 MB. PDF input uses the first 32 pages. Transcriptions estimate the parts and timing. Review fast runs, inner voices and articulations against the recording.

## Edit and check a passage

Click a string, type a fret and use the arrow keys to move. Backspace removes a note. **Edit** opens rhythm and bar commands. **Techniques** changes individual notes or whole beats, including slides, bends, vibrato, strums and percussion. Use the tuning control to change open strings, transpose or adjust capo. Review octave shifts and any lost notes before applying.

**Merge / split** separates a part by pitch or string, or combines compatible fretted tracks. Merging requires matching tuning, capo, bars, voices and beat durations. Resolve string conflicts before applying. Changing the number of bars can temporarily disable video sync.

**Ask AI** uses the selected track and bars. Press **Check** to attach up to eight moments with comments. When you send, a marked video request includes short clips with context. Attaching the full source explicitly shares the entire video. You can also attach up to four recordings. Dictation depends on the system or browser.

Review proposals with **Before**, **After** and, when available, **Original**. You can exclude individual bars, save a separate score, discard changes or apply them in one undo step. Structural track changes are reviewed together. If the score changes while a request is running, refresh the proposal before applying it.

## Record and review

Choose **Record** to check your framing and select a count-in. Headphones help keep the backing track out of the microphone. Turn off **AI feedback** before recording to keep the take local. **Record + analyze** requests feedback after saving. **Compare with original video** adds the source to the analysis.

The take ends at the end of the selected passage or when you press Stop. Open **Takes** to compare attempts, replay individual bars and return to practice. Feedback can identify a playing issue, a possible transcription error or an uncertain result. Verify suggestions by ear. A saved take includes a snapshot of the arrangement and approximate bar timing.

## Export and share

| Export | Contents |
| --- | --- |
| GP7 | Editable arrangement with all tracks and supported techniques |
| PDF | Visible tracks in the selected notation, with timestamps for linked video |
| MIDI format 1 | Selected part or full arrangement |
| Offline HTML | Interactive score, embedded sound, a downloadable GP copy and optional original video |

Choose **Export → Share offline HTML** to create a single file. The recipient can open it in a desktop browser, switch notation, change speed, solo parts and loop passages. No installation or sign-in is required. Video is opt-in. Base64 encoding adds about one third to the media size. Chat history and practice takes are excluded.

## Library and upgrades

| System | Application data |
| --- | --- |
| macOS | `~/Library/Application Support/Songestra` |
| Windows | `%LOCALAPPDATA%\Songestra` |
| Linux | `$XDG_DATA_HOME/Songestra` or `~/.local/share/Songestra` |

Jobs, media, takes and feedback live in the `data` subdirectory. The webview profile contains IndexedDB drafts, song positions, settings and local chat history. Back up both before moving an installation. Export important scores separately. Removing a song does not delete independent exports or saved takes.

**Mac upgrade from an earlier application ID.** Quit both versions. Before replacing the previously installed Songestra.app or opening the new version, run the following command from this checkout. Supply the previous Application Support folder containing `data`.

```sh
python3 packaging/migrate_macos.py "/path/to/previous/Songestra.app" "/path/to/previous/data-folder"
```

The helper copies and verifies the library and the production WebKit origin. It leaves the original files in place and refuses to overwrite an existing destination. The editor imports compatible drafts on the first opening of the new database. macOS may ask again for camera, microphone and notification permissions.

## Development

Songestra uses Rust, Axum, Tokio, Tao, Wry and a JavaScript editor built on alphaTab. Use a current Rust toolchain with the native build dependencies for your platform. Node.js is required for the JavaScript tests.

```sh
cargo run --locked
cargo run --locked -- --web
tests/check.sh
```

The first command launches the desktop shell. The second runs the browser development server at `http://127.0.0.1:3737` with its own local library. Desktop playback uses port 3740. The isolated desktop test uses port 3739. These servers are for local use only.

On Apple Silicon, use Xcode, Python 3 and Node.js for packaging. The desktop test uses generated audio and video and a simulated AI response.

```sh
packaging/build.sh
tests/desktop.sh
packaging/release.sh beta
```

For Windows and Linux packages, the direct-download site, signing and verification, follow the [release checklist](packaging/RELEASE.md). The static site is built under `target/site`. The packaging scripts do not publish it.

| Component | Responsibility |
| --- | --- |
| `src/identity.rs`, `src/runtime.rs` | Application identity, startup modes, resources and data locations |
| `src/main.rs`, `src/desktop.rs`, `src/exports.rs` | Local routes, desktop window and export delivery |
| `src/jobs.rs`, `src/media.rs`, `src/sources.rs` | Analysis queue, media processing and source preparation |
| `src/acp.rs`, `src/ask.rs`, `static/ai/` | ACP sessions, scoped MCP tools and proposal review |
| `static/editor/`, `static/player.js`, `static/timeline.js` | Score editing, persistence and synchronized playback |
| `static/share/`, `static/print.js` | Standalone lessons and print layout |

## Credits

- [alphaTab](https://alphatab.net/) 1.9.0, Bravura and Sonivox notices are bundled under `static/alphatab`. The reproducible [integration patch](patches/alphatab.mjs) adjusts the low-pass cutoff and normalizes format labels. Run it with Node after restoring the upstream bundle. Release packages include patched readable source.
- [Lucide](static/LUCIDE-LICENSE) and [Manrope](static/OFL.txt) provide the interface icons and typeface.
- The demo combines a [still photograph from Unsplash](https://images.unsplash.com/photo-1510915361894-db8b60106cb1) with a synthesized exercise.
- [Codex authentication](https://developers.openai.com/codex/auth/), [ACP adapter](https://github.com/agentclientprotocol/codex-acp) and [yt-dlp](https://github.com/yt-dlp/yt-dlp) support optional online workflows.

## License

Songestra's own code is licensed under the [Apache License 2.0](LICENSE).
Bundled dependencies, media and fonts retain their respective licenses and credits.
