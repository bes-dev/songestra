export function atTick(tick, starts, times, endTick, duration) {
  const i = Math.max(
    0,
    starts.findLastIndex((t) => t <= tick),
  );
  const ratio = Math.max(
    0,
    Math.min(
      1,
      (tick - starts[i]) / Math.max(1, (starts[i + 1] ?? endTick) - starts[i]),
    ),
  );
  return {
    i,
    ratio,
    seconds: times[i] + ratio * ((times[i + 1] ?? duration) - times[i]),
  };
}
export function atTime(t, starts, times, endTick, duration) {
  const i = Math.max(
    0,
    times.findLastIndex((s) => s <= t),
  );
  const ratio = Math.max(
    0,
    Math.min(
      1,
      (t - times[i]) / Math.max(0.001, (times[i + 1] ?? duration) - times[i]),
    ),
  );
  return {
    i,
    ratio,
    tick: starts[i] + ratio * ((starts[i + 1] ?? endTick) - starts[i]),
  };
}

// Map within a played bar rather than assuming both performances start together.
export function compareTime(
  ref,
  seconds,
  takeDuration,
  originalDuration,
  reverse = false,
) {
  const points = ref.timeline.flatMap(([ms, n]) =>
    Number.isFinite(ref.sourceTimesMs?.[n - 1])
      ? [[ms / 1000, ref.sourceTimesMs[n - 1] / 1000, n]]
      : [],
  );
  if (!points.length) return 0;
  const axis = reverse ? 1 : 0;
  const i = Math.max(
    0,
    points.findLastIndex((p) => p[axis] <= seconds),
  );
  const a = points[i];
  const final = ref.sourceTimesMs[a[2]] / 1000;
  const b = points[i + 1] || [
    takeDuration,
    Number.isFinite(final) ? final : originalDuration,
  ];
  const span = b[axis] - a[axis];
  const ratio =
    span > 0 ? Math.min(1, Math.max(0, (seconds - a[axis]) / span)) : 0;
  const delta = b[1 - axis] - a[1 - axis];
  return a[1 - axis] + (Number.isFinite(delta) ? delta * ratio : 0);
}

// alphaTab's tick cache is in playback order, including repeated measures.
export function scoreClock(records, defaultBpm) {
  const segments = [];
  let seconds = 0,
    tick = 0,
    bpm = defaultBpm || 120;
  for (const record of records) {
    for (const change of record.tempoChanges) {
      if (change.tick < tick || !(change.tempo > 0)) continue;
      seconds += (change.tick - tick) / 16 / bpm;
      bpm = change.tempo;
      tick = change.tick;
      segments.push({ tick, bpm, seconds });
    }
  }
  if (!segments.length || segments[0].tick !== 0)
    segments.unshift({ tick: 0, bpm: defaultBpm || 120, seconds: 0 });
  function locate(rows, value, field) {
    let lo = 0,
      hi = rows.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid][field] <= value) lo = mid;
      else hi = mid;
    }
    return rows[lo];
  }
  const tempo = (t) => locate(segments, t, "tick");
  function elapsed(t) {
    const s = tempo(t);
    return s.seconds + (t - s.tick) / 16 / s.bpm;
  }
  function ticks(sec) {
    const s = locate(segments, sec, "seconds");
    return s.tick + (sec - s.seconds) * 16 * s.bpm;
  }
  return {
    elapsed,
    ticks,
    bpm: (t) => tempo(t).bpm,
    bar: (t) => locate(records, t, "start"),
    end: records.at(-1).end,
  };
}
