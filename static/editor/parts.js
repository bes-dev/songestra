import { Techniques } from "../fx.js";
// Keep the source immutable so a conflict can never leave a partially edited song.
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function compatible(a, b) {
  check(
    a.tuning.join() === b.tuning.join() && a.capo === b.capo,
    "Match the tuning and capo first.",
  );
  check(
    a.bars.length === b.bars.length,
    "Tracks must have the same number of bars.",
  );
}
function unique(notes, string, bar) {
  const strings = new Set();
  for (const n of notes) {
    const s = string(n);
    check(
      !strings.has(s),
      "Bar " +
        (bar + 1) +
        ": two notes use string " +
        s +
        " at the same time. Change one fingering first.",
    );
    strings.add(s);
  }
  return notes;
}
function partition(strings, rule) {
  let upper = 0,
    lower = 0;
  return {
    high(s, f) {
      const isHigh =
        rule.by === "pitch" ? strings[s - 1] + f >= rule.cut : s <= rule.cut;
      if (isHigh) upper++;
      else lower++;
      return isHigh;
    },
    validate() {
      check(
        upper && lower,
        "This split leaves one part empty. Choose another boundary.",
      );
    },
  };
}
export function arrangeTabs(source, index, rule, settings) {
  const { JsonConverter, Bar, Beat, Voice, Note } = alphaTab.model;
  const clone = () =>
    JsonConverter.jsObjectToScore(
      JsonConverter.scoreToJsObject(source),
      settings,
    );
  const song = clone(),
    tracks = song.tracks;
  const getStaff = (t) => {
    const s = t.staves[0];
    check(
      t.staves.length === 1 && s.isStringed && !s.isPercussion,
      "Choose a single-staff fretted track.",
    );
    return s;
  };
  const a = getStaff(tracks[index]);
  const length = a.tuning.length;
  const string = (n) => length + 1 - n.string;
  let selected = index;
  if (rule.merge !== undefined) {
    const b = getStaff(tracks[rule.merge]);
    compatible(a, b);
    a.bars.forEach((bar, i) => {
      const other = b.bars[i];
      const error =
        "Bar " +
        (i + 1) +
        ": align the voices and beat durations before merging.";
      const voices = (s) =>
        s.voices.filter((v, j) => !j || v.beats.some((t) => t.notes.length));
      const first = voices(bar),
        second = voices(other);
      check(first.length === second.length, error);
      first.forEach((v, j) => {
        const from = second[j].beats;
        check(v.beats.length === from.length, error);
        v.beats.forEach((beat, k) => {
          const otherBeat = from[k];
          check(
            [
              "duration",
              "dots",
              "tupletNumerator",
              "tupletDenominator",
              "graceType",
            ].every((key) => beat[key] === otherBeat[key]),
            error,
          );
          unique([...beat.notes, ...otherBeat.notes], string, i);
          {
            for (const id of Techniques.read(otherBeat, "beat")) {
              const fx = Techniques.lookup.get(id);
              if (
                !otherBeat.notes.length &&
                !["golpe", "deadSlapped"].includes(fx.key)
              )
                continue;
              if (beat.notes.length && fx.key === "dynamics") continue;
              check(
                !beat[fx.key] ||
                  beat[fx.key] === fx.value ||
                  !beat.notes.length,
                "Bar " + (i + 1) + ": conflicting beat techniques.",
              );
              Techniques.set(beat, id);
            }
          }
          for (const n of otherBeat.notes) beat.addNote(n);
          if (beat.notes.length) beat.isEmpty = false;
        });
      });
    });
    tracks[index].name = rule.name;
    tracks.splice(rule.merge, 1);
    if (rule.merge < index) selected--;
  } else {
    const duplicate = clone().tracks[index];
    const b = getStaff(duplicate);
    const used = new Set([
      9,
      ...tracks.flatMap((t) => [
        t.playbackInfo.primaryChannel,
        t.playbackInfo.secondaryChannel,
      ]),
    ]);
    const free = Array.from({ length: 16 }, (_, i) => i).filter(
      (i) => !used.has(i),
    );
    check(free.length, "No unused MIDI channel is available.");
    duplicate.playbackInfo.primaryChannel = free[0];
    duplicate.playbackInfo.secondaryChannel = free[1] ?? free[0];
    const split = partition(a.tuning, rule);
    // Re-key the duplicated rhythm. Every note survives on exactly one staff.
    a.bars.forEach((bar, i) => {
      b.bars[i].id = new Bar().id;
      bar.voices.forEach((v, j) => {
        const copy = b.bars[i].voices[j];
        copy.id = new Voice().id;
        v.beats.forEach((beat, k) => {
          const other = copy.beats[k];
          other.id = new Beat().id;
          if (rule.duplicate) {
            for (const note of other.notes) note.id = new Note().id;
            return;
          }
          const hi = beat.notes.map((n) => split.high(string(n), n.fret));
          beat.notes = beat.notes.filter((_, idx) => hi[idx]);
          other.notes = other.notes.filter((_, idx) => !hi[idx]);
          other.golpe = 0;
          other.deadSlapped = false;
          for (const dst of [beat, other])
            if (!dst.notes.length) {
              dst.pickStroke = 0;
              dst.brushType = 0;
              dst.slap = false;
              dst.pop = false;
              dst.tap = false;
            }
        });
      });
    });
    if (!rule.duplicate) {
      split.validate();
      tracks[index].name = rule.high;
    }
    duplicate.name = rule.low;
    tracks.splice(index + 1, 0, duplicate);
  }
  return { score: song, selected };
}
