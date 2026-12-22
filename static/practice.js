import { player } from "./player.js";
import { $, notice } from "./ui.js";
import { request } from "./io.js";
import { studioApi } from "./editor/studio.js";
import { setupClick } from "./metronome.js";
import { referenceFor } from "./reference.js";
const { api, doc, pointer } = studioApi;
const click = setupClick(api);
const first = $("firstBar"),
  last = $("lastBar"),
  track = $("practiceTrack"),
  speed = $("tabSpeed");
let priorLoop = false,
  selectedScore,
  ready = api.isReadyForPlayback;
const open = () => !$("practicePanel").hidden;
function limits() {
  const count = doc.score.masterBars.length;
  first.max = last.max = count;
  first.value = Math.min(count, Math.max(1, Math.round(+first.value || 1)));
  last.value = Math.min(
    count,
    Math.max(+first.value, Math.round(+last.value || count)),
  );
  return [+first.value, +last.value];
}
function focusRange() {
  if (!open() || !api.tickCache || !ready) return;
  const [from, to] = limits();
  player.setRange(from - 1, to - 1);
}
function mix() {
  if (!open()) return;
  $("backing").parentElement.hidden = player.original;
  $("practiceHint").textContent = player.original
    ? "Switch to Synth to isolate parts or practice with the click alone."
    : "Choose a part and loop the bars you want to learn.";
  if (player.original) return;
  const mode = $("backing").value;
  if (mode === "silent") click.set(true);
  for (const t of doc.score.tracks) {
    const current = mode === "all";
    api.changeTrackSolo([t], current && t.playbackInfo.isSolo);
    api.changeTrackMute(
      [t],
      mode === "silent" ||
        (mode === "backing" && t.index === +track.value) ||
        t.playbackInfo.isMute,
    );
  }
}
function resetMix() {
  for (const t of doc.score.tracks) {
    api.changeTrackSolo([t], t.playbackInfo.isSolo);
    api.changeTrackMute([t], t.playbackInfo.isMute);
  }
}
function showPractice(options = {}) {
  if (!open()) {
    player.pause();
    priorLoop = api.isLooping;
  }
  const s = doc.score;
  const selected = options.trackIndex ?? pointer.position.track;
  const range = api.playbackRange;
  const atBar = (t) =>
    Math.max(
      1,
      s.masterBars.findLastIndex(
        (b) => (api.tickCache?.getMasterBarStart(b) ?? b.start) <= t,
      ) + 1,
    );
  const from =
    options.first ?? (range ? atBar(range.startTick) : player.current + 1);
  const to =
    options.last ?? (range ? atBar(range.endTick - 1) : s.masterBars.length);

  selectedScore = s;
  $("tabsPage").classList.add("practicing");
  $("practicePanel").hidden = false;
  $("trackPanel").hidden = true;
  $("practice").setAttribute("aria-pressed", true);
  $("currentSong").hidden = false;
  track.replaceChildren(
    ...s.tracks.map((t, i) => new Option(t.name || "Track " + (i + 1), i)),
  );
  track.value = selected;
  $("backing").querySelector('[value="backing"]').disabled =
    s.tracks.length === 1;
  first.value = from;
  last.value = to;
  limits();
  if (options.speed) {
    const value = options.speed + "×";
    if (!Array.from(speed.options).some((o) => o.value === value))
      speed.add(new Option(value, value));
    speed.value = value;
    speed.onchange();
  }
  if (options.countIn !== undefined) $("countIn").checked = options.countIn;
  $("backing").value =
    options.backing === "backing" && s.tracks.length === 1
      ? "all"
      : ["silent", "backing"].includes(options.backing)
        ? options.backing
        : "all";
  if (options.click !== undefined) click.set(options.click);
  pointer.set({ track: selected, bar: +first.value - 1, beat: 0 });
  click.sync();
  focusRange();
  mix();
}
function leavePractice() {
  if (!open()) return;
  player.pause();
  $("practicePanel").hidden = true;
  $("trackPanel").hidden = false;
  $("tabsPage").classList.remove("practicing");
  $("practice").setAttribute("aria-pressed", false);
  api.playbackRange = null;
  api.isLooping = priorLoop;
  $("tabLoop").setAttribute("aria-pressed", priorLoop);
  click.sync();
  resetMix();

  selectedScore = null;
}
function snapshot() {
  const [from, to] = player.passage();
  const reference = referenceFor(doc.score, {
    trackIndex: open() ? +track.value : pointer.position.track,
    first: from,
    last: to,
    speed: parseFloat(speed.value),
    click: click.enabled(),
    countIn: $("countIn").checked,
    backing: player.original
      ? "original"
      : player.mixed
        ? "mix"
        : open()
          ? $("backing").value
          : "all",
  });
  reference.projectId = player.song.id;
  if (player.song.sourceId) {
    reference.sourceId = player.song.sourceId;
    reference.sourceTimesMs = player.times.map((t) => Math.round(t * 1000));
  }
  const gp = studioApi.bytes();
  return { reference, gp };
}
api.midiLoaded.on(() => {
  ready = true;
  if (open()) {
    focusRange();
    mix();
  }
});
doc.changed.on((s) => {
  ready = false;

  if (open() && selectedScore !== s) leavePractice();
});
$("practice").onclick = () => (open() ? leavePractice() : showPractice());
$("exitPractice").onclick = leavePractice;
track.onchange = () => {
  player.pause();
  pointer.set({ track: +track.value, bar: +first.value - 1, beat: 0 });
  focusRange();
  mix();
};
first.onchange = last.onchange = () => {
  player.pause();
  focusRange();
};
$("backing").onchange = mix;
player.playback.addEventListener("source", mix);
$("rehearse").onclick = () => {
  if (!ready || (!player.original && !player.prepare())) {
    notice("Waiting for the score to load.");
    return;
  }
  if (player.active()) {
    player.pause();
    return;
  }
  focusRange();
  mix();
  player.setLoop(true);
  player.begin({ countIn: $("countIn").checked });
};

async function restore(id, reference, bar, local) {
  let data = local;
  if (!data) {
    const res = await request("/jobs/" + id + "/song.gp");
    if (!res.ok) throw Error("Could not open the saved practice score.");
    data = await res.arrayBuffer();
  }
  // Keep the frozen take independent from any subsequent edits to the project.
  if (!player.song || player.song.id !== reference.projectId) {
    const snapshot = {
      id: reference.projectId || "take-" + id,
      title: reference.title,
      sourceId: reference.sourceId,
    };
    const bars = reference.sourceTimesMs?.map((ms) => ({ ms }));
    if (
      !player.load(snapshot, data, bars ? { bars } : null, {
        track: reference.trackIndex,
        original: reference.backing === "original",
        mixed: reference.backing === "mix",
      })
    )
      return;
  } else if (player.song.sourceId)
    player.useOriginal(
      reference.backing === "original",
      reference.backing === "mix",
    );
  if (player.original) player.reveal(true);
  showPractice({
    ...reference,
    ...(bar ? { first: bar, last: Math.min(reference.last, bar + 1) } : {}),
  });
}
export const practice = {
  open,
  snapshot,
  show: showPractice,
  leave: leavePractice,
  restore,
};
