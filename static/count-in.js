// Schedule the count on the audio hardware clock, outside alphaTab's transport.
// The song, its cursor and its video do not start until the count-in ends.
export function countBefore(
  ctx,
  beatsPerBar,
  bars,
  beatSeconds,
  volume,
  onBeat,
  done,
) {
  const beats = beatsPerBar * bars;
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
    osc.frequency.value = n % beatsPerBar ? 930 : 1450;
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
    if (!cancelled) {
      cancelled = true;
      done();
    }
  };
  gate.start(start + beats * beatSeconds);
  return () => {
    if (cancelled) return;
    cancelled = true;
    gate.stop();
    for (const osc of clicks) osc.stop();
    loudness.disconnect();
  };
}
