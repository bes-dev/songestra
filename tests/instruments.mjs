import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { encodeGp } from "../static/gp.js";
import {
  instrumentView,
  activePitches,
  harmonicaHoles,
  kitPads,
  pianoKeys,
} from "../static/instrument-model.js";

globalThis.alphaTab = createRequire(import.meta.url)(
  "../static/alphatab/alphaTab.min.js",
);
const bar = (first) => [{ ms: 0, slots: [first, "", "", ""] }];
const raw = {
  title: "Instrument study",
  artist: "",
  bpm: 96,
  meter: 4,
  name: "Piano",
  kind: "pitched",
  program: 0,
  capo: 0,
  tuning: ["1", "2", "3", "4"],
  bars: bar("1:60 2:64"),
  tracks: [
    {
      name: "Kit",
      kind: "drums",
      program: 0,
      capo: 0,
      tuning: ["1", "2", "3", "4"],
      bars: bar("1:36 2:42"),
    },
    {
      name: "Banjo",
      kind: "fretted",
      program: 105,
      capo: 0,
      tuning: ["D4", "B3", "G3", "D3", "G4"],
      bars: bar("1:2 5:0"),
    },
    {
      name: "Harmonica",
      kind: "pitched",
      program: 22,
      capo: 0,
      tuning: ["1", "2", "3", "4"],
      bars: bar("1:62"),
    },
  ],
};
const api = alphaTab.importer.ScoreLoader;
const score = api.loadScoreFromBytes(encodeGp(raw), new alphaTab.Settings());
const staves = score.tracks.map((t) => t.staves[0]);
assert.deepEqual(staves.map(instrumentView), [
  "keyboard",
  "kit",
  "fretboard",
  "harmonica",
]);
assert.deepEqual([...activePitches([staves[0]], 0, 0)], [60, 64]);
assert.deepEqual([...activePitches([staves[0]], 0, 1000)], []);
assert.deepEqual([...activePitches([staves[1]], 0, 0)].sort(), [36, 42]);
assert.deepEqual(staves[2].tuning, [62, 59, 55, 50, 67]);
assert.deepEqual(harmonicaHoles(60)[0], { number: 1, blow: 60, draw: 62 });
assert.equal(
  kitPads()
    .find((p) => p.label === "Ride")
    .pitches.includes(51),
  true,
);
assert.equal(pianoKeys.length, 88);
assert.deepEqual(pianoKeys[0], { pitch: 21, black: false });
assert.deepEqual(pianoKeys.at(-1), { pitch: 108, black: false });
assert.equal(pianoKeys.filter((key) => key.black).length, 36);

for (const tuning of [
  ["G2", "D2", "A1", "E1"],
  ["G2", "D2", "A1", "E1", "B0"],
]) {
  const bass = {
    ...raw,
    kind: "fretted",
    program: 33,
    tuning,
    bars: bar(tuning.length + ":0 1:5"),
    tracks: [],
  };
  const staff = api.loadScoreFromBytes(encodeGp(bass), new alphaTab.Settings())
    .tracks[0].staves[0];
  assert.equal(instrumentView(staff), "bass");
  assert.deepEqual(
    staff.tuning,
    tuning.length === 5 ? [43, 38, 33, 28, 23] : [43, 38, 33, 28],
  );
  assert.equal(staff.bars[0].voices[0].beats[0].notes.length, 2);
}
