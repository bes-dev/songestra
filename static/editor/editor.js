import { editValue } from "../ui.js";
import {
  MAX_FRET,
  beatLength,
  barLength,
  restBar,
  isFretted,
} from "./model.js";

const {
  Beat,
  Note,
  MasterBar,
  BendPoint,
  BendType,
  SlideOutType,
  VibratoType,
  HarmonicType,
  AccentuationType,
  JsonConverter,
} = alphaTab.model;
const TYPING_PAUSE = 800;

// Editing commands acting on the cursor position.
export function createEditor(doc, cursor, settings) {
  const { position } = cursor;
  const voice = () => cursor.bar().voices[0];
  const onBeat = (change) => () => doc.edit(() => change(cursor.beat()));
  const onNote = (change) => () =>
    cursor.note() && doc.edit(() => change(cursor.note()));
  const toggle = (field, on = true, off = false) =>
    onNote((note) => {
      note[field] = note[field] === on ? off : on;
    });
  let typed = {};
  let clipboard;

  function addNote(fret) {
    let note = cursor.note();
    if (!note) {
      note = new Note();
      note.string = position.string;
      cursor.beat().addNote(note);
    }
    note.fret = fret;
    cursor.beat().isEmpty = false;
    return note;
  }

  function setFret(fret) {
    if (isFretted(cursor.staff())) doc.edit(() => addNote(fret));
  }

  function typeDigit(digit) {
    const where = JSON.stringify(position);
    const combined = typed.fret * 10 + digit;
    const fret =
      where === typed.where &&
      Date.now() - typed.at < TYPING_PAUSE &&
      combined <= MAX_FRET
        ? combined
        : digit;
    typed = { where, fret, at: Date.now() };
    setFret(fret);
  }

  // Puts a pitch on the cursor string when it fits there, otherwise on the string where its fret is lowest.
  function enterPitch(pitch) {
    const tuning = cursor.staff().tuning;
    const fret = (string) => pitch - tuning[tuning.length - string];
    const string = [
      position.string,
      ...tuning.map((_, i) => tuning.length - i),
    ].find((s) => fret(s) >= 0 && fret(s) <= MAX_FRET);
    if (!string || !isFretted(cursor.staff())) return;
    cursor.set({ string });
    setFret(fret(string));
  }

  function insertBar(index) {
    const { score } = doc;
    const like = score.masterBars[Math.max(0, index - 1)];
    const master = new MasterBar();
    master.timeSignatureNumerator = like.timeSignatureNumerator;
    master.timeSignatureDenominator = like.timeSignatureDenominator;
    score.masterBars.splice(index, 0, master);
    for (const track of score.tracks)
      for (const staff of track.staves)
        staff.bars.splice(
          index,
          0,
          restBar(staff.bars[Math.max(0, index - 1)]),
        );
  }

  function deleteBar() {
    const { score } = doc;
    if (score.masterBars.length < 2) return;
    doc.edit(() => {
      score.masterBars.splice(position.bar, 1);
      for (const track of score.tracks)
        for (const staff of track.staves) staff.bars.splice(position.bar, 1);
    });
  }

  function insertBeat() {
    doc.edit(() => {
      const beat = new Beat();
      beat.duration = cursor.beat().duration;
      voice().beats.splice(position.beat + 1, 0, beat);
    });
    cursor.set({ beat: position.beat + 1 });
  }

  function deleteBeat() {
    doc.edit(() => {
      const { beats } = voice();
      beats.splice(position.beat, 1);
      if (!beats.length) beats.push(new Beat());
    });
  }

  // Past the end of the score a new beat is added, or a new bar when the last one is full.
  function moveBeat(step) {
    const { bar, beat } = position;
    const { beats } = voice();
    if (beats[beat + step]) return cursor.set({ beat: beat + step });
    if (step < 0) return bar && cursor.set({ bar: bar - 1, beat: Infinity });
    if (bar + 1 < doc.score.masterBars.length)
      return cursor.set({ bar: bar + 1, beat: 0 });
    const filled = beats.reduce((sum, b) => sum + beatLength(b), 0);
    if (filled < barLength(doc.score.masterBars[bar]) - 1e-6)
      return insertBeat();
    doc.edit(() => insertBar(bar + 1));
    cursor.set({ bar: bar + 1, beat: 0 });
  }

  function tie() {
    const previous =
      voice().beats[position.beat - 1] ??
      cursor.staff().bars[position.bar - 1]?.voices[0].beats.at(-1);
    const origin = previous?.notes.find((n) => n.string === position.string);
    if (!origin) return;
    doc.edit(() => {
      const note = addNote(origin.fret);
      note.isTieDestination = !note.isTieDestination;
    });
  }

  function bend(note) {
    const on = !note.hasBend;
    note.bendPoints = [];
    note.bendType = on ? BendType.Bend : BendType.None;
    if (on) {
      note.addBendPoint(new BendPoint(0, 0));
      note.addBendPoint(new BendPoint(BendPoint.MaxPosition, 4));
    }
  }

  // Applies to the bar under the cursor and the following bars that shared its time signature.
  function timeSignature() {
    const bars = doc.score.masterBars.slice(position.bar);
    const {
      timeSignatureNumerator: oldNumerator,
      timeSignatureDenominator: oldDenominator,
    } = bars[0];
    editValue(
      "Time signature",
      oldNumerator + "/" + oldDenominator,
      (value) => {
        const [numerator, denominator] = value.split("/").map(Number);
        if (
          !/^\d+\/\d+$/.test(value) ||
          numerator < 1 ||
          numerator > 64 ||
          ![1, 2, 4, 8, 16, 32, 64].includes(denominator)
        )
          throw Error("Use a time signature such as 4/4 or 6/8.");
        doc.edit(() => {
          for (const bar of bars) {
            if (
              bar.timeSignatureNumerator !== oldNumerator ||
              bar.timeSignatureDenominator !== oldDenominator
            )
              break;
            bar.timeSignatureNumerator = numerator;
            bar.timeSignatureDenominator = denominator;
          }
        });
      },
    );
  }

  function paste() {
    if (!clipboard) return;
    const source = JsonConverter.jsObjectToScore(clipboard.snapshot, settings)
      .tracks[clipboard.track].staves[0].bars[clipboard.bar];
    doc.edit(() => {
      cursor.bar().voices = source.voices;
    });
    cursor.set({ bar: position.bar + 1, beat: 0 });
  }

  const scale = (factor) =>
    onBeat((beat) => {
      beat.duration = Math.max(
        1,
        Math.min(64, Math.max(1, beat.duration) * factor),
      );
    });

  const commands = [
    { code: "ArrowLeft", run: () => moveBeat(-1) },
    { code: "ArrowRight", run: () => moveBeat(1) },
    { code: "ArrowUp", run: () => cursor.set({ string: position.string + 1 }) },
    {
      code: "ArrowDown",
      run: () => cursor.set({ string: position.string - 1 }),
    },
    {
      code: "Minus",
      label: "Longer",
      title: "Increase duration",
      run: scale(0.5),
    },
    {
      code: "Equal",
      label: "Shorter",
      title: "Decrease duration",
      run: scale(2),
    },
    {
      code: "Period",
      label: "•",
      title: "Dotted note",
      run: onBeat((beat) => {
        beat.dots = (beat.dots + 1) % 3;
      }),
    },
    {
      code: "Slash",
      label: "3",
      title: "Triplet",
      run: onBeat((beat) => {
        const on = beat.tupletNumerator !== 3;
        beat.tupletNumerator = on ? 3 : -1;
        beat.tupletDenominator = on ? 2 : -1;
      }),
    },
    {
      code: "KeyR",
      label: "Rest",
      title: "Rest",
      run: onBeat((beat) => {
        beat.notes = [];
      }),
    },
    {
      code: "Backspace",
      label: "⌫",
      title: "Delete note",
      run: onNote((note) => {
        note.beat.notes = note.beat.notes.filter((n) => n !== note);
      }),
    },
    {
      code: "Delete",
      run: onNote((note) => {
        note.beat.notes = note.beat.notes.filter((n) => n !== note);
      }),
    },
    { code: "KeyT", label: "Tie", title: "Tie to previous note", run: tie },
    {
      code: "KeyH",
      label: "H/P",
      title: "Hammer-on / pull-off",
      run: toggle("isHammerPullOrigin"),
    },
    {
      code: "KeyS",
      label: "Slide",
      title: "Slide",
      run: toggle("slideOutType", SlideOutType.Shift, SlideOutType.None),
    },
    {
      code: "KeyB",
      label: "Bend",
      title: "Whole-step bend",
      run: onNote(bend),
    },
    {
      code: "KeyV",
      label: "~",
      title: "Vibrato",
      run: toggle("vibrato", VibratoType.Slight, VibratoType.None),
    },
    {
      code: "KeyP",
      label: "P.M.",
      title: "Palm mute",
      run: toggle("isPalmMute"),
    },
    {
      code: "KeyL",
      label: "L.R.",
      title: "Let ring",
      run: toggle("isLetRing"),
    },
    { code: "KeyX", label: "X", title: "Dead note", run: toggle("isDead") },
    { code: "KeyG", label: "( )", title: "Ghost note", run: toggle("isGhost") },
    {
      code: "KeyA",
      label: ">",
      title: "Accent",
      run: toggle(
        "accentuated",
        AccentuationType.Normal,
        AccentuationType.None,
      ),
    },
    {
      code: "KeyN",
      label: "◇",
      title: "Natural harmonic",
      run: toggle("harmonicType", HarmonicType.Natural, HarmonicType.None),
    },
    { code: "KeyI", label: "+ Beat", title: "Insert beat", run: insertBeat },
    {
      code: "Backspace",
      shift: true,
      label: "− Beat",
      title: "Delete beat",
      run: deleteBeat,
    },
    {
      code: "KeyI",
      shift: true,
      label: "+ Bar",
      title: "Insert bar",
      run: () => doc.edit(() => insertBar(position.bar + 1)),
    },
    {
      code: "Backspace",
      mod: true,
      label: "− Bar",
      title: "Delete bar",
      run: deleteBar,
    },
    { code: "KeyM", label: "4/4", title: "Time signature", run: timeSignature },
    {
      code: "KeyC",
      mod: true,
      label: "Copy bar",
      title: "Copy bar",
      run: () => {
        clipboard = {
          snapshot: JsonConverter.scoreToJsObject(doc.score),
          ...position,
        };
      },
    },
    {
      code: "KeyV",
      mod: true,
      label: "Paste bar",
      title: "Replace bar from clipboard",
      run: paste,
    },
    { code: "KeyZ", mod: true, label: "↶", title: "Undo", run: doc.undo },
    {
      code: "KeyZ",
      mod: true,
      shift: true,
      label: "↷",
      title: "Redo",
      run: doc.redo,
    },
  ];

  return { commands, typeDigit, enterPitch };
}
