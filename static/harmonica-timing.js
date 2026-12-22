const isHarmonica = (part) => part.kind === "pitched" && part.program === 22;
const canEstimate = (part) =>
  isHarmonica(part) &&
  !part.harpDurations &&
  !part.bars.some((bar) => bar.slots.some((slot) => slot.includes("~")));

export function needsHarmonicaTiming(score) {
  return [score, ...(score.tracks ?? [])].some(canEstimate);
}

// Older transcriptions only marked attacks. Use the source envelope to bound a
// hold, stopping at the first quiet interval or at the next transcribed attack.
export function estimateHarmonicaTiming(score, wave, durationMs) {
  if (
    !Array.isArray(wave) ||
    wave.length < 2 ||
    !(durationMs > score.bars.at(-1)?.ms)
  )
    return score;
  const samplesPerMs = wave.length / durationMs;
  const level = (start, end) => {
    const first = Math.max(0, Math.floor(start * samplesPerMs));
    const last = Math.min(wave.length, Math.ceil(end * samplesPerMs));
    let sum = 0;
    for (let i = first; i < last; i++) sum += wave[i];
    return sum / Math.max(1, last - first);
  };
  function estimate(part) {
    if (!canEstimate(part)) return part;
    let held = "",
      floor = Infinity,
      estimated = false;
    const bars = part.bars.map((bar, i) => {
      const end = part.bars[i + 1]?.ms ?? durationMs;
      const unit = (end - bar.ms) / bar.slots.length;
      const slots = bar.slots.map((slot, j) => {
        const start = bar.ms + unit * j;
        if (slot.trim()) {
          floor = Math.max(0.1, level(start, start + Math.max(unit, 65)) * 0.4);
          held = slot
            .trim()
            .split(/\s+/)
            .map((token) => token + "~")
            .join(" ");
          return slot;
        }
        if (held && level(start, start + unit) >= floor) {
          estimated = true;
          return held;
        }
        held = "";
        return slot;
      });
      return { ...bar, slots };
    });
    return estimated ? { ...part, bars, harpEstimated: true } : part;
  }
  return { ...estimate(score), tracks: (score.tracks ?? []).map(estimate) };
}
