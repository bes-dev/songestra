import { beatLength, noteName } from "./model.js";
import { TUNINGS } from "./tunings.js";

const LINE_WIDTH = 78;
const DEFAULT_TUNINGS = Object.values(TUNINGS);

// Text tablature of a staff: a sixteenth note takes three characters, longer beats proportionally more.
export function toAsciiTab(staff) {
  const bars = staff.bars.map((bar) => {
    const rows = staff.tuning.map(() => "-");
    for (const beat of bar.voices[0].beats) {
      const width = Math.max(1, Math.round(16 * beatLength(beat))) * 2 + 1;
      rows.forEach((row, i) => {
        const note = beat.notes.find(
          (n) => n.string === staff.tuning.length - i,
        );
        rows[i] =
          row +
          (note ? (note.isDead ? "x" : `${note.fret}`) : "-").padEnd(
            width,
            "-",
          );
      });
    }
    return rows;
  });

  const blocks = [];
  let block;
  for (const bar of bars) {
    if (!block || block[0].length + bar[0].length > LINE_WIDTH)
      blocks.push(
        (block = staff.tuning.map(
          (pitch) => `${noteName(pitch, false).padEnd(2)}|`,
        )),
      );
    bar.forEach((row, i) => {
      block[i] += `${row}|`;
    });
  }
  return blocks.map((rows) => rows.join("\n")).join("\n\n") + "\n";
}

function tabLine(line) {
  const [, label, body] = /^\s*([A-Ga-g][#b]?)?\s*[|:]?(.*?)\s*$/.exec(line);
  const noise = body.replace(/[-\d|]/g, "").length;
  return body.length > 3 && body.includes("-") && noise < body.length * 0.3
    ? { label, body }
    : null;
}

// Moves each string of a default tuning to the nearest pitch named by the labels of the tab.
function tuningFor(labels) {
  const base =
    DEFAULT_TUNINGS.find((t) => t.length === labels.length) ??
    DEFAULT_TUNINGS[0];
  return base.map((pitch, i) => {
    if (!labels[i]) return pitch;
    const name = labels[i][0].toUpperCase() + labels[i].slice(1);
    const wanted =
      { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[name[0]] +
      (name[1] === "#" ? 1 : name[1] === "b" ? -1 : 0);
    const delta = ((((wanted - pitch) % 12) + 18) % 12) - 6;
    return pitch + delta;
  });
}

// Converts text tablature to alphaTex, or returns null if the text has none.
// Text tabs carry no rhythm, so every column of notes becomes an eighth note.
export function parseAsciiTab(text) {
  const blocks = [];
  let block = [];
  for (const line of [...text.split(/\r?\n/), ""]) {
    const parsed = tabLine(line);
    if (parsed) block.push(parsed);
    else {
      if (block.length >= 4 && block.length <= 8) blocks.push(block);
      block = [];
    }
  }
  const strings = blocks[0]?.length;
  if (!strings) return null;

  const bars = [];
  for (const rows of blocks.filter((b) => b.length === strings)) {
    let beats = [];
    const width = Math.min(...rows.map((r) => r.body.length));
    for (let column = 0; column < width; column++) {
      if (rows.every((r) => r.body[column] === "|")) {
        if (beats.length) bars.push(beats);
        beats = [];
        continue;
      }
      const notes = rows.flatMap((r, i) => {
        const fret = /^\d{1,2}/.exec(r.body.slice(column))?.[0];
        return fret && !/\d/.test(r.body[column - 1] ?? "")
          ? [`${fret}.${i + 1}`]
          : [];
      });
      if (notes.length)
        beats.push(notes.length > 1 ? `(${notes.join(" ")})` : notes[0]);
    }
    if (beats.length) bars.push(beats);
  }
  if (!bars.length) return null;
  const tuning = tuningFor(blocks[0].map((r) => r.label))
    .map((pitch) => noteName(pitch))
    .join(" ");
  return `\\tuning ${tuning}\n.\n:8 ${bars.map((beats) => beats.join(" ")).join(" |\n")}`;
}
