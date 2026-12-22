import { setHarmonicaProject } from "./harmonica-view.js";
import { lessonPage, midiBytes } from "./share/export.js";
import { guardSound, resumeAudio } from "./sound.js";
import {
  $,
  time,
  notice,
  action,
  setIcon,
  modal,
  content,
  node,
  dialog,
  field,
} from "./ui.js";
import { studioApi } from "./editor/studio.js";
import { remember, position } from "./projects.js";
import { saveBlob, request, videoUrl, isDesktop } from "./io.js";
import { countBefore } from "./count-in.js";
import { countInBars } from "./count-preference.js";
import { videoPulse, activateClick, clickVolume } from "./metronome.js";
import { createPlayhead } from "./playhead.js";
import { createFollower } from "./follower.js";
import { atTick, atTime, scoreClock } from "./timeline.js";
import { systems } from "./print.js";

const { api, pointer, doc } = studioApi;
const video = $("video"),
  speed = $("tabSpeed"),
  source = $("soundSource"),
  play = $("tabPlay");
let song,
  times = [],
  starts = [],
  endTick = 0,
  original = false,
  mixed = false,
  current = 0,
  lastTick = 0,
  raf,
  pendingTick,
  loading = false,
  rawBars;
const sound = guardSound(api, {
  report: notice,
  rememberTick: (t) => (pendingTick = t),
  interrupted: () => finish(),
});
function prepare() {
  if (!sound.prepare()) {
    if (!api.isReadyForPlayback && $("notice").hidden)
      notice("Synth audio is loading. Try Play again in a moment.");
    return false;
  }
  const tracks = doc.score.tracks;
  const solo = tracks.some((t) => t.playbackInfo.isSolo);
  if (
    !tracks.some(
      ({ playbackInfo: p }) => !p.isMute && p.volume > 0 && (!solo || p.isSolo),
    ) &&
    !api.metronomeVolume
  ) {
    notice("All parts are silent. Check mute, solo and track volume.");
    return false;
  }
  return true;
}
studioApi.restartSound = sound.rebuild;
const duration = () => video.duration || times.at(-1) + 1;
const linked = () =>
  !!song?.sourceId && times.length === starts.length && !!starts.length;
const isPlaying = () => api.playerState === alphaTab.synth.PlayerState.Playing;
$("display").addEventListener("change", () => {
  if (song?.id) remember(song.id, { notation: $("display").value });
});
function rememberSong() {
  if (
    document.body.classList.contains("taking") ||
    !song ||
    loading ||
    !doc.score ||
    studioApi.id !== song.id ||
    !$("practicePanel").hidden
  )
    return;
  const range = api.playbackRange;
  remember(song.id, {
    bar: current,
    track: pointer.position.track,
    tick: Math.floor(lastTick),
    speed: parseFloat(speed.value),
    hidden: $("sourcePanel").hidden,
    original,
    mixed,
    loop: api.isLooping,
    range: range
      ? { startTick: range.startTick, endTick: range.endTick }
      : null,
    click: $("metro").getAttribute("aria-pressed") === "true",
    onVideo: original ? video.currentTime : undefined,
  });
}
const playhead = createPlayhead(api, pointer);
const follower = createFollower(
  video,
  () => linked() && !original && (mixed || !$("sourcePanel").hidden),
  () => mixed,
  () => (mixed ? Number($("offsetMs").value) / 1000 : 0),
);
const active = () =>
  isPlaying() || !!leadCancel || !!pendingStart || (original && !video.paused);
const playback = new EventTarget();
function finish() {
  playback.dispatchEvent(new Event("finish"));
}
api.playerFinished.on(() => {
  if (!original) finish();
});
function passage() {
  if (!timer) throw Error("Wait for the score to load.");
  const r = api.playbackRange;
  return r
    ? [
        timer.bar(r.startTick).masterBar.index + 1,
        timer.bar(r.endTick - 1).masterBar.index + 1,
      ]
    : [current + 1, count()];
}
let timer, leadCancel, pendingStart;
const practicing = () => !$("practicePanel").hidden;
const rate = () => parseFloat(speed.value) || 1;
const bounds = (i) => api.tickCache.getMasterBar(doc.score.masterBars[i]);
const count = () => doc.score?.masterBars.length || 0;
const text = (el, v) => {
  if (el.textContent !== v) el.textContent = v;
};
function icon(playing) {
  if (practicing())
    text($("rehearse"), playing ? "Pause practice" : "Rehearse range");
  if (play.dataset.playing === String(playing)) return;
  play.dataset.playing = String(playing);

  setIcon(play, playing ? "pause" : "play", playing ? "Pause" : "Play");
  $("tabsPage").classList.toggle("playing", playing);
}
// Keep a fixed song timebase for both sources. A change of speed must not
// move the seek handle or change the timestamps used to compare a take.
function clock(at, end) {
  if (!(end > 0) || !Number.isFinite(at)) return;
  text($("clock"), time(Math.max(0, at)));
  text($("total"), time(end));
  const scrub = $("scrub"),
    progress = Math.round(Math.max(0, Math.min(1, at / end)) * 10000);
  if (+scrub.value !== progress) scrub.value = progress;
  const level = progress / 100 + "%";
  if (scrub.style.getPropertyValue("--level") !== level)
    scrub.style.setProperty("--level", level);
  $("seekRail").style.setProperty("--progress", level);
  $("exact").textContent = precise(at);
  if (Number(scrub.dataset.end) !== end) scrub.dataset.end = end;
}
export function precise(t) {
  const ms = Math.round(Math.max(0, t) * 1000);
  return time(ms / 1000) + "." + String(ms % 1000).padStart(3, "0");
}
function secondsAt(tick) {
  if (!timer) return 0;
  return linked()
    ? atTick(tick, starts, times, endTick, duration()).seconds
    : timer.elapsed(tick);
}
function tickAt(seconds) {
  if (!timer) return 0;
  return linked()
    ? atTime(seconds, starts, times, endTick, duration()).tick
    : timer.ticks(seconds);
}
function seekSeconds(seconds) {
  if (!timer) return;
  if (leadCancel) pause();
  const pos = Math.max(
    0,
    Math.min(seconds, linked() ? duration() : timer.elapsed(endTick)),
  );
  seek(tickAt(pos));
  if (original && isFinite(video.duration)) {
    video.currentTime = pos;
    clock(pos, duration());
  }
}
function selectTicks(a, b) {
  if (!timer) return;
  const r = new alphaTab.synth.PlaybackRange();
  r.startTick = Math.max(0, Math.round(a));
  r.endTick = Math.min(endTick, Math.round(b));
  if (r.endTick <= r.startTick) return;
  api.playbackRange = r;
  seek(r.startTick);
}
function scoreTime() {
  if (!timer) return;
  if (linked())
    clock(
      atTick(lastTick, starts, times, endTick, duration()).seconds,
      duration(),
    );
  else clock(timer.elapsed(lastTick), timer.elapsed(endTick));
}
function cue(i) {
  current = i;
  playback.dispatchEvent(new CustomEvent("bar", { detail: i + 1 }));
  if (document.activeElement !== $("barNumber")) $("barNumber").value = i + 1;
  text($("barTotal"), "/ " + count());
  $("barNumber").max = count();
  $("prevBar").disabled = i <= 0;
  $("nextBar").disabled = i >= count() - 1;
  text(
    $("cue"),
    "Bar " +
      (i + 1) +
      " · " +
      time(times[i] || 0) +
      (rawBars?.[i]?.uncertain ? " · Check fingering" : ""),
  );
}
function paint(tick, force = false) {
  if (!timer) return;
  lastTick = Math.max(0, Math.min(endTick, tick));
  const record = timer.bar(lastTick);
  const i = record.masterBar.index;
  if (current !== i || force) cue(i);
  playhead.update(i, lastTick - record.start, force);
  if (!original) scoreTime();
}
function stopLead() {
  leadCancel?.();
  leadCancel = null;
  $("lead").hidden = true;
  $("tabsPage").classList.remove("counting");
}
function pause() {
  pendingStart = null;
  stopLead();
  follower.stop();
  video.pause();
  api.pause();
  icon(false);
  rememberSong();
}
function followsVideo() {
  if (!original || !linked() || !timer) return;
  const t = video.currentTime;
  const { i, ratio, tick } = atTime(t, starts, times, endTick, duration());
  const range = api.playbackRange;
  if (!video.paused && range && tick >= range.endTick - 1) {
    if (!api.isLooping) {
      video.pause();
      finish();
    }
    seek(range.startTick);
    return;
  }
  clock(t, duration());
  paint(tick);
  videoPulse(
    video,
    i,
    ratio,
    doc.score.masterBars[i].timeSignatureNumerator,
    t >= times[0],
  );
}
function frame() {
  if (!original || video.paused) return;
  followsVideo();
  raf = requestAnimationFrame(frame);
}
video.onplay = () => {
  if (!original) return;
  cancelAnimationFrame(raf);
  icon(true);
  frame();
};
video.onpause = () => {
  if (!original) return;
  cancelAnimationFrame(raf);
  icon(false);
  if (timer && !loading) api.tickPosition = lastTick;
  rememberSong();
};
video.onseeked = followsVideo;
video.ontimeupdate = followsVideo;
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && timer) {
    if (original) followsVideo();
    else if (isPlaying()) paint(api.tickPosition);
  }
});
video.onended = () => {
  if (!original) return;
  if (!api.isLooping) {
    finish();
    if (api.playbackRange) seek(api.playbackRange.startTick);
    return;
  }
  seek(api.playbackRange?.startTick || 0);
  video.play().catch((e) => notice(e.message));
};
video.onloadedmetadata = () => {
  if (!linked()) return;
  if (original) seek(lastTick);
  else
    follower.seek(atTick(lastTick, starts, times, endTick, duration()).seconds);
};
video.onerror = () => {
  if (video.hasAttribute("src")) {
    if (original) finish();
    useOriginal(false);
    notice("Video unavailable. You can still play the tabs.");
  }
};
function seek(tick, force = true) {
  if (!timer) return;
  const target = Math.max(0, Math.min(endTick, tick));
  paint(target, force);
  if (!original || video.paused) api.tickPosition = target;
  if (linked()) {
    const pos = atTick(target, starts, times, endTick, duration()).seconds;
    if (original) {
      if (Number.isFinite(video.duration)) video.currentTime = pos;
      clock(pos, duration());
    } else follower.seek(pos);
  }
}
function balance() {
  const level = +$("balance").value / 100;
  video.volume = mixed ? Math.cos((level * Math.PI) / 2) : 1;
  api.masterVolume = mixed ? Math.sin((level * Math.PI) / 2) : 1;
  video.muted = !original && !mixed;
  $("balanceRow").hidden = $("offsetRow").hidden = !mixed;
}
function useOriginal(on, mix = false) {
  if ((on || mix) && !linked()) {
    source.value = "tabs";
    return;
  }
  const target = lastTick;
  pause();
  original = !!on;
  mixed = mix;
  balance();
  video.playbackRate = rate();
  source.value = original ? "original" : mixed ? "mix" : "tabs";
  seek(target);
  playback.dispatchEvent(new Event("source"));
}
function reveal(show) {
  $("sourcePanel").hidden = !show;
  setIcon($("showVideo"), "video", show ? "Hide video" : "Show video");
  $("showVideo").append(show ? "Hide video" : "Show video");
  $("showVideo").setAttribute("aria-pressed", show);
  if (original) return;
  if (!show && !mixed) follower.stop();
  else if (linked())
    follower.seek(atTick(lastTick, starts, times, endTick, duration()).seconds);
}
$("showVideo").onclick = () => reveal($("sourcePanel").hidden);
source.onchange = () => {
  const wasPlaying = isPlaying() || !video.paused;
  useOriginal(source.value === "original", source.value === "mix");
  // The synth worker acknowledges Pause asynchronously. Use an explicit start
  // command when switching sources, otherwise the Play toggle can issue Pause again.
  if (wasPlaying) begin({ countIn: 0 });
};
function setLoop(on) {
  api.isLooping = on;
  $("tabLoop").setAttribute("aria-pressed", on);
}
function isSingle() {
  const r = api.playbackRange;
  if (!r || !timer) return false;
  const bar = timer.bar(r.startTick);
  return r.startTick === bar.start && r.endTick === bar.end;
}
function updateSingle() {
  $("oneBar").setAttribute("aria-pressed", isSingle());
  $("oneBar").title = isSingle()
    ? "Clear one-bar limit"
    : "Play just the current bar. Turn on Loop to repeat.";
}
function setRange(first, last, go = true) {
  if (!timer) return;
  const a = bounds(first),
    z = bounds(last);
  if (!a || !z || z.end <= a.start) return;
  const range = new alphaTab.synth.PlaybackRange();
  range.startTick = a.start;
  range.endTick = z.end;
  api.playbackRange = range;
  updateSingle();
  if (go) seek(a.start);
}
function navigateBar(index) {
  if (!timer || !count() || document.body.classList.contains("taking")) return;
  index = Math.min(count() - 1, Math.max(0, index));
  const wasPlaying = isPlaying() || !video.paused;
  const single = isSingle();
  if (leadCancel) pause();
  if (practicing()) {
    const from = $("firstBar"),
      to = $("lastBar"),
      span = +to.value - +from.value;
    if (single) {
      from.value = to.value = index + 1;
    } else if (index < +from.value - 1 || index > +to.value - 1) {
      from.value = index + 1;
      to.value = Math.min(count(), index + 1 + Math.max(0, span));
    }
    if (
      single ||
      index < current ||
      !api.playbackRange ||
      bounds(index).start >= api.playbackRange.endTick
    )
      setRange(+from.value - 1, +to.value - 1, false);
  } else if (single) setRange(index, index, false);
  else if (
    api.playbackRange &&
    (bounds(index).start < api.playbackRange.startTick ||
      bounds(index).start >= api.playbackRange.endTick)
  )
    api.playbackRange = null;
  pointer.set({ bar: index, beat: 0 });
  seek(bounds(index).start);
  updateSingle();
  if (wasPlaying && original && video.paused) play.click();
}
$("prevBar").onclick = () => navigateBar(current - 1);
$("nextBar").onclick = () => navigateBar(current + 1);
$("barNumber").onchange = (e) => {
  const value = Math.round(Number(e.target.value) || 1);
  e.target.blur();
  navigateBar(value - 1);
};
$("barNumber").onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    e.target.blur();
  }
};
$("oneBar").onclick = () => {
  if (!timer) return;
  const index = current;
  pause();
  if (isSingle()) {
    api.playbackRange = null;
    if (practicing()) {
      const start = index === count() - 1 ? 0 : index;
      $("firstBar").value = start + 1;
      $("lastBar").value = count();
      setRange(start, count() - 1, false);
      seek(bounds(index).start);
    } else seek(bounds(index).start);
  } else {
    if (practicing()) $("firstBar").value = $("lastBar").value = index + 1;
    setRange(index, index);
  }
  updateSingle();
};
document.addEventListener("keydown", (e) => {
  if (
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    $("tabsPage").hidden ||
    document.querySelector("dialog[open]") ||
    e.target.matches("input,textarea,select") ||
    document.body.classList.contains("taking")
  )
    return;
  if (e.code === "BracketLeft" || e.code === "BracketRight") {
    e.preventDefault();
    navigateBar(current + (e.code === "BracketLeft" ? -1 : 1));
  }
});
function begin({
  countIn = countInBars(),
  onStart,
  onError = (e) => notice(e.message),
} = {}) {
  stopLead();
  if (!timer || (original ? !linked() : !prepare())) return false;
  const ctx = api.player?.output?.context;
  if (original) activateClick().catch(() => {});
  const attempt = {};
  const fail = (error) => {
    if (pendingStart !== attempt) return;
    pause();
    onError(error);
  };
  const run = () => {
    if (pendingStart !== attempt) return;
    pendingStart = null;
    stopLead();
    if (original) {
      video
        .play()
        .then(() => {
          if (!video.paused) onStart?.();
        })
        .catch((error) => {
          icon(false);
          onError(error);
        });
      return;
    }
    if (api.play() === false) {
      pause();
      onError(Error("Playback is unavailable."));
      return;
    }
    if (mixed) follower.start();
    onStart?.();
  };
  if (countIn && !ctx) return false;
  pendingStart = attempt;
  if (countIn) {
    resumeAudio(ctx).catch(fail);
    const bar = doc.score.masterBars[current];
    const beats = bar.timeSignatureNumerator;
    const span = (times[current + 1] ?? duration()) - times[current];
    const beatSeconds =
      original && span > 0
        ? span / (beats * rate())
        : (60 * 4) /
          (timer.bpm(lastTick) * bar.timeSignatureDenominator * rate());
    follower.stop();
    $("tabsPage").classList.add("counting");
    $("lead").hidden = false;
    icon(true);
    leadCancel = countBefore(
      ctx,
      beats,
      countIn,
      beatSeconds,
      clickVolume(),
      (n) => {
        text($("lead"), "Count in · " + n);
      },
      run,
    );
  } else if (!original && ctx?.state !== "running") {
    icon(true);
    resumeAudio(ctx).then(run, fail);
  } else run();
  return true;
}
play.onclick = () => {
  if (active()) {
    pause();
    return;
  }
  const r = api.playbackRange;
  if (r && (lastTick < r.startTick || lastTick >= r.endTick - 1))
    seek(r.startTick);
  begin();
};
function setSpeed(n) {
  const value = +n.toFixed(3) + "×";
  if (!Array.from(speed.options).some((o) => o.value === value))
    speed.add(new Option(value, value), speed.options.length - 1);
  speed.value = value;
}
speed.onchange = () => {
  if (speed.value === "custom") {
    setSpeed(api.playbackSpeed);
    dialog("Playback speed");
    const percent = field(
      "Speed (%)",
      Math.round(100 * api.playbackSpeed),
      "number",
    );
    percent.min = 25;
    percent.max = 200;
    percent.step = 1;
    percent.required = true;
    action("Set speed", "check", () => {
      if (percent.reportValidity()) {
        setSpeed(+percent.value / 100);
        modal.close();
        speed.onchange();
      }
    });
    return;
  }
  if (leadCancel) pause();
  api.playbackSpeed = video.playbackRate = rate();
  if (original) clock(video.currentTime, duration());
  else scoreTime();
};
$("rewind").onclick = () => {
  pause();
  seek(api.playbackRange?.startTick || 0);
};
$("scrub").oninput = (e) =>
  seekSeconds((+e.target.dataset.end * e.target.value) / 10000);
$("tabLoop").onclick = () => setLoop(!api.isLooping);
api.playerReady.on(() => (play.disabled = false));
api.playerStateChanged.on((e) => {
  if (original || leadCancel) return;
  const running = e.state === alphaTab.synth.PlayerState.Playing;
  icon(running);
  if (!running) {
    follower.stop();
    rememberSong();
  }
});
api.playerPositionChanged.on((e) => {
  if (
    original ||
    loading ||
    !timer ||
    leadCancel ||
    !Number.isFinite(e.currentTick)
  )
    return;
  paint(e.currentTick);
  if (!linked() || (!mixed && $("sourcePanel").hidden)) return;
  const mapped = atTick(lastTick, starts, times, endTick, duration());
  if (!isPlaying() || e.isSeek) {
    follower.seek(mapped.seconds);
    return;
  }
  const i = mapped.i;
  const span = (starts[i + 1] ?? endTick) - starts[i];
  const seconds = (times[i + 1] ?? duration()) - times[i];
  follower.chase(
    mapped.seconds,
    (seconds * 16 * timer.bpm(lastTick) * rate()) / Math.max(1, span),
  );
});
api.beatMouseDown.on((b) => {
  if (!timer || document.body.classList.contains("taking")) return;
  if (leadCancel) pause();
  const tick = api.tickCache.getBeatStart(b);
  const index = b.voice.bar.index;
  if (isSingle() && index !== current) navigateBar(index);
  seek(tick);
});
api.playbackRangeChanged.on(updateSingle);
api.midiLoaded.on(() => {
  if (!doc.score || !api.tickCache?.masterBars.length) return;
  const bars = doc.score.masterBars;
  starts = bars.map((bar) => api.tickCache.getMasterBarStart(bar));
  timer = scoreClock(api.tickCache.masterBars, doc.score.tempo);
  endTick = timer.end;
  const available = linked();
  source.disabled = !available;
  if ((original || mixed) && !available) useOriginal(false);
  const tick = pendingTick ?? api.tickCache.getBeatStart(pointer.beat());
  pendingTick = null;
  seek(tick);
  updateSingle();
});
api.error.on((e) => notice("Player: " + e.message));
function load(project, data, raw, initial = position(project.id)) {
  pause();
  loading = true;
  const ok = studioApi.load(data, project.id, {
    ...initial,
    notation: initial.notation ?? position(project.id).notation,
  });
  loading = false;
  if (!ok) return false;
  song = { ...project, id: studioApi.id };
  setHarmonicaProject(song.id);
  current = initial.bar || 0;
  lastTick = initial.tick || 0;
  pendingTick = lastTick;
  rawBars = raw?.bars;
  starts = [];
  timer = null;
  playhead.reset();
  times = rawBars?.map((b) => b.ms / 1000) || [];
  const saved = initial.sync;
  if (saved?.length === times.length) times = saved;
  const media = !!project.sourceId;
  source.hidden = $("showVideo").hidden = !media;
  source.disabled = true;
  reveal(media && !initial.hidden);
  original = media && initial.original !== false;
  mixed = media && !original && !!initial.mixed;
  source.value = original ? "original" : mixed ? "mix" : "tabs";
  balance();
  if (media) {
    const id = project.sourceId;
    video.src = videoUrl(id);
    cue(current);
  } else {
    video.removeAttribute("src");
    video.load();
  }
  setSpeed(initial.speed || 1);
  if (!speed.value) speed.value = "1×";
  speed.onchange();
  if (initial.range)
    api.playbackRange = Object.assign(
      new alphaTab.synth.PlaybackRange(),
      initial.range,
    );
  api.isLooping = !!initial.loop;
  $("tabLoop").setAttribute("aria-pressed", api.isLooping);
  if (!!initial.click !== ($("metro").getAttribute("aria-pressed") === "true"))
    $("metro").click();
  icon(false);
  if (project.id)
    $("saveState").textContent = project.demo ? "Study" : "Saved locally";
  playback.dispatchEvent(new Event("song"));
  remember(song.id, { bar: current });
  return true;
}
$("syncMark").onclick = () => {
  if (!linked()) {
    notice(
      "Video sync needs the original number of bars. Undo the bar edits to restore it.",
    );
    return;
  }
  pause();
  const i = current;
  dialog("Sync bar " + (i + 1));
  const seconds = field("Start in seconds", times[i], "number");
  seconds.step = ".001";
  seconds.min = times[i - 1] + 0.001 || 0;
  seconds.max = (times[i + 1] ?? duration()) - 0.001;
  seconds.required = true;
  action(
    "Use current video time",
    "timer",
    () => (seconds.value = video.currentTime.toFixed(3)),
  );
  action("Save timing", "check", () => {
    if (!seconds.reportValidity()) return;
    times[i] = +seconds.value;
    remember(song.id, { sync: times });
    video.currentTime = times[i];
    cue(i);
    modal.close();
  });
};
function printScore() {
  const staff = pointer.staff();
  return {
    title: doc.score.title,
    subtitle: [
      staff.track.name,
      doc.score.tempo + " BPM",
      $("position").textContent.split("·").slice(3, 4).join(""),
    ].join(" · "),
    systems: systems(api, $("notation"), staff, linked() ? times : null),
  };
}
$("export").onclick = () => {
  dialog("Export song");
  action("GP7 · all tracks", "guitar", async () => {
    modal.close();
    try {
      await saveBlob(new Blob([studioApi.bytes()]), doc.score.title, "gp");
    } catch (e) {
      notice(e.message);
    }
  });
  for (const [label, index] of [
    ["MIDI · all tracks", undefined],
    ["MIDI · selected part", pointer.position.track],
  ]) {
    action(label, "music-2", async () => {
      try {
        const bytes = midiBytes(doc.score, api.settings, index);
        await saveBlob(
          new Blob([bytes], { type: "audio/midi" }),
          doc.score.title +
            (index === undefined ? "" : " - " + doc.score.tracks[index].name),
          "mid",
        );
        modal.close();
      } catch (e) {
        modal.close();
        notice(e.message);
      }
    });
  }
  action("Share offline HTML", "download", () => {
    dialog("Share offline HTML");
    content.append(
      node(
        "p",
        "One file with all parts, a downloadable GP score, an interactive player and sound. Open it in a desktop browser without installing Songestra. No chats or practice takes are included.",
      ),
    );
    const include = node("input");
    include.type = "checkbox";
    if (linked()) {
      const row = node("label", "Include original video and audio", "aiFile");
      row.prepend(include);
      content.append(
        row,
        node(
          "small",
          "Only share media you have permission to distribute. Embedding the video increases file size.",
        ),
      );
    }
    const build = action("Save HTML", "download", async () => {
      build.disabled = true;
      build.textContent = "Building lesson…";
      try {
        const name = doc.score.title,
          id = include.checked ? song.sourceId : null;
        const html = await lessonPage(
          studioApi.bytes(),
          pointer.position.track,
          id ? times.slice() : [],
          id ? (isDesktop ? true : video.src) : false,
          $("display").value,
        );
        await saveBlob(html, name, "html", id);
        if (build.isConnected) modal.close();
      } catch (e) {
        build.disabled = false;
        build.textContent = "Retry";
        content.append(node("p", e.message));
      }
    });
  });
  action("PDF · visible tracks", "file-text", async () => {
    modal.close();
    try {
      const res = await request("/export.pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(printScore()),
      });
      if (!res.ok) throw Error("Could not export PDF.");
      await saveBlob(await res.blob(), doc.score.title, "pdf");
    } catch (e) {
      notice(e.message);
    }
  });
};
window.addEventListener("pagehide", rememberSong);
setInterval(() => {
  if (song && !$("tabsPage").hidden && (isPlaying() || !video.paused))
    rememberSong();
}, 3000);
export const player = {
  playback,
  secondsAt,
  tickAt,
  seekSeconds,
  selectTicks,
  balance,
  get mixed() {
    return mixed;
  },
  get linked() {
    return linked();
  },
  get now() {
    return original ? video.currentTime : secondsAt(lastTick);
  },
  get end() {
    return linked() ? duration() : secondsAt(endTick);
  },
  passage,
  cueTake() {
    pause();
    seek(api.playbackRange?.startTick ?? bounds(current).start);
  },
  active,
  begin,
  seek,
  setRange,
  setLoop,
  navigateBar,
  prepare,
  load,
  printScore,
  pause,
  useOriginal,
  reveal,
  remember: rememberSong,
  get song() {
    return song;
  },
  get current() {
    return current;
  },
  get times() {
    return times;
  },
  get original() {
    return original;
  },
  get tick() {
    return lastTick;
  },
  clear() {
    pause();
    song = null;
    original = false;
    video.removeAttribute("src");
    video.load();
  },
};
