import { $, notice, time } from "./ui.js";
import { player } from "./player.js";
import { practice } from "./practice.js";
import { studioApi } from "./editor/studio.js";
import { saveTake } from "./coach.js";
import { momentBar } from "./reference.js";
import { markRead } from "./queue.js";
import { json } from "./io.js";
import { systemCheck } from "./setup.js";

const { api } = studioApi;
const self = $("self"),
  view = $("selfView"),
  record = $("record"),
  auto = $("autoReview");
let attempt, session, send, review;
const results = new Map();
export function bindCapture(submit, openRecording) {
  send = submit;
  review = openRecording;
}
function status(result, label, action) {
  if (results.get(result.song) !== result) return;
  Object.assign(result, { label, action });
  showResult();
}
const note = $("takeNote");
$("dismissNote").onclick = () => (note.hidden = true);
function showNote(result, feedback, open) {
  if (
    player.song?.id !== result.song ||
    results.get(result.song) !== result ||
    session ||
    !self.hidden ||
    $("tabsPage").hidden ||
    player.active()
  )
    return;
  const moment = feedback.moments[0];
  const bar =
    moment && feedback.reference ? momentBar(feedback.reference, moment) : null;
  note.querySelector("strong").textContent = bar
    ? "Bar " + bar + " · Feedback"
    : "Take feedback";
  note.querySelector("p").textContent = moment?.observation || feedback.summary;
  $("focusNote").hidden = !bar;
  $("focusNote").textContent = "Go to bar " + bar;
  $("focusNote").onclick = () => {
    player.pause();
    player.navigateBar(bar - 1);
    note.hidden = true;
    markRead(result.job);
  };
  $("readNote").onclick = open;
  note.hidden = false;
  document.querySelector(".rail").scrollTop = 0;
}
function showResult() {
  const result = results.get(player.song?.id);
  for (const id of ["lastTake", "stageTake"]) {
    const button = $(id);
    button.hidden = !result;
    button.textContent = result?.label || "";
    button.disabled = !result?.action;
    button.onclick = result?.action || null;
  }
}
api.midiLoaded.on(() => {
  note.hidden = true;
  showResult();
});
window.addEventListener("queuechange", async ({ detail: job }) => {
  if (!job) return;
  const result = [...results.values()].find((r) => r.job === job.id);
  if (!result) return;
  if (job.error || job.stage === "Cancelled") {
    status(result, "Open saved take", result.open);
    return;
  }
  const open = () => {
    note.hidden = true;
    markRead(job.id);
    review(job);
  };
  status(result, "View feedback", open);
  try {
    const feedback = await json("/jobs/" + job.id + "/review.json");
    showNote(result, feedback, open);
  } catch {
    /* The full review remains accessible in Queue. */
  }
});
async function save(file, target, analyze, compare) {
  const result = { song: target.reference.projectId };
  results.set(result.song, result);
  status(result, "Saving take…");
  try {
    const id = await saveTake(file, target);
    result.open = () => review({ id, mode: "take" });
    status(result, analyze ? "Requesting feedback…" : "Play take", result.open);
    if (analyze) {
      result.job = await send(
        null,
        false,
        "coach",
        {
          "x-take-id": id,
          ...(compare ? { "x-compare": "yes" } : {}),
          "x-label": encodeURIComponent(target.reference.title.slice(0, 120)),
        },
        true,
      );
      status(
        result,
        result.job ? "Analyzing · Play take" : "Saved · Request feedback",
        result.open,
      );
    }
  } catch (e) {
    notice("Could not save your take. " + e.message);
    status(result, "Retry save", () => save(file, target, analyze, compare));
  }
}
function settings() {
  $("includeGuide").hidden =
    !auto.checked || !player.song?.sourceId || player.song.sourceId === "demo";
  localStorage.setItem("autoReview", auto.checked ? "on" : "off");
  $("consent").textContent = auto.checked
    ? "After saving, send this take and its tabs to Codex using your ChatGPT quota."
    : "Save on this device only. You can ask for feedback later.";
  $("startTake").textContent = auto.checked
    ? "Record + analyze"
    : "Start recording";
}
auto.checked = localStorage.getItem("autoReview") !== "off";
auto.onchange = settings;
settings();
function close() {
  if (session || self.hidden) return false;
  attempt = null;
  view.srcObject?.getTracks().forEach((t) => t.stop());
  view.srcObject = null;
  self.hidden = true;
  record.setAttribute("aria-expanded", false);
  return true;
}
export const capture = { busy: () => !!session, close };
function describe() {
  if (self.hidden || session) return;
  try {
    const [first, last] = player.passage();
    const name =
      (practice.open()
        ? $("practiceTrack").selectedOptions[0]?.textContent
        : studioApi.pointer.staff().track.name) || "Track";
    $("takeRange").textContent =
      name +
      " · " +
      (first === last ? "Bar " + first : "Bars " + first + "–" + last);
  } catch {
    $("takeRange").textContent = "Loading score…";
  }
}
player.playback.addEventListener("bar", describe);
studioApi.pointer.moved.on(describe);
api.playbackRangeChanged.on(describe);
async function preview() {
  $("reviewSource").checked = false;
  settings();
  player.pause();
  note.hidden = true;
  const key = (attempt = {});
  self.hidden = false;
  record.setAttribute("aria-expanded", true);
  $("setupTake").hidden = $("cancelCamera").hidden = false;
  $("startTake").disabled = true;
  $("leadTake").checked = practice.open()
    ? $("countIn").checked
    : localStorage.getItem("recordCount") !== "off";
  $("takeTime").textContent = "Connecting…";
  describe();
  document.querySelector(".rail").scrollTop = 0;
  self.scrollIntoView({ block: "nearest" });
  try {
    const setup = await json("/setup");
    if (key !== attempt) return;
    if (
      !setup.tools.some(
        ([tool, state]) => tool === "FFmpeg" && state === "Ready",
      )
    ) {
      close();
      notice(
        "Recording requires FFmpeg with libx264. No camera or microphone was opened.",
      );
      await systemCheck();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      throw Error("Recording is unavailable.");
    const live = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 24, max: 30 },
      },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    if (key !== attempt) {
      live.getTracks().forEach((t) => t.stop());
      return;
    }
    for (const track of live.getTracks())
      track.onended = () => {
        if (key !== attempt) return;
        stop();
        close();
        notice("Camera or microphone disconnected.");
      };
    view.srcObject = live;
    await view.play();
    if (key !== attempt) return;
    $("startTake").disabled = false;
    $("takeTime").textContent = "You · Use headphones";
  } catch (e) {
    if (key !== attempt) return;
    view.srcObject?.getTracks().forEach((t) => t.stop());
    $("takeTime").textContent = "Camera unavailable";
    notice(e.message + " Check camera and microphone access or import a take.");
  }
}
function lock(on) {
  document.body.classList.toggle("taking", on);
  for (const el of document.querySelectorAll(
    "header,.studioTitle,.trail,.desk,.transport > :not(#record),#practicePanel,#trackPanel,#syncMark,#stageTake",
  ))
    el.inert = on;
  $("setupTake").hidden = $("cancelCamera").hidden = on;
  record.textContent = on ? "Stop" : "Record";
  record.title = on ? "Stop recording (Space)" : "Record a take";
}
function mark(bar) {
  if (!session?.started || session.stopping) return;
  const { reference: r } = session.target;
  if (bar < r.first || bar > r.last || r.timeline.at(-1)?.[1] === bar) return;
  r.timeline.push([Math.round(performance.now() - session.epoch), bar]);
}
player.playback.addEventListener("bar", (e) => mark(e.detail));
player.playback.addEventListener("finish", () => {
  if (session?.started) stop();
});
function finish(s) {
  if (s !== session) return;
  clearInterval(s.timer);
  player.pause();
  player.setLoop(s.loop);
  session = null;
  lock(false);
  close();
  if (!s.started) return;
  if (performance.now() - s.epoch < 1000) {
    notice("Take too short. Record at least one second.");
    return;
  }
  const ref = s.target.reference;
  const last = ref.timeline.reduce((end, [, n]) => Math.max(end, n), ref.first);
  ref.last = last;
  ref.bars = ref.bars.slice(0, last - ref.first + 1);
  const file = new Blob(s.chunks, { type: s.recorder.mimeType });
  if (file.size) save(file, s.target, s.analyze, s.compare);
  else notice("No media captured. Please try again.");
}
function stop() {
  const s = session;
  if (!s || s.stopping) return;
  s.stopping = true;
  player.pause();
  if (s.recorder.state !== "inactive") s.recorder.stop();
}
function start() {
  if (session || !view.srcObject) return;
  try {
    if ($("tabPlay").disabled) throw Error("Wait for the score to load.");
    player.cueTake();
    const target = practice.snapshot();
    target.reference.countIn = $("leadTake").checked;
    localStorage.setItem(
      "recordCount",
      target.reference.countIn ? "on" : "off",
    );
    const recorder = new MediaRecorder(view.srcObject, {
      videoBitsPerSecond: 2500000,
    });
    const s = (session = {
      target,
      recorder,
      loop: api.isLooping,
      analyze: auto.checked,
      compare:
        auto.checked && !$("includeGuide").hidden && $("reviewSource").checked,
      chunks: [],
      size: 0,
    });
    player.setLoop(false);
    lock(true);
    record.focus({ preventScroll: true });
    document.querySelector(".rail").scrollTop = 0;
    recorder.ondataavailable = ({ data }) => {
      s.chunks.push(data);
      s.size += data.size;
      if (s.size > 290 * 1024 * 1024) stop();
    };
    recorder.onstop = () => finish(s);
    const fail = (e) => {
      if (session === s) {
        notice("Recording stopped. " + e.message);
        stop();
      }
    };
    recorder.onerror = (e) => fail(e.error || Error("Camera error."));
    recorder.start(1000);
    s.epoch = performance.now();
    $("takeTime").textContent = "REC · 0:00";
    s.timer = setInterval(() => {
      const elapsed = (performance.now() - s.epoch) / 1000;
      $("takeTime").textContent = "REC · " + time(elapsed);
      if (elapsed >= 599) stop();
    }, 500);
    if (
      !player.begin({
        countIn: target.reference.countIn,
        onStart: () => {
          if (session !== s || s.stopping) return;
          s.started = true;
          mark(target.reference.first);
        },
        onError: fail,
      })
    )
      throw Error("Wait for playback to be ready.");
  } catch (e) {
    if (session) {
      if (session.recorder.state === "inactive") finish(session);
      else stop();
    }
    notice("Could not start recording. " + e.message);
  }
}
$("moveCamera").onclick = () => self.classList.toggle("left");
record.onclick = () => {
  if (session) stop();
  else if (!close()) preview();
};
$("startTake").onclick = start;
$("cancelCamera").onclick = close;
document.addEventListener("keydown", (e) => {
  if (session && e.code === "Space") {
    e.preventDefault();
    if (!e.repeat) stop();
  }
});
window.addEventListener("pagehide", () => {
  stop();
  close();
});
