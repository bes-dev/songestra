import "./precision.js";
import { systemCheck } from "./setup.js";
import { assistant } from "./ai/chat.js";
import { capture, bindCapture } from "./capture.js";
import { stage } from "./stage.js";
import { $, node, dialog, modal, content, action, notice } from "./ui.js";
import { request, json } from "./io.js";
import { account, refreshAccount, showAccount } from "./account.js";
import { sourceDialog, isReference } from "./sources.js";
import { bindQueue, queued, showQueue, markRead } from "./queue.js";
import { bindLibrary } from "./library.js";
import { openData, catalog } from "./projects.js";
import { player } from "./player.js";
import { studioApi } from "./editor/studio.js";
import { practice } from "./practice.js";
import {
  bindCoach,
  take,
  compare,
  reference,
  preview,
  useRecording,
  openTake,
  showLocal,
} from "./coach.js";

let navigation = 0;
const library = bindLibrary({
  open: openProject,
  openRecording,
  removed(id) {
    if (studioApi.id === id) {
      studioApi.forget(id);
      player.clear();
      $("currentSong").hidden = true;
    }
  },
});
function page(name) {
  if (capture.busy()) {
    notice("Stop recording before leaving the song.");
    return false;
  }
  assistant.close();
  stage.close();
  capture.close();
  navigation++;
  notice();
  if (name !== "studio") {
    player.pause();
    practice.leave();
  }
  if (name !== "coach") {
    take.pause();
    compare.pause();
  }
  for (const [key, section] of Object.entries({
    home: "home",
    studio: "tabsPage",
    coach: "coachPage",
  }))
    $(section).hidden = key !== name;
  $("lib").classList.toggle("selected", name === "home");
  $("currentSong").classList.toggle("selected", name === "studio");
  $("currentSong").hidden = !player.song;
  if (name === "studio" && player.song)
    requestAnimationFrame(() => studioApi.api.render());
  if (name === "home") library.home();
  window.scrollTo(0, 0);
  return true;
}
function loaded() {
  $("backSong").textContent = "‹ Back to song";
  $("reviewTitle").textContent = studioApi.doc.score.title || "Review take";

  $("currentSong").hidden = false;
  const song = player.song;
  const count = song.history?.filter((h) => h.mode === "take").length || 0;
  $("history").textContent = count ? "Takes (" + count + ")" : "Takes";
  document.title = (studioApi.doc.score.title || "Untitled") + " · Songestra";
}
async function openProject(project) {
  if (!project || capture.busy()) return false;
  if (player.song?.id === project.id) {
    page("studio");
    loaded();
    return true;
  }
  const version = ++navigation;
  try {
    await studioApi.store();
    const { bytes, raw } = await openData(project);
    if (version !== navigation) return;
    practice.leave();
    const previous = $("tabsPage").hidden;
    page("studio");
    if (!player.load(project, bytes, raw, project.position)) {
      const msg = $("notice").textContent;
      if (previous) page("home");
      notice(msg);
      return;
    }
    loaded();
    return true;
  } catch (e) {
    notice("Could not open this song. " + e.message);
  }
}
async function importTab(file) {
  try {
    const bytes = await file.arrayBuffer();
    if (capture.busy()) return;
    practice.leave();
    const previous = $("tabsPage").hidden;
    page("studio");
    if (!player.load({ title: file.name }, bytes, null, {})) {
      const msg = $("notice").textContent;
      if (previous) page("home");
      notice(msg);
      return;
    }
    loaded();
  } catch (e) {
    notice("Could not open tabs. " + e.message);
  }
}
function home() {
  if (page("home")) document.title = "Songestra · Library";
}
$("backHome").onclick = $("lib").onclick = home;
document.querySelector(".brand").onclick = (e) => {
  e.preventDefault();
  home();
};
$("currentSong").onclick = () => page("studio");
$("history").onclick = () => library.history(player.song.id);
$("openTab").onclick = () => $("tabFile").click();
$("tabFile").onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f) importTab(f);
};
$("newTab").onclick = () => {
  practice.leave();
  if (!page("studio")) return;
  const data = new TextEncoder().encode(
    '\\title "Untitled"\n\\tempo 100\n.\n\\track "Acoustic guitar"\n\\staff{score tabs}\n:4 r r r r',
  );
  if (!player.load({ title: "Untitled" }, data, null, {})) return;
  loaded();
  if ($("editStrip").hidden) $("toggleEdit").click();
  $("songInfo").click();
};
async function openRecording(job) {
  if (!page("coach")) return;
  try {
    await openTake(job.id, job.mode);
    $("discuss").hidden = !reference;
    $("discuss").onclick = async (e) => {
      const ref = reference;
      if (await backToSong()) assistant.discuss(job, ref, e?.correction);
    };
    $("reviewTitle").textContent = reference?.title || job.title || "Recording";
    $("backSong").textContent = reference ? "‹ Back to song" : "‹ Library";
  } catch (e) {
    notice(e.message);
  }
}
async function backToSong(original = false) {
  const id =
    reference?.projectId ||
    (reference?.sourceId === "demo"
      ? "video-demo"
      : reference?.sourceId
        ? "media-" + reference.sourceId
        : null);
  if (!id) {
    home();
    return;
  }
  const project = (await catalog()).songs.find((s) => s.id === id);
  if (!project) {
    home();
    notice(
      "The song is no longer in Library. Its take still includes a practice copy.",
    );
    return;
  }
  if (!(await openProject(project))) return;
  if (original && player.song?.sourceId) {
    player.reveal(true);
    player.useOriginal(true);
  }
  return true;
}
$("backSong").onclick = () => backToSong();
async function openJob(id) {
  try {
    const data = await catalog();
    const project = data.songs.find((s) => s.sourceId === id);
    const take = data.recordings.find((r) => r.id === id);
    if (!project && !take) {
      showQueue();
      return;
    }
    markRead(id);
    if (project) await openProject(project);
    else await openRecording(take);
  } catch (e) {
    notice(e.message);
  }
}
bindQueue(openJob);
async function submit(
  body,
  link,
  mode = "auto",
  headers = {},
  background = false,
) {
  const batch = body instanceof FormData;
  const version = navigation;
  try {
    if (!["local", "take"].includes(mode)) {
      if (!account?.loggedIn) await refreshAccount();
      if (!account?.loggedIn) {
        if (batch) {
          if ($("formSignIn"))
            throw Error("Complete sign-in before submitting.");
          const sign = action(
            "Sign in with ChatGPT",
            "arrow-right",
            async () => {
              sign.disabled = true;
              sign.textContent = "Complete sign-in in your browser…";
              try {
                const res = await request("/login", { method: "POST" });
                if (!res.ok) throw Error();
                await refreshAccount();
                if (!account.loggedIn) throw Error();
                sign.textContent = "Connected. Choose Add to queue.";
              } catch {
                sign.textContent = "Try sign-in again";
                sign.disabled = false;
              }
            },
          );
          sign.id = "formSignIn";
          throw Error(
            "Sign in with ChatGPT to transcribe. Your selection stays here.",
          );
        }
        if (background) return false;
        await showAccount();
        return false;
      }
    }
    if (body?.size > 300 * 1024 * 1024)
      throw Error("Maximum file size is 300 MB.");
    const label = batch
      ? JSON.parse(body.get("manifest")).label || "Transcription"
      : (background && decodeURIComponent(headers["x-label"])) ||
        body?.name ||
        reference?.title ||
        (mode === "coach" ? "Guitar lesson" : "Video");
    if (!batch && !background)
      notice(
        mode === "coach" ? "Preparing your lesson…" : "Importing recording…",
      );
    const r = await request(batch ? "/jobs/batch" : "/jobs", {
      method: "POST",
      headers: {
        "x-mode": mode,
        ...(!batch
          ? { "x-label": encodeURIComponent(label.slice(0, 120)) }
          : {}),
        ...headers,
      },
      body,
    });
    if (!r.ok) throw Error((await r.text()) || "Could not import video");
    const { id } = await r.json();
    if (version === navigation) notice();
    if (mode === "local") {
      while (version === navigation) {
        const status = await json("/jobs/" + id + "/status.json");
        if (status.error) throw Error(status.stage);
        if (status.stage === "ready") {
          if (version === navigation) await openRecording({ id, mode });
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 750));
      }
    } else queued(id, label);
    return id;
  } catch (e) {
    if (batch) throw e;
    notice(e.message);
    return false;
  }
}
bindCapture(submit, openRecording);
bindCoach(submit, practice, page, () => backToSong(true));
$("transcribe").onclick = () => sourceDialog([], submit);
$("file").onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f) useRecording(f);
};
function openLocal(file) {
  if (!take.canPlayType(file.type)) {
    submit(file, false, "local");
    return;
  }
  page("coach");
  preview(file);
  showLocal();
  $("reviewTitle").textContent = file.name;
  $("backSong").textContent = "‹ Library";
}
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  if (capture.busy() || modal.open) return;
  const files = Array.from(e.dataTransfer.files);
  if (!files.length) return;
  const f = files[0];
  if (
    files.length === 1 &&
    /\.(gp[345x]?|musicxml|xml|mxl|alphatex|txt|capx?)$/i.test(f.name)
  )
    return importTab(f);
  if (files.length === 1 && !isReference(f)) {
    dialog("Open video");
    content.append(node("p", f.name));
    action("Watch locally", "play", () => {
      modal.close();
      openLocal(f);
    });
    action("Transcribe video", "music-2", () => sourceDialog(files, submit));
  } else sourceDialog(files, submit);
});
$("help").onclick = () => {
  dialog("Playing tips");
  action("System check", "settings-2", systemCheck);
  for (const t of [
    "Open or drop a GP, MusicXML, alphaTex or ASCII tab file. Edits save locally.",
    "Space plays or pauses. Use [ and ] to move by bar, or enter a bar number. One bar limits playback to the current measure. Enable Loop to repeat it. The metronome settings include tap tempo.",
    "Select a string, type a fret and use the arrow keys to move. Edit shows shortcuts. Cmd/Ctrl + Z undoes changes.",
    "Double-click the video for full screen with tabs. Record follows your playback source. Switch off AI feedback to keep the take local.",
    "Ask AI (Cmd/Ctrl+J) uses your track and selected bars. Include recordings with the video button. Compare suggested edits before applying.",
    "Shift+M marks a moment for Ask AI. Comma and period step one video frame. Hold Shift to step two seconds. Shift-drag the waveform or set A and B in Precision playback.",
    "Fretboard follows the active part. Mix plays video and Synth together. Adjust balance, echo and sync in Precision playback.",
    "Share offline HTML embeds the score and sounds. Video is optional. Only share content you have permission to distribute.",
    "On songs with video, switch between Original and Synth. Hiding video keeps your place.",
  ])
    content.append(node("p", t));
};
window.addEventListener("keydown", (e) => {
  if (
    e.key !== "Escape" ||
    e.defaultPrevented ||
    document.querySelector("dialog[open]")
  )
    return;
  if (stage.close() || capture.busy() || assistant.close() || capture.close())
    return;
  if (practice.open()) practice.leave();
  else if (!$("coachPage").hidden) backToSong();
  else if (!$("tabsPage").hidden) home();
});
window.addEventListener("focus", () => {
  if (!$("home").hidden && !modal.open) library.refresh();
});
window.addEventListener("queuechange", () => {
  if (!$("home").hidden) library.refresh();
});
const smoke = globalThis.__songestraSmoke;
await smoke?.prepare();
await library.home();
if (smoke)
  smoke({
    $,
    content,
    modal,
    studioApi,
    player,
    library,
    practice,
    openProject,
    openRecording,
    home,
    catalog,
    json,
    request,
    page,
  });
