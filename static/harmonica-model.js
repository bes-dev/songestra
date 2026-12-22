import { harmonicaHoles, pitchLabel } from "./instrument-model.js";

export function harmonicaPositions(key) {
  const naturals = [],
    bends = [],
    overs = [];
  for (const { number, blow, draw } of harmonicaHoles(key)) {
    const sign = blow > draw ? "+" : "-";
    const higher = Math.max(blow, draw);
    const add = (list, pitch, code, technique) =>
      list.push({ hole: number, pitch, code, technique });
    add(naturals, blow, "+" + number, "Blow");
    add(naturals, draw, "-" + number, "Draw");
    for (let steps = 1; steps < Math.abs(blow - draw); steps++) {
      add(
        bends,
        higher - steps,
        sign + number + "'".repeat(steps),
        sign === "+" ? "Blow bend" : "Draw bend",
      );
    }
    if ([1, 4, 5, 6, 7, 9, 10].includes(number)) {
      add(
        overs,
        higher + 1,
        (sign === "+" ? "-" : "+") + number + "o",
        sign === "+" ? "Overdraw" : "Overblow",
      );
    }
  }
  return [...naturals, ...bends, ...overs];
}

const charts = new Map();
export function harmonicaChart(key) {
  if (!charts.has(key)) {
    const chart = new Map();
    for (const position of harmonicaPositions(key)) {
      if (!chart.has(position.pitch)) chart.set(position.pitch, []);
      chart.get(position.pitch).push(position);
    }
    charts.set(key, chart);
  }
  return charts.get(key);
}

function openingText(track) {
  const firstBar = track.staves[0]?.bars[0];
  return firstBar?.voices[0]?.beats[0]?.text ?? "";
}
export function estimatedHarmonicaTiming(track) {
  return openingText(track).includes("HarpTiming=estimated");
}

export function identifiedKey(track) {
  const text = openingText(track);
  const key = Number(text.match(/(?:^|\s)HarpKey=(\d{2})(?=\s|$)/)?.[1]);
  return key >= 43 && key <= 71 ? key : null;
}

function matchChord(choices, breath, used = 0, index = 0) {
  if (index === choices.length) return [];
  for (const position of choices[index]) {
    const hole = 1 << position.hole;
    if (used & hole || position.code[0] !== breath) continue;
    const rest = matchChord(choices, breath, used | hole, index + 1);
    if (rest) return [position, ...rest];
  }
  return null;
}

export function positionConflict(notes) {
  if (notes.length < 2) return false;
  const positions = notes.map((note) => note.position).filter(Boolean);
  return (
    new Set(positions.map((p) => p.code[0])).size > 1 ||
    new Set(positions.map((p) => p.hole)).size < positions.length
  );
}

const tabCache = new WeakMap();

export function harmonicaNotes(beat, key) {
  const cached = tabCache.get(beat);
  if (cached?.key === key) return cached.notes;
  const notes = mapNotes(beat, key, true);
  tabCache.set(beat, { key, notes });
  return notes;
}

const tieStarts = new WeakMap();
function tieStart(note) {
  const ties = [];
  let origin = note;
  while (origin.tieOrigin && origin.tieOrigin !== origin) {
    const known = tieStarts.get(origin);
    if (known) {
      origin = known;
      break;
    }
    ties.push(origin);
    origin = origin.tieOrigin;
  }
  for (const tied of ties) tieStarts.set(tied, origin);
  return origin;
}

function mapNotes(beat, key, keepPosition) {
  const chart = harmonicaChart(key);
  const marked = new Map(
    Array.from(
      (beat.text || "").matchAll(
        /(?:^|\s)Harp(\d{2,3})=([+-]\d{1,2}(?:'{1,3}|o)?)(?=\s|$)/g,
      ),
      ([, pitch, code]) => [Number(pitch), code],
    ),
  );
  const choices = beat.notes.map((note) => {
    const positions = chart.get(note.realValue) ?? [];
    const origin =
      keepPosition && note.isTieDestination ? tieStart(note) : null;
    const held =
      origin?.beat && origin.beat !== beat
        ? (tabCache.get(origin.beat)?.key === key
            ? tabCache.get(origin.beat).notes
            : mapNotes(origin.beat, key, false)
          ).find((n) => n.pitch === origin.realValue)?.position
        : null;
    const given = positions.find(
      ({ code }) => code === marked.get(note.realValue),
    );
    return { positions, given, held };
  });
  const targets = choices.map(({ positions, given, held }) =>
    held || given ? [held || given] : positions,
  );
  const chord =
    targets.length > 1 &&
    (matchChord(targets, "+") ?? matchChord(targets, "-"));
  return beat.notes.map((note, index) => {
    const pitch = note.realValue;
    const { positions, given, held } = choices[index];
    const position = held ?? given ?? (chord || [])[index] ?? positions[0];
    const alternatives = positions.filter((p) => p !== position);
    const source = held
      ? "Continued note"
      : given
        ? "From transcription"
        : "Mapped from pitch";
    const label = position
      ? [
          position.technique,
          pitchLabel(pitch),
          source,
          alternatives.length &&
            "Other positions for this pitch: " +
              alternatives.map((p) => p.code).join(", "),
        ]
          .filter(Boolean)
          .join(" · ")
      : pitchLabel(pitch) + " · No position in this Richter key";
    const vibrato = note.vibrato || 0;
    return {
      position,
      alternatives,
      pitch,
      given: !!given,
      label: label + (vibrato ? " · Vibrato" : ""),
      tie: note.isTieDestination,
      vibrato,
    };
  });
}
