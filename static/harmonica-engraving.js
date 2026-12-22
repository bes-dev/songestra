import { harmonicaNotes, positionConflict } from "./harmonica-model.js";
import { pitchLabel } from "./instrument-model.js";

export function harmonicaSymbol(notes) {
  const sorted = notes.toSorted(
    (a, b) => (a.position?.hole ?? Infinity) - (b.position?.hole ?? Infinity),
  );
  const first = sorted[0]?.position;
  const chord =
    first &&
    sorted.length > 1 &&
    sorted.every(
      ({ position }) =>
        position && position.code === first.code[0] + position.hole,
    );
  const vibrato = Math.max(0, ...sorted.map((note) => note.vibrato));
  const symbol = chord
    ? (first.code[0] === "-" ? "−" : "") +
      sorted
        .map(({ position }) => position.hole)
        .join(sorted.some(({ position }) => position.hole === 10) ? "," : "")
    : sorted
        .map(({ position, pitch }) =>
          position
            ? position.code
                .replace(/^\+/, "")
                .replace(/^-/, "−")
                .replaceAll("'", "′")
            : pitchLabel(pitch) + "?",
        )
        .join("·");
  return symbol + (vibrato === 2 ? "≈" : vibrato ? "~" : "");
}

export function engraveHarmonicaBar(bar, key, zoom = 1) {
  const { timeSignatureNumerator: meter, timeSignatureDenominator: unit } =
    bar.masterBar;
  const pulse = 3840 / unit;
  const accents = Array.from({ length: meter }, (_, i) => i * pulse);
  const beats = bar.voices.flatMap((voice) =>
    voice.isEmpty && voice.index > 0 ? [] : voice.beats,
  );
  const timeline = new Map();
  function at(tick) {
    if (!timeline.has(tick)) timeline.set(tick, { enter: [], exit: [] });
    return timeline.get(tick);
  }
  at(0);
  for (const beat of beats) {
    const notes = harmonicaNotes(beat, key);
    if (!notes.length || beat.playbackDuration <= 0) continue;
    const start = Math.max(0, beat.playbackStart);
    const end = beat.playbackStart + beat.playbackDuration;
    if (end <= start) continue;
    const event = { notes };
    at(start).enter.push(event);
    at(end).exit.push(event);
  }
  const scoreEnd = Math.max(
    ...beats.map((b) => b.playbackStart + b.playbackDuration),
    0,
  );
  const end =
    bar.masterBar.isAnacrusis && scoreEnd > 0
      ? scoreEnd
      : Math.max(meter * pulse, scoreEnd);
  at(end);
  const marks = [...timeline.keys()].sort((a, b) => a - b);
  const sounding = new Set();
  const events = [];
  for (const [i, start] of marks.slice(0, -1).entries()) {
    const { enter, exit } = timeline.get(start);
    for (const event of exit) sounding.delete(event);
    for (const event of enter) sounding.add(event);
    const notes = [
      ...new Map(
        [...sounding].flatMap((event) =>
          event.notes.map((note) => [note.pitch, note]),
        ),
      ).values(),
    ];
    const attack = enter.some((event) => event.notes.some((note) => !note.tie));
    const previous = events.at(-1);
    const sameNotes =
      previous &&
      notes.length === previous.notes.length &&
      notes.every((note) =>
        previous.notes.some(
          (old) =>
            note.pitch === old.pitch &&
            note.position?.code === old.position?.code,
        ),
      );
    if (sameNotes && !attack) {
      previous.end = marks[i + 1];
    } else {
      const attacking = new Set(
        enter.flatMap((event) =>
          event.notes.filter((note) => !note.tie).map((note) => note.pitch),
        ),
      );
      events.push({ notes, start, end: marks[i + 1], attack, attacking });
    }
  }

  const ticks = [
    ...new Set([
      0,
      ...accents.filter((tick) => tick < end),
      ...events.map((event) => event.start),
      end,
    ]),
  ].sort((a, b) => a - b);
  const tracks = ticks.slice(0, -1).map((tick, i) => ({
    min: ((ticks[i + 1] - tick) / pulse) * 48,
    duration: ticks[i + 1] - tick,
  }));
  const beatLines = accents
    .filter((tick) => tick < end)
    .map((tick) => ticks.indexOf(tick) + 1);
  for (const event of events) {
    const held = event.notes.filter((note) => !event.attacking.has(note.pitch));
    const attacks = event.notes.filter((note) =>
      event.attacking.has(note.pitch),
    );
    event.symbol =
      held.length && attacks.length
        ? "↪" + harmonicaSymbol(held) + "·" + harmonicaSymbol(attacks)
        : harmonicaSymbol(event.notes);
    event.conflict = positionConflict(event.notes);
    event.column = ticks.indexOf(event.start) + 1;
    event.nextColumn = ticks.indexOf(event.end) + 1;
    const width = Math.max(
      18,
      event.symbol.length * 10 +
        (event.conflict ? 15 : 9) +
        (event.attack ? 0 : 11),
    );
    const columns = tracks.slice(event.column - 1, event.nextColumn - 1);
    const room = columns.reduce((sum, track) => sum + track.min, 0);
    if (width > room) {
      for (const track of columns) track.min *= width / room;
    }
  }
  return {
    pulse,
    beatLines,
    events,
    width: Math.max(
      225 * zoom,
      28 + tracks.reduce((sum, track) => sum + track.min * zoom, 0),
    ),
    grid: tracks
      .map(
        ({ min, duration }) =>
          `minmax(${(min * zoom).toFixed(2)}px, ${duration}fr)`,
      )
      .join(" "),
  };
}
