// alphaTab owns the audio graph. Reuse its context and keep recovery independent
// of the OS device used for video or microphone capture.
export function guardSound(api, { report, rememberTick }) {
  const playing = () => api.playerState === alphaTab.synth.PlayerState.Playing;
  let context,
    deadline,
    rebuilding = false;
  function watch() {
    const next = api.player?.output?.context;
    if (next === context) return;
    context?.removeEventListener("statechange", check);
    context = next;
    context?.addEventListener("statechange", check);
  }
  function rebuild() {
    if (rebuilding || !api.score) return;
    rebuilding = true;
    clearTimeout(deadline);
    const mode = api.settings.player.playerMode;
    const tick = api.tickPosition;
    const range = api.playbackRange;
    context?.removeEventListener("statechange", check);
    context = null;
    try {
      api.pause();
      rememberTick(tick);
      api.settings.player.playerMode = alphaTab.PlayerMode.Disabled;
      api.updateSettings();
      api.settings.player.playerMode = mode;
      api.updateSettings();
      api.playbackRange = range;
      watch();
      api.player?.output?.activate?.();
      report("Restarting audio…");
    } catch (e) {
      rebuilding = false;
      report("Audio could not restart. " + e.message);
    } finally {
      api.settings.player.playerMode = mode;
    }
  }
  function check() {
    watch();
    if (!context || context.state === "running" || !playing() || rebuilding) {
      clearTimeout(deadline);
      deadline = null;
      return;
    }
    if (context.state === "closed") {
      rebuild();
      return;
    }
    // WebKit can interrupt a running context on a microphone or route change.
    context.resume().catch(() => {});
    if (deadline) return;
    deadline = setTimeout(() => {
      deadline = null;
      if (playing() && context?.state !== "running") {
        api.pause();
        report(
          "Audio was interrupted. Press Play to reconnect, or restart audio in song settings.",
        );
      }
    }, 2000);
  }
  function prepare() {
    watch();
    if (context?.state === "closed") {
      rebuild();
      return false;
    }
    if (context && context.state !== "running")
      context.resume().catch(() => {});
    return api.isReadyForPlayback && !rebuilding;
  }
  api.playerReady.on(() => {
    watch();
    if (rebuilding) {
      rebuilding = false;
      report("Audio restored. Press Play to continue.");
    }
  });
  api.playerStateChanged.on(check);
  window.addEventListener("focus", check);
  window.addEventListener("pageshow", check);
  document.addEventListener("visibilitychange", check);
  navigator.mediaDevices?.addEventListener("devicechange", check);
  return { prepare, rebuild };
}
