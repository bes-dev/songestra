import { Techniques } from "./fx.js";

// Snapshot only the selected instrument for the teacher. The local GP contains the full arrangement.
export function referenceFor(
  score,
  { trackIndex, first, last, speed, click, countIn, backing },
) {
  const track = score.tracks[trackIndex],
    staff = track.staves[0];
  if (!staff || first < 1 || last < first || last > score.masterBars.length)
    throw Error("Choose a valid practice range.");
  let bpm = score.tempo;
  const bars = [];
  for (let i = 0; i < last; i++) {
    const master = score.masterBars[i];
    const changes = master.tempoAutomations.map((a) => [
      a.ratioPosition,
      a.value,
    ]);
    if (changes[0]?.[0] === 0) bpm = changes[0][1];
    if (i >= first - 1) {
      const voices = staff.bars[i].voices.map((v) =>
        v.beats.map((b) => ({
          offset: b.playbackStart,
          length: b.playbackDuration,
          fx: Techniques.read(b, "beat"),
          notes: b.notes.map((n) => ({
            midi: n.realValue,
            ...(staff.showTablature && n.isStringed
              ? { string: staff.tuning.length + 1 - n.string, fret: n.fret }
              : {}),
            fx: Techniques.read(n, "note"),
            ...(n.isTieDestination ? { tie: true } : {}),
          })),
        })),
      );
      bars.push({
        number: i + 1,
        meter: [master.timeSignatureNumerator, master.timeSignatureDenominator],
        bpm,
        changes,
        voices,
      });
    }
    if (changes.length) bpm = changes.at(-1)[1];
  }
  return {
    title: score.title || "Untitled",
    artist: score.artist,
    track: track.name || "Track " + (trackIndex + 1),
    trackIndex,
    program: track.playbackInfo.program,
    kind: staff.isPercussion
      ? "drums"
      : staff.isStringed && staff.showTablature
        ? "fretted"
        : "pitched",
    first,
    last,
    speed,
    click,
    countIn,
    backing,
    tuning: staff.showTablature ? staff.tuning : [],
    capo: staff.capo,
    bars,
    timeline: [],
  };
}
export function barForMoment(ref, ms) {
  return ref.timeline.findLast(([at]) => at <= ms)?.[1] ?? ref.first;
}
export function takePayload(file, reference, gp) {
  const data = new TextEncoder().encode(JSON.stringify(reference));
  if (data.byteLength > 8000000 || gp.byteLength > 8000000)
    throw Error("Choose a shorter part or a smaller score.");
  return {
    body: new Blob([data, gp, file]),
    headers: {
      "x-reference-bytes": String(data.byteLength),
      "x-score-bytes": String(gp.byteLength),
    },
  };
}
export function leadInMs(ref) {
  if (!ref.countIn) return 0;
  const {
    meter: [beats, unit],
    bpm,
  } = ref.bars[0];
  return Math.round(
    (60000 * beats * 4 * (ref.countInBars ?? 1)) / (unit * bpm * ref.speed),
  );
}
export function momentBar(ref, moment) {
  return Number.isInteger(moment.bar) &&
    moment.bar >= ref.first &&
    moment.bar <= ref.last
    ? moment.bar
    : barForMoment(ref, moment.ms);
}
