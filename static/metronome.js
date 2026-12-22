import { $, node, content, dialog, modal } from "./ui.js";

let volume = Number(localStorage.getItem("metronomeGain") ?? 65) / 100;
if (!Number.isFinite(volume) || volume < 0 || volume > 1) volume = 0.65;
let context, lastBeat, flash;
const enabled = (id) => $(id).getAttribute("aria-pressed") === "true";

async function unlock() {
  if (!context) context = new AudioContext();
  await context.resume();
}
function sound(at, accent) {
  if (!volume) return;
  const tick = context.createOscillator(),
    gain = context.createGain();
  tick.frequency.value = accent ? 1450 : 930;
  gain.gain.setValueAtTime(volume * 0.28, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.055);
  tick.connect(gain);
  gain.connect(context.destination);
  tick.onended = () => {
    tick.disconnect();
    gain.disconnect();
  };
  tick.start(at);
  tick.stop(at + 0.06);
}
export function videoPulse(video, bar, ratio, meter, started) {
  if (
    !context ||
    video.paused ||
    video.seeking ||
    !started ||
    !enabled("metro")
  )
    return;
  const beat = Math.min(meter - 1, Math.floor(ratio * meter));
  const key = bar + ":" + beat;
  if (lastBeat === key) return;
  lastBeat = key;
  sound(context.currentTime, beat === 0);
  $("metro").classList.add("pulse");
  clearTimeout(flash);
  flash = setTimeout(() => $("metro").classList.remove("pulse"), 90);
}
export async function activateClick() {
  lastBeat = null;
  if (enabled("metro")) await unlock();
}
function standalone(options, tempo) {
  const row = node("div", "", "row");
  const bpm = node("input");
  bpm.type = "number";
  bpm.min = 30;
  bpm.max = 300;
  bpm.value = Math.round(tempo);
  bpm.setAttribute("aria-label", "Standalone BPM");
  const meter = node("select");
  meter.setAttribute("aria-label", "Beats per measure");
  for (let n = 1; n <= 12; n++) meter.add(new Option(n + " beats", n));
  meter.value = 4;
  const play = node("button", "Start", "primary");
  const tap = node("button", "Tap tempo");
  row.append(bpm, meter, play);
  options.append(node("strong", "Standalone metronome"), row, tap);
  let timer,
    next,
    beat,
    taps = [];
  function stop() {
    clearInterval(timer);
    timer = null;
    play.textContent = "Start";
  }
  function schedule() {
    const now = context.currentTime;
    if (next < now - 0.1) next = now;
    while (next < now + 0.09) {
      sound(next, beat % Number(meter.value) === 0);
      beat++;
      next += 60 / Math.min(300, Math.max(30, +bpm.value || 80));
    }
  }
  play.onclick = async () => {
    if (timer) {
      stop();
      return;
    }
    await unlock();
    if (!modal.open) return;
    next = context.currentTime;
    beat = 0;
    play.textContent = "Stop";
    schedule();
    timer = setInterval(schedule, 25);
  };
  tap.onclick = () => {
    const now = performance.now();
    if (now - taps.at(-1) > 2000) taps = [];
    taps = [...taps, now].slice(-6);
    if (taps.length > 1)
      bpm.value = Math.max(
        30,
        Math.min(
          300,
          Math.round((60000 * (taps.length - 1)) / (now - taps[0])),
        ),
      );
  };
  modal.addEventListener("close", stop, { once: true });
}

export function setupClick(api) {
  function sync() {
    api.metronomeVolume = enabled("metro") ? volume : 0;
    api.countInVolume = 0;
    $("metroLevel").value = Math.round(volume * 100);
    $("metroValue").textContent = $("metroLevel").value + "%";
    $("metroLevel").style.setProperty("--level", $("metroValue").textContent);
  }
  function set(on) {
    $("metro").setAttribute("aria-pressed", on);
    sync();
  }
  $("metro").onclick = () => {
    set(!enabled("metro"));
    activateClick();
  };
  function level(value) {
    volume = Math.max(0, Math.min(1, Number(value) / 100));
    localStorage.setItem("metronomeGain", String(Math.round(volume * 100)));
    sync();
  }
  $("metroLevel").oninput = (e) => level(e.target.value);
  sync();
  $("clickSettings").onclick = () => {
    if ($("tabsPage").classList.contains("playing")) $("tabPlay").click();
    dialog("Metronome");
    const options = node("div");
    options.id = "clickOptions";
    const value = node("label");
    const slider = node("input");
    slider.type = "range";
    slider.min = 0;
    slider.max = 100;
    slider.value = Math.round(volume * 100);
    slider.oninput = () => {
      level(slider.value);
      slider.style.setProperty("--level", slider.value + "%");
      value.textContent = "Click volume · " + slider.value + "%";
      sync();
    };
    slider.oninput();
    value.htmlFor = slider.id = "clickVolume";
    const tick = node("input");
    tick.type = "checkbox";
    tick.checked = enabled("metro");
    tick.onchange = () => set(tick.checked);
    const label = node("label", "Play click with tabs", "tickOption");
    label.prepend(tick);
    options.append(
      label,
      value,
      slider,
      node(
        "p",
        "During playback, the metronome follows the song tempo and speed. Practice adds an optional one-bar count-in.",
      ),
    );
    standalone(options, api.score.tempo * api.playbackSpeed);
    content.append(options);
  };
  return { sync, set, enabled: () => enabled("metro") };
}

// Schedule the count on the audio hardware clock, outside alphaTab's transport.
// The song, its cursor and its video do not start until this single bar ends.
export function countBefore(ctx, beats, beatSeconds, onBeat, done) {
  const start = ctx.currentTime + 0.04;
  const clicks = [];
  const loudness = ctx.createGain();
  loudness.gain.value = volume;
  loudness.connect(ctx.destination);
  let cancelled = false;
  for (let n = 0; n < beats; n++) {
    const at = start + n * beatSeconds;
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.frequency.value = n ? 930 : 1450;
    gain.gain.setValueAtTime(0.28, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    osc.connect(gain);
    gain.connect(loudness);
    osc.start(at);
    osc.stop(at + Math.min(0.055, beatSeconds * 0.8));
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      if (!cancelled) onBeat(beats - n);
    };
    clicks.push(osc);
  }
  onBeat(beats);
  // End the pre-roll on the audio thread even if WebKit throttles animation frames.
  const gate = ctx.createBufferSource();
  gate.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  gate.connect(loudness);
  gate.onended = () => {
    gate.disconnect();
    loudness.disconnect();
    if (!cancelled) done();
  };
  gate.start(start + beats * beatSeconds);
  return () => {
    cancelled = true;
    gate.stop();
    for (const osc of clicks) osc.stop();
    loudness.disconnect();
  };
}
