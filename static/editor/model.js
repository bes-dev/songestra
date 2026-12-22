const { Bar, Voice, Beat } = alphaTab.model;

export const MAX_FRET = 24;

// Length of a beat as a fraction of a whole note.
export function beatLength(beat) {
  if (beat.graceType) return 0;
  const base = beat.duration > 0 ? 1 / beat.duration : -beat.duration;
  return (
    (base * (2 - 0.5 ** beat.dots) * beat.tupletDenominator) /
    beat.tupletNumerator
  );
}

export function barLength(masterBar) {
  return masterBar.timeSignatureNumerator / masterBar.timeSignatureDenominator;
}

export function restBar(like) {
  const bar = new Bar();
  if (like)
    Object.assign(bar, {
      clef: like.clef,
      keySignature: like.keySignature,
      keySignatureType: like.keySignatureType,
    });
  const voice = new Voice();
  bar.addVoice(voice);
  voice.addBeat(new Beat());
  return bar;
}

export const isFretted = (staff) =>
  staff.isStringed && staff.showTablature && !staff.isPercussion;
export const noteName = (pitch, octave = true) =>
  alphaTab.model.Tuning.getTextForTuning(pitch, octave);
