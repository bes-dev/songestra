import { $, notice } from "./ui.js";
import { json } from "./io.js";
import { player, precise } from "./player.js";
import { studioApi } from "./editor/studio.js";
const { api, pointer } = studioApi;
const video = $("video"),
  wave = $("wave"),
  tools = $("precisionTools");
let peaks = [],
  start = null,
  zoom = 1,
  drag,
  echoNode,
  echoGain;
function draw() {
  const w = wave.clientWidth,
    h = wave.clientHeight;
  if (!w || !h) return;
  const d = devicePixelRatio;
  wave.width = w * d;
  wave.height = h * d;
  const c = wave.getContext("2d");
  c.scale(d, d);
  c.fillStyle = "white";
  for (let x = 0; x < w; x += 3) {
    const a = peaks[Math.floor((x / w) * peaks.length)] ?? 0;
    const size = 3 + (h - 4) * a;
    c.fillRect(x, (h - size) / 2, 2, size);
  }
}
new ResizeObserver(draw).observe(wave);
function range() {
  const r = api.playbackRange;
  const a = start ?? (r ? player.secondsAt(r.startTick) : null),
    b = start === null && r ? player.secondsAt(r.endTick) : null;
  $("abLabel").textContent =
    a == null ? "" : precise(a) + " – " + (b == null ? "…" : precise(b));
  $("pointA").ariaPressed = String(a != null);
  $("pointB").ariaPressed = String(b != null);
  const band = $("selectionBand");
  band.hidden = a == null || !player.end;
  if (!band.hidden) {
    band.style.left = (100 * a) / player.end + "%";
    band.style.width = (100 * ((b ?? a) - a)) / player.end + "%";
  }
}
function select(a, b) {
  if (b - a < 0.08) {
    notice("Place B after A.");
    return;
  }
  player.pause();
  start = null;
  player.selectTicks(player.tickAt(a), player.tickAt(b));
  player.setLoop(true);
  range();
}
$("pointA").onclick = () => {
  start = player.now;
  api.playbackRange = null;
  range();
};
$("pointB").onclick = () =>
  select(
    start ??
      (api.playbackRange ? player.secondsAt(api.playbackRange.startTick) : 0),
    player.now,
  );
$("clearAB").onclick = () => {
  start = null;
  api.playbackRange = null;
  player.setLoop(false);
  range();
};
api.playbackRangeChanged.on(range);
api.midiLoaded.on(range);
$("scrub").addEventListener("pointerdown", (e) => {
  if (e.shiftKey) {
    player.pause();
    drag = e.clientX;
  }
});
$("scrub").addEventListener("pointerup", (e) => {
  if (drag == null) return;
  const r = e.target.getBoundingClientRect();
  const sec = (x) =>
    Math.max(0, Math.min(1, (x - r.left) / r.width)) * player.end;
  const ends = [sec(drag), sec(e.clientX)].sort((a, b) => a - b);
  drag = null;
  select(...ends);
});
$("scrub").onpointercancel = () => (drag = null);
function step(dt) {
  const t = player.now;
  player.pause();
  player.seekSeconds(t + dt);
}
$("frameBack").onclick = () =>
  step(player.song?.sourceId === "demo" ? -0.1 : -0.04);
$("frameNext").onclick = () =>
  step(player.song?.sourceId === "demo" ? 0.1 : 0.04);
$("backTwo").onclick = () => step(-2);
$("aheadTwo").onclick = () => step(2);
document.addEventListener("keydown", (e) => {
  if (
    !["Comma", "Period"].includes(e.code) ||
    e.metaKey ||
    e.ctrlKey ||
    e.target.matches("input,textarea,select") ||
    $("tabsPage").hidden ||
    document.querySelector("dialog[open]") ||
    document.body.classList.contains("taking")
  )
    return;
  e.preventDefault();
  step(
    (e.code === "Comma" ? -1 : 1) *
      (e.shiftKey ? 2 : player.song?.sourceId === "demo" ? 0.1 : 0.04),
  );
});
function panel(on) {
  tools.hidden = !on;
  $("precision").ariaPressed = String(on);
  range();
}
$("precision").onclick = () => panel(tools.hidden);
$("balance").oninput = player.balance;
$("offsetMs").onchange = () => {
  $("offsetMs").value = Math.min(
    500,
    Math.max(-500, +$("offsetMs").value || 0),
  );
};
player.playback.addEventListener("source", () => {
  if (player.mixed) panel(true);
});
function scale(n) {
  zoom = n;
  video.style.transform = "scale(" + zoom + ")";
  $("handZoom").textContent = zoom + "×";
  video.style.cursor = n > 1 ? "crosshair" : "pointer";
}
$("handZoom").onclick = () => scale(zoom >= 4 ? 1 : zoom + 1);
video.addEventListener("pointermove", (e) => {
  if (zoom === 1) return;
  const rect = video.parentElement.getBoundingClientRect();
  video.style.transformOrigin =
    ((e.clientX - rect.left) / rect.width) * 100 +
    "% " +
    ((e.clientY - rect.top) / rect.height) * 100 +
    "%";
});
player.playback.addEventListener("song", async () => {
  start = null;
  peaks = [];
  draw();
  scale(1);
  range();
  $("offsetMs").value = 0;
  const id = player.song?.sourceId;
  if (!id) return;
  try {
    const values = await json(
      id === "demo" ? "/demo/wave.json" : "/jobs/" + id + "/wave.json",
    );
    if (id === player.song?.sourceId) {
      peaks = values;
      draw();
    }
  } catch {
    /* Older scores can still seek without waveform data. */
  }
});
function echo() {
  const level = +$("echo").value / 100;
  const output = api.player?.output;
  const node =
    output &&
    Object.values(output).find(
      (v) =>
        v instanceof AudioNode &&
        (v instanceof ScriptProcessorNode ||
          v.constructor.name === "AudioWorkletNode"),
    );
  if (!node) return;
  if (node !== echoNode) {
    if (!level) return;
    echoNode = node;
    const ctx = node.context,
      delay = ctx.createDelay(),
      feedback = ctx.createGain();
    echoGain = ctx.createGain();
    echoGain.gain.value = 0;
    delay.delayTime.value = 0.23;
    feedback.gain.value = 0.28;
    node.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(echoGain);
    echoGain.connect(ctx.destination);
  }
  echoGain.gain.setTargetAtTime(level, node.context.currentTime, 0.015);
}
$("echo").oninput = echo;
api.playerPositionChanged.on(() => {
  if (+$("echo").value && !echoNode) echo();
});
api.playerStateChanged.on(() => {
  if (+$("echo").value) echo();
});
$("quickTone").onchange = (e) => {
  if (!e.target.value) return;
  player.pause();
  if (player.original) player.useOriginal(false);
  const select =
    $("tracks").children[pointer.position.track]?.querySelector("select");
  if (select && !select.disabled) {
    select.value = e.target.value;
    if (select.value) select.dispatchEvent(new Event("change"));
  }
  e.target.value = "";
};
const hover = $("hoverTime");
$("scrub").addEventListener("pointermove", (e) => {
  const rect = wave.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  hover.hidden = false;
  hover.style.left = 100 * ratio + "%";
  hover.textContent = precise(ratio * player.end);
});
$("scrub").addEventListener("pointerleave", () => (hover.hidden = true));
$("harmonicaTabs").addEventListener("harpseek", ({ detail: { bar, tick } }) => {
  if (!api.tickCache || document.body.classList.contains("taking")) return;
  player.pause();
  player.navigateBar(bar.index);
  player.seek(api.tickCache.getMasterBarStart(bar.masterBar) + tick);
});
$("neck").addEventListener("neckseek", ({ detail: beat }) => {
  if (!api.tickCache || document.body.classList.contains("taking")) return;
  player.pause();
  player.navigateBar(beat.voice.bar.index);
  player.seek(api.tickCache.getBeatStart(beat));
});
