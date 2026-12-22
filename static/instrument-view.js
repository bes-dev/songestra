import { harmonicaKey } from "./harmonica-view.js";
import { harmonicaNotes } from "./harmonica-model.js";
import { $, node } from "./ui.js";
import { drawNeck } from "./neck.js";
import { Techniques } from "./fx.js";
import {
  instrumentView,
  activePitches,
  pitchLabel,
  pianoKeys,
  kitPads,
  harmonicaHoles,
} from "./instrument-model.js";

const box = $("neck"),
  toggle = $("fretboard"),
  controls = $("instrumentKeys");
const fretCanvas = $("strings"),
  notes = $("nowNotes");
const labels = {
  fretboard: "Fretboard",
  bass: "Bass fretboard",
  keyboard: "Keyboard",
  kit: "Drum kit",
  harmonica: "Harmonica",
};
let latest,
  rendered,
  buttons = [],
  harpHoles = [],
  previousNotes = "",
  previousPianoNotes = "";
const opened = new Map();

function seek(pitches, label, code) {
  if (!latest) return;
  const [bar, tick] = latest;
  const wanted = new Set(pitches);
  let first, next;
  for (const staff of bar.staff.track.staves) {
    for (const candidate of staff.bars) {
      for (const voice of candidate.voices) {
        for (const beat of voice.beats) {
          if (
            code
              ? !harmonicaNotes(beat, harmonicaKey(staff.track)).some(
                  (note) => note.position?.code === code,
                )
              : !beat.notes.some((n) => wanted.has(n.realValue))
          )
            continue;
          first ??= beat;
          if (
            candidate.index > bar.index ||
            (candidate.index === bar.index && beat.playbackStart > tick + 5)
          ) {
            if (
              !next ||
              next.voice.bar.index > candidate.index ||
              (next.voice.bar.index === candidate.index &&
                next.playbackStart > beat.playbackStart)
            )
              next = beat;
          }
        }
      }
    }
  }
  if (next || first)
    box.dispatchEvent(new CustomEvent("neckseek", { detail: next || first }));
  else notes.textContent = label + " · No matching note in this part";
}
function add(parent, label, pitches, className = "", code) {
  const button = node("button", label, className);
  button.type = "button";
  button.ariaLabel = label + " · Find next occurrence";
  button.onclick = () => seek(pitches, label, code);
  parent.append(button);
  buttons.push({ button, pitches, code });
  return button;
}
// Offset the outer accidentals of each group to leave room for the neighboring white keys.
function blackKeyOffset(pitch) {
  switch (pitch % 12) {
    case 1:
    case 6:
      return "86%";
    case 3:
    case 10:
      return "114%";
    default:
      return "100%";
  }
}
function keyboard() {
  const strip = node("div", "", "piano-keys");
  let previous;
  for (const { pitch, black } of pianoKeys) {
    const label = pitchLabel(pitch);
    if (!black) {
      previous = node("div", "", "piano-cell");
      strip.append(previous);
    }
    const button = add(
      previous,
      label,
      [pitch],
      black ? "piano-black" : "piano-white",
    );
    button.replaceChildren();
    if (black)
      button.style.setProperty("--black-offset", blackKeyOffset(pitch));
    if (!black && (pitch === 21 || pitch % 12 === 0)) {
      previous.append(node("span", label, "piano-octave"));
    }
  }
  controls.append(strip);
}

function followPiano(pitches) {
  const signature = [...pitches].sort((a, b) => a - b).join(",");
  if (signature === previousPianoNotes) return;
  previousPianoNotes = signature;
  if (!pitches.size || controls.scrollWidth <= controls.clientWidth) return;

  const viewport = controls.getBoundingClientRect();
  const sounding = buttons
    .filter(({ pitches: [pitch] }) => pitches.has(pitch))
    .map(({ button }) => button.getBoundingClientRect());
  if (!sounding.length) return;
  const left = sounding[0].left;
  const right = sounding.at(-1).right;
  if (left >= viewport.left && right <= viewport.right) return;
  controls.scrollLeft +=
    (left + right) / 2 - (viewport.left + viewport.right) / 2;
}

function harmonica(key) {
  const strip = node("div", "", "harmonica-holes");
  harpHoles = [];
  for (const hole of harmonicaHoles(key)) {
    const cell = node("div", "", "harmonica-hole");
    cell.append(node("strong", String(hole.number)));
    for (const [sign, pitch] of [
      ["+", hole.blow],
      ["-", hole.draw],
    ]) {
      const title =
        (sign === "+" ? "Blow" : "Draw") + " · " + pitchLabel(pitch);
      const button = add(cell, title, [pitch], "", sign + hole.number);
      button.textContent = sign + " " + pitchLabel(pitch);
    }
    const effect = node("span", "", "harpEffect");
    cell.append(effect);
    harpHoles.push({ cell, effect });
    strip.append(cell);
  }
  controls.append(strip);
}
export function drawInstrument(bar, tick) {
  latest = [bar, tick];
  const track = bar.staff.track;
  const view = instrumentView(bar.staff);
  const fretted = view === "fretboard" || view === "bass";
  if (toggle.textContent !== labels[view]) {
    toggle.textContent = labels[view];
    box.hidden = !(opened.get(view) ?? !fretted);
    toggle.ariaPressed = String(!box.hidden);
  }
  $("noteNames").hidden = !fretted;
  fretCanvas.hidden = !fretted;
  controls.hidden = fretted;
  if (box.hidden) return;
  if (fretted) {
    drawNeck(bar, tick);
    return;
  }

  const pitches =
    view === "harmonica"
      ? new Set()
      : activePitches(track.staves, bar.index, tick);
  const key = view === "harmonica" ? harmonicaKey(track) : null;
  const signature = view === "harmonica" ? view + "/" + key : view;
  if (rendered !== signature) {
    controls.replaceChildren();
    controls.dataset.instrument = view;
    controls.ariaLabel =
      view === "keyboard"
        ? "Piano keyboard, 88 keys from A0 to C8"
        : labels[view];
    previousPianoNotes = "";
    buttons = [];
    if (view === "keyboard") keyboard();
    if (view === "kit")
      for (const pad of kitPads())
        add(controls, pad.label, pad.pitches, "kit-pad");
    if (view === "harmonica") harmonica(key);
    rendered = signature;
  }
  const tabNotes =
    view === "harmonica"
      ? track.staves.flatMap((staff) =>
          (staff.bars[bar.index]?.voices ?? []).flatMap((voice) => {
            const beat = voice.beats.findLast((b) => b.playbackStart <= tick);
            return beat && tick < beat.playbackStart + beat.playbackDuration
              ? harmonicaNotes(beat, key)
              : [];
          }),
        )
      : [];
  const positions = tabNotes.flatMap(({ position }) =>
    position ? [position] : [],
  );
  for (const { button, pitches: hits, code } of buttons) {
    const active = code
      ? positions.some((p) => p.code === code)
      : hits.some((p) => pitches.has(p));
    if (button.classList.contains("sounding") !== active)
      button.classList.toggle("sounding", active);
  }
  if (view === "keyboard") followPiano(pitches);
  if (view === "harmonica") {
    harpHoles.forEach(({ cell, effect }, index) => {
      const current = positions.filter((p) => p.hole === index + 1);
      cell.classList.toggle("sounding", current.length > 0);
      const label = current
        .filter((p) => p.code.length > String(p.hole).length + 1)
        .map((p) => p.code)
        .join(" ");
      if (effect.textContent !== label) effect.textContent = label;
    });
  }
  const names = [...pitches]
    .sort((a, b) => a - b)
    .map((p) =>
      view === "kit" ? Techniques.drums[p] || String(p) : pitchLabel(p),
    );
  const text =
    (view === "harmonica"
      ? tabNotes
          .map(({ position, pitch }) =>
            position
              ? position.code + " " + position.technique.toLowerCase()
              : pitchLabel(pitch) + " · check key",
          )
          .join("  /  ")
      : names.join(" · ")) || "Rest";
  if (previousNotes !== text || notes.textContent !== text)
    notes.textContent = previousNotes = text;
}

toggle.onclick = () => {
  box.hidden = !box.hidden;
  toggle.ariaPressed = String(!box.hidden);
  if (latest) opened.set(instrumentView(latest[0].staff), !box.hidden);
  if (latest) drawInstrument(...latest);
};
