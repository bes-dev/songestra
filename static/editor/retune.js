import { MAX_FRET } from "./model.js";

// Moves the notes of a staff to a new tuning, keeping their pitches (plus an optional transposition).
// Tunings are MIDI pitches from the highest string to the lowest; note.string 1 is the lowest.
// Notes keep their string when they can; others move to a free one, close to the previous hand position.
// Returns the number of notes that had to be shifted by an octave to stay playable.
export function retune(staff, target, transpose = 0) {
  const source = staff.tuning;
  const strings = target.length;
  const added = strings - source.length;
  const pitch = (note) =>
    note.fret + source[source.length - note.string] + transpose;
  const placed = new Map();
  let shifted = 0;
  let hand = null;

  for (const bar of staff.bars)
    for (const voice of bar.voices)
      for (const beat of voice.beats) {
        if (beat.notes.length > strings)
          beat.notes = beat.notes
            .sort((a, b) => pitch(b) - pitch(a))
            .slice(0, strings);
        const notes = beat.notes;
        if (!notes.length) continue;
        const pitches = notes.map(pitch);
        const preferred = notes.map(
          (n) =>
            placed.get(n.tieOrigin ?? n.hammerPullOrigin ?? n.slideOrigin) ??
            n.string + added,
        );
        const used = new Set();
        const pick = [];
        let best = { cost: Infinity };

        const search = (i, cost) => {
          if (cost >= best.cost) return;
          if (i === notes.length) {
            const fretted = pick.map((p) => p.fret).filter((f) => f > 0);
            const total =
              cost +
              (fretted.length && Math.max(...fretted) - Math.min(...fretted));
            if (total < best.cost) best = { cost: total, pick: [...pick] };
            return;
          }
          for (let string = 1; string <= strings; string++) {
            if (used.has(string)) continue;
            const raw = pitches[i] - target[strings - string];
            const octaves =
              raw < 0
                ? Math.ceil(-raw / 12)
                : raw > MAX_FRET
                  ? -Math.ceil((raw - MAX_FRET) / 12)
                  : 0;
            const fret = raw + octaves * 12;
            const reach =
              hand !== null && fret ? Math.abs(fret - hand) * 0.3 : 0;
            used.add(string);
            pick[i] = { string, fret, octaves };
            search(
              i + 1,
              cost +
                (string === preferred[i] ? 0 : 10) +
                Math.abs(octaves) * 100 +
                fret * 0.2 +
                reach,
            );
            used.delete(string);
          }
        };
        search(0, 0);

        notes.forEach((note, i) => {
          const { string, fret, octaves } = best.pick[i];
          note.string = string;
          note.fret = fret;
          placed.set(note, string);
          if (octaves) shifted++;
        });
        const fretted = best.pick.map((p) => p.fret).filter((f) => f > 0);
        if (fretted.length)
          hand = fretted.reduce((a, b) => a + b) / fretted.length;
      }

  staff.stringTuning.tunings = [...target];
  staff.stringTuning.name = "";
  return shifted;
}
