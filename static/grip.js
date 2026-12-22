import { $ } from "./ui.js";
const pitches = "C C♯ D D♯ E F F♯ G G♯ A A♯ B".split(" ");
let previous;
export function drawGrip(bar, beat) {
  const staff = bar.staff,
    strings = staff.tuning.length,
    box = $("grip");
  const tuning = staff.tuning
    .slice()
    .reverse()
    .map((n) => pitches[n % 12])
    .join(" ");
  const label =
    ($("tuneName").textContent === "Custom tuning"
      ? tuning
      : $("tuneName").textContent) +
    (staff.capo ? " · Capo " + staff.capo : "");
  if ($("stageTuning").textContent !== label)
    $("stageTuning").textContent = label;
  if (
    strings < 3 ||
    strings > 9 ||
    staff.isPercussion ||
    !staff.showTablature
  ) {
    box.hidden = true;
    return;
  }
  const anchor = beat.voice.beats.findLast(
    (b) => b.index <= beat.index && b.chord,
  );
  const chord = anchor?.chord;
  const shape =
    chord?.strings?.length === strings && chord.strings.some((n) => n >= 0);
  const frets = shape
    ? chord.strings.slice().reverse()
    : Array(strings).fill(null);
  // An arpeggio can supply a partial grip if each played string has one unambiguous fret.
  let stable = false;
  if (chord && !shape) {
    const end =
      beat.voice.beats.find((b) => b.index > anchor.index && b.chord)
        ?.playbackStart ?? Infinity;
    const values = frets.map(() => new Set());
    for (const v of bar.voices)
      for (const b of v.beats) {
        if (b.playbackStart < anchor.playbackStart || b.playbackStart >= end)
          continue;
        for (const n of b.notes)
          if (!n.isDead && n.fret >= 0) values[n.string - 1]?.add(n.fret);
      }
    stable =
      values.every((v) => v.size <= 1) &&
      values.filter((v) => v.size).length >= 3;
    if (stable)
      values.forEach((v, i) => (frets[i] = v.size ? [...v][0] : null));
  }
  if (!shape && !stable)
    for (const voice of bar.voices) {
      const at = voice.beats.findLast(
        (b) => b.playbackStart <= beat.playbackStart,
      );
      if (at && at.playbackStart + at.playbackDuration > beat.playbackStart)
        for (const n of at.notes)
          if (n.string > 0 && !n.isDead && n.fret >= 0)
            frets[n.string - 1] = n.fret;
    }
  const name = chord?.name || (beat.isRest ? "Rest" : "Strings");
  const caption = shape
    ? "Chord diagram"
    : stable
      ? "Notes in passage"
      : "Live notes";
  const key = name + caption + JSON.stringify(frets);
  if (key === previous && !box.hidden) return;
  previous = key;
  box.hidden = false;
  box.firstElementChild.textContent = name;
  const hi = Math.max(...frets),
    lo = Math.min(...frets.filter((f) => f > 0));
  const start = hi > 5 ? lo : 1;
  const rows = Math.max(5, hi - start + 1);
  const w = 20 * (strings - 1),
    h = rows * 18;
  let svg =
    '<svg aria-hidden="true" viewBox="-28 -21 ' +
    (w + 53) +
    " " +
    (h + 30) +
    '">';
  for (let i = 0; i <= rows; i++)
    svg +=
      '<path d="M0 ' +
      i * 18 +
      "h" +
      w +
      '" stroke="currentColor" stroke-width="' +
      (!i && start === 1 ? 3 : 1) +
      '"/>';
  if (start > 1) svg += '<text x="-16" y="13">' + start + "</text>";
  frets.forEach((f, i) => {
    const x = i * 20;
    svg += '<path d="M' + x + " 0v" + h + '" stroke="currentColor"/>';
    if (f === null) return;
    if (f <= 0)
      svg += '<text x="' + x + '" y="-6">' + (f === 0 ? "○" : "×") + "</text>";
    else
      svg +=
        '<circle cx="' +
        x +
        '" cy="' +
        ((f - start) * 18 + 9) +
        '" r="7" fill="#d74431"/>';
  });
  box.lastElementChild.textContent = caption;
  box.querySelector("div").innerHTML = svg + "</svg>";
  box.setAttribute(
    "aria-label",
    name +
      " · " +
      frets.map((f) => (f === null ? "–" : f < 0 ? "mute" : f)).join(" "),
  );
}
