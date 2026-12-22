import { Techniques } from "../fx.js";
// Build the articulation table before loading a score. The importer resets model ID counters.
const kitSounds = (() => {
  const imp = new alphaTab.importer.AlphaTexImporter();
  imp.initFromString(
    '\\title "Kit"\n.\n\\track "Kit"\n\\instrument percussion\n:4 ' +
      Object.keys(Techniques.drums).join(" "),
    new alphaTab.Settings(),
  );
  return imp.readScore().tracks[0].percussionArticulations;
})();
export function addDrums(score) {
  const { Track, Bar, Beat, Voice } = alphaTab.model;
  const track = new Track();
  track.name = "Drum kit";
  track.ensureStaveCount(1);
  Object.assign(track.playbackInfo, {
    primaryChannel: 9,
    secondaryChannel: 9,
    volume: 12,
  });
  track.percussionArticulations = kitSounds.slice();
  const staff = track.staves[0];
  staff.isPercussion = true;
  staff.showTablature = false;
  staff.showStandardNotation = true;
  for (const master of score.masterBars) {
    const bar = new Bar(),
      voice = new Voice();
    bar.addVoice(voice);
    staff.addBar(bar);
    const count =
      master.timeSignatureNumerator *
      (master.timeSignatureDenominator <= 4 ? 2 : 1);
    for (let j = 0; j < count; j++) {
      const beat = new Beat();
      beat.duration =
        master.timeSignatureDenominator <= 4
          ? master.timeSignatureDenominator * 2
          : master.timeSignatureDenominator;
      beat.isEmpty = false;
      voice.addBeat(beat);
    }
  }
  score.addTrack(track);
}
export function setDrums(track, beat, hits) {
  const sounds = kitSounds.slice();
  const table = track.percussionArticulations;
  if (!table.length) {
    for (const s of track.staves)
      for (const bar of s.bars)
        for (const v of bar.voices)
          for (const b of v.beats)
            for (const n of b.notes) {
              const match = sounds.findIndex(
                (p) => p.outputMidiNumber === n.realValue,
              );
              if (match < 0)
                throw Error(
                  "This kit has a custom mapping. Add a new drum track instead.",
                );
              n.percussionArticulation = match;
            }
    table.push(...sounds);
  }
  beat.notes = beat.notes.filter((n) => hits.has(n.realValue));
  for (const midi of hits) {
    if (beat.notes.some((n) => n.realValue === midi)) continue;
    let index = table.findIndex((p) => p.outputMidiNumber === midi);
    if (index < 0) {
      index = table.length;
      table.push(sounds.find((p) => p.outputMidiNumber === midi));
    }
    const note = new alphaTab.model.Note();
    note.percussionArticulation = index;
    beat.addNote(note);
  }
  beat.isEmpty = false;
}
