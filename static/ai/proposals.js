import { Techniques } from "../fx.js";
import { arrangeTabs } from "../editor/parts.js";
import { retune } from "../editor/retune.js";
import {
  MAX_FRET,
  isFretted,
  barLength,
  beatLength,
  restBar,
} from "../editor/model.js";
const { JsonConverter, Note } = alphaTab.model;
export const copy = (score, settings) =>
  JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), settings);
function check(ok, msg) {
  if (!ok) throw Error(msg);
}
function integer(n, min, max, label) {
  check(Number.isInteger(n) && n >= min && n <= max, "Invalid " + label + ".");
  return n;
}
function item(list, index, label) {
  return list[integer(index, 1, list.length, label) - 1];
}
function fretted(score, index) {
  const track = item(score.tracks, index, "track");
  check(
    track.staves.length === 1 && isFretted(track.staves[0]),
    "Choose a fretted track with a single staff.",
  );
  return track.staves[0];
}
function change(score, e) {
  const staff = fretted(score, e.track);
  const bar = item(staff.bars, e.bar, "bar");
  const voice = item(bar.voices, e.voice ?? 1, "voice");
  const beat = item(voice.beats, e.beat, "beat");
  const string = (n) =>
    staff.tuning.length + 1 - integer(n, 1, staff.tuning.length, "string");
  const index = string(e.string);
  let note = beat.notes.find((n) => n.string === index);
  const original = note?.fret;
  let text = "String " + e.string + " · " + (original ?? "–");
  if (e.remove === true) {
    check(note, "Cannot remove a missing note.");
    beat.notes.splice(beat.notes.indexOf(note), 1);
    return { text: text + " → rest", kind: "remove" };
  }
  if (!note) {
    check(e.fret != null, "Missing fret for new note.");
    note = new Note();
    note.string = index;
    beat.addNote(note);
    beat.isEmpty = false;
  }
  if (e.moveTo !== undefined) {
    const destination = string(e.moveTo);
    check(
      !beat.notes.some((n) => n !== note && n.string === destination),
      "Two notes would use the same string.",
    );
    if (e.fret === undefined)
      note.fret += staff.tuning[e.string - 1] - staff.tuning[e.moveTo - 1];
    note.string = destination;
    text += " → string " + e.moveTo;
  }
  note.fret = integer(e.fret ?? note.fret, 0, MAX_FRET, "fret");
  text += " → " + note.fret;
  for (const [effects, on] of [
    [e.clearFx ?? [], false],
    [e.fx ?? [], true],
  ]) {
    check(Array.isArray(effects) && effects.length <= 32, "Invalid effects.");
    for (const id of effects) {
      const fx = Techniques.lookup.get(id);
      check(fx && fx.scope !== "drums", "Unknown guitar technique.");
      Techniques.set(fx.scope === "beat" ? beat : note, id, on);
      text += (on ? " + " : " − ") + fx.label;
    }
  }
  return { text, kind: original === undefined ? "add" : "change" };
}
function replaceVoice(score, a) {
  const staff = fretted(score, a.track);
  const bar = item(staff.bars, a.bar, "bar");
  const voice = item(bar.voices, a.voice ?? 1, "voice");
  check(
    Array.isArray(a.beats) && a.beats.length > 0 && a.beats.length <= 128,
    "Invalid rhythm.",
  );
  const chordId = voice.beats[0]?.chordId;
  const old = voice.beats.length;
  voice.beats = [];
  for (const [index, spec] of a.beats.entries()) {
    check(
      [1, 2, 4, 8, 16, 32, 64].includes(spec.duration),
      "Use whole through 64th notes.",
    );
    const beat = new alphaTab.model.Beat();
    beat.duration = spec.duration;
    beat.dots = integer(spec.dots ?? 0, 0, 2, "dots");
    if (spec.triplet === true) {
      beat.tupletNumerator = 3;
      beat.tupletDenominator = 2;
    }
    voice.addBeat(beat);
    check(
      Array.isArray(spec.notes) && spec.notes.length <= staff.tuning.length,
      "Invalid chord.",
    );
    const strings = new Set();
    for (const n of spec.notes) {
      check(!strings.has(n.string), "A chord uses the same string twice.");
      strings.add(n.string);
      change(score, {
        track: a.track,
        bar: a.bar,
        voice: a.voice,
        beat: index + 1,
        string: n.string,
        fret: n.fret,
        fx: n.fx,
      });
    }
  }
  if (chordId) voice.beats[0].chordId = chordId;
  const length = voice.beats.reduce((total, b) => total + beatLength(b), 0);
  check(
    Math.abs(length - barLength(score.masterBars[a.bar - 1])) < 1e-6,
    "Bar " + a.bar + " does not match the time signature.",
  );
  return {
    kind: "change",
    track: a.track,
    bar: a.bar,
    voice: a.voice,
    text:
      "Replace voice " +
      (a.voice ?? 1) +
      " · " +
      old +
      " → " +
      a.beats.length +
      " beats",
  };
}
function arrange(score, a, settings) {
  const staff = fretted(score, a.track);
  const name = String(a.name || staff.track.name + " variation")
    .trim()
    .slice(0, 70);
  const i = a.track - 1;
  if (a.operation === "retune") {
    check(
      Array.isArray(a.tuning) && a.tuning.length === staff.tuning.length,
      "Keep the same number of strings.",
    );
    const target = a.tuning.map((t) => integer(t, 0, 127, "pitch"));
    const shifted = retune(
      staff,
      target,
      integer(a.transpose ?? 0, -24, 24, "transposition"),
    );
    return {
      score,
      selected: i,
      text:
        "Retune to " +
        target.join(" ") +
        (shifted ? " · " + shifted + " octave shifts" : ""),
    };
  }
  let rule;
  if (a.operation === "merge") {
    fretted(score, a.other);
    check(a.other !== a.track, "Select two different tracks.");
    rule = { merge: a.other - 1, name };
  } else if (a.operation === "split") {
    rule = {
      by: "strings",
      cut: integer(a.cut, 1, staff.tuning.length - 1, "split"),
      high: "Treble",
      low: "Bass",
    };
  } else if (["duplicate", "add"].includes(a.operation))
    rule = { duplicate: true, low: name };
  else throw Error("Unknown arrangement.");
  const next = arrangeTabs(score, i, rule, settings);
  if (rule.duplicate) {
    next.selected = i + 1;
    if (a.operation === "add") {
      const newTrack = next.score.tracks[next.selected];
      newTrack.staves[0].bars = staff.bars.map((b) => restBar(b));
    }
  }
  return {
    ...next,
    text:
      a.operation +
      " · " +
      staff.track.name +
      (rule.merge !== undefined ? " + " + score.tracks[rule.merge].name : ""),
  };
}
export function propose(base, actions, settings, omit = new Set()) {
  let score = copy(base, settings),
    selected = 0;
  const changes = [];
  for (const a of actions) {
    if (a.name === "propose_edits") {
      check(
        Array.isArray(a.args.edits) && a.args.edits.length > 0,
        "No edits received.",
      );
      for (const e of a.args.edits) {
        if (omit.has(e.bar)) continue;
        const detail = change(score, e);
        if (!changes.length) selected = e.track - 1;
        changes.push({
          ...detail,
          track: e.track,
          bar: e.bar,
          voice: e.voice,
          beat: e.beat,
          string: e.string,
          moveTo: e.moveTo,
        });
      }
    } else if (a.name === "replace_bar") {
      if (omit.has(a.args.bar)) continue;
      changes.push(replaceVoice(score, a.args));
      if (changes.length === 1) selected = a.args.track - 1;
    } else if (a.name === "arrange_track") {
      const next = arrange(score, a.args, settings);
      score = next.score;
      selected = next.selected;
      changes.push({ kind: "arrange", track: selected + 1, text: next.text });
    } else throw Error("Unexpected edit.");
    check(changes.length <= 2000, "Try a shorter range.");
  }
  check(changes.length, "Select at least one bar.");
  return { score: copy(score, settings), changes, selected };
}
export function exercise(score, args) {
  const first = integer(
    args.first ?? 1,
    1,
    score.masterBars.length,
    "start bar",
  );
  const last = integer(
    args.last ?? (args.first ? first : score.masterBars.length),
    first,
    score.masterBars.length,
    "last bar",
  );
  if (args.track !== undefined) item(score.tracks, args.track, "track");
  if (args.speed !== undefined)
    check(
      Number.isFinite(args.speed) && args.speed >= 0.25 && args.speed <= 2,
      "Invalid speed.",
    );
  for (const flag of ["solo", "loop", "play", "click"])
    if (args[flag] !== undefined)
      check(typeof args[flag] === "boolean", "Invalid " + flag + ".");
  return { ...args, first, last };
}

export function scopeEdits(actions, marks) {
  if (!marks?.length) return;
  for (const a of actions) {
    const edits = a.name === "propose_edits" ? a.args.edits : [a.args];
    for (const e of edits)
      check(
        a.name !== "arrange_track" &&
          marks.some(
            (m) => e.track === m.track && e.bar >= m.first && e.bar <= m.last,
          ),
        "Proposal goes beyond the marked bars. Ask AI to narrow the change.",
      );
  }
}
