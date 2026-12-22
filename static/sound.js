const START_TIMEOUT = 2400;

export async function resumeAudio(context) {
  if (!context) throw Error("No audio output is available.");
  if (context.state === "running") return;
  let timeout;
  try {
    await Promise.race([
      context.resume(),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () =>
            reject(
              Error("Audio could not start. Press Play again to reconnect."),
            ),
          START_TIMEOUT,
        );
      }),
    ]);
    if (context.state !== "running")
      throw Error("The audio device did not resume.");
  } finally {
    clearTimeout(timeout);
  }
}

// A running AudioContext does not guarantee that the worklet supplied samples.
export function guardSound(api, { report, rememberTick, interrupted }) {
  const playing = () => api.playerState === alphaTab.synth.PlayerState.Playing;
  const legacy = alphaTab.PlayerOutputMode.WebAudioScriptProcessor;
  let context, deadline, rebuildDeadline, snapshot;
  let lastProgress = 0,
    lastTick;

  function watch() {
    const next = api.player?.output?.context;
    if (next === context) return;
    context?.removeEventListener("statechange", check);
    context = next;
    context?.addEventListener("statechange", check);
  }

  function rebuild(compatible = false) {
    if (snapshot || !api.score) return;
    clearTimeout(deadline);
    const settings = api.settings.player;
    const mode = settings.playerMode;
    const tick = api.tickPosition;
    snapshot = {
      range: api.playbackRange,
      looping: api.isLooping,
      speed: api.playbackSpeed,
      volume: api.masterVolume,
      click: api.metronomeVolume,
    };
    context?.removeEventListener("statechange", check);
    context = null;
    try {
      api.pause();
      interrupted?.();
      rememberTick(tick);
      settings.playerMode = alphaTab.PlayerMode.Disabled;
      api.updateSettings();
      if (compatible) {
        settings.outputMode = legacy;
        // The script processor requires full stereo blocks even at 16 kHz.
        settings.bufferTimeInMilliseconds = 2100;
      }
      settings.playerMode = mode;
      report(
        compatible ? "Switching to compatible audio…" : "Restarting audio…",
      );
      rebuildDeadline = setTimeout(() => {
        snapshot = null;
        report(
          "The synth did not reload. Check the audio device or restart audio in song settings.",
        );
      }, 8000);
      api.updateSettings();
      watch();
    } catch (e) {
      clearTimeout(rebuildDeadline);
      snapshot = null;
      report("Audio could not restart. " + e.message);
    } finally {
      settings.playerMode = mode;
    }
  }

  function check() {
    watch();
    if (!playing() || snapshot || document.hidden) return;
    if (context?.state === "closed") {
      rebuild();
    } else if (context && context.state !== "running") {
      context.resume().catch(() => {});
    }
  }
  function guardProgress() {
    clearTimeout(deadline);
    if (!playing() || document.hidden || snapshot) return;
    deadline = setTimeout(() => {
      if (!playing() || document.hidden || snapshot) return;
      if (performance.now() - lastProgress < START_TIMEOUT - 50) {
        guardProgress();
        return;
      }
      if (
        context?.state === "running" &&
        api.settings.player.outputMode !== legacy
      ) {
        rebuild(true);
      } else {
        api.pause();
        interrupted?.();
        report(
          "Synth playback stopped responding. Press Play to reconnect or restart audio in song settings.",
        );
      }
    }, START_TIMEOUT);
  }

  api.playerPositionChanged.on((e) => {
    if (
      playing() &&
      Number.isFinite(e.currentTick) &&
      e.currentTick !== lastTick
    ) {
      lastTick = e.currentTick;
      lastProgress = performance.now();
    }
  });
  api.playerReady.on(() => {
    watch();
    if (!snapshot) return;
    const previous = snapshot;
    snapshot = null;
    clearTimeout(rebuildDeadline);
    api.playbackRange = previous.range;
    api.isLooping = previous.looping;
    api.playbackSpeed = previous.speed;
    api.masterVolume = previous.volume;
    api.metronomeVolume = previous.click;
    report("Audio restored. Press Play to continue.");
  });
  api.playerStateChanged.on(() => {
    lastProgress = performance.now();
    lastTick = undefined;
    check();
    guardProgress();
  });
  const reconnect = () => {
    check();
    guardProgress();
  };
  window.addEventListener("focus", reconnect);
  window.addEventListener("pageshow", reconnect);
  document.addEventListener("visibilitychange", reconnect);
  navigator.mediaDevices?.addEventListener("devicechange", reconnect);
  return {
    prepare() {
      watch();
      if (context?.state === "closed") rebuild();
      return api.isReadyForPlayback && !snapshot;
    },
    rebuild() {
      rebuild();
    },
  };
}
