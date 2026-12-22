// One-way video chase. Between seeks use the ratio of each recorded bar's
// duration to its score duration, with gentle phase correction for small drift.
export function createFollower(
  video,
  visible,
  audible = () => false,
  offset = () => 0,
) {
  let lastSeek = -Infinity,
    playing = false,
    previous = 0;
  function stop() {
    playing = false;
    video.pause();
    lastSeek = -Infinity;
  }
  function seek(seconds) {
    if (!visible() || !Number.isFinite(seconds)) return;
    if (Math.abs(video.currentTime - seconds) > 0.018) {
      video.currentTime = seconds;
      lastSeek = performance.now();
    }
    previous = seconds;
  }
  function chase(seconds, rate) {
    if (!visible()) {
      if (playing) stop();
      return;
    }
    seconds = Math.max(0, seconds + offset());
    const jump = seconds + 0.1 < previous;
    previous = seconds;
    const drift = seconds - video.currentTime;
    if (
      !video.seeking &&
      (jump ||
        (Math.abs(drift) > (audible() ? 0.105 : 0.22) &&
          performance.now() - lastSeek > 550))
    )
      seek(seconds);
    const correction =
      Math.abs(drift) < 0.22 ? Math.max(-0.1, Math.min(0.1, drift * 0.55)) : 0;
    const desired = Math.min(3, Math.max(0.25, rate + correction));
    if (Math.abs(video.playbackRate - desired) > 0.018)
      video.playbackRate = desired;
    if (!playing || video.paused) start();
  }
  function start() {
    if (visible()) {
      playing = true;
      video.muted = !audible();
      video.play().catch(() => {
        playing = false;
      });
    }
  }
  return { chase, stop, seek, start };
}
