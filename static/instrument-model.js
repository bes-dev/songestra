const pitchNames = "C C♯ D D♯ E F F♯ G G♯ A A♯ B".split(" ");
export function pitchLabel(pitch) {
  return pitchNames[pitch % 12] + (Math.floor(pitch / 12) - 1);
}

export function instrumentView(staff) {
  if (staff.isPercussion) return "kit";
  if (staff.isStringed && staff.showTablature) {
    const program = staff.track.playbackInfo.program;
    return program >= 32 && program <= 39 ? "bass" : "fretboard";
  }
  if (staff.track.playbackInfo.program === 22) return "harmonica";
  return "keyboard";
}

export function activePitches(staves, index, tick) {
  const sounding = new Set();
  for (const staff of staves) {
    for (const voice of staff.bars[index]?.voices ?? []) {
      const beat = voice.beats.findLast((b) => b.playbackStart <= tick + 1);
      if (beat && tick < beat.playbackStart + beat.playbackDuration)
        for (const note of beat.notes) sounding.add(note.realValue);
    }
  }
  return sounding;
}

const kit = [
  ["Kick", [35, 36]],
  ["Snare", [37, 38, 40]],
  ["Clap", [39]],
  ["Hi-hat", [42, 44, 46]],
  ["Low tom", [41, 43, 45]],
  ["High tom", [47, 48, 50]],
  ["Crash", [49, 52, 55, 57]],
  ["Ride", [51, 53, 59]],
  ["Other", []],
];
const kitPitches = new Set(kit.flatMap(([, pitches]) => pitches));
export function kitPads() {
  return kit.map(([label, pitches]) => ({
    label,
    pitches: pitches.length
      ? pitches
      : Array.from({ length: 47 }, (_, i) => 35 + i).filter(
          (p) => !kitPitches.has(p),
        ),
  }));
}

export function harmonicaHoles(key) {
  const blow = [0, 4, 7, 12, 16, 19, 24, 28, 31, 36];
  const draw = [2, 7, 11, 14, 17, 21, 23, 26, 29, 33];
  return blow.map((pitch, i) => ({
    number: i + 1,
    blow: key + pitch,
    draw: key + draw[i],
  }));
}

const blackPitchClasses = new Set([1, 3, 6, 8, 10]);

// Concert piano, from A0 through C8 inclusive.
export const pianoKeys = Array.from({ length: 88 }, (_, i) => {
  const pitch = 21 + i;
  return { pitch, black: blackPitchClasses.has(pitch % 12) };
});
