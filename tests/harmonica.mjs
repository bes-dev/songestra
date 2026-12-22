import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { encodeGp } from "../static/gp.js";
import { estimateHarmonicaTiming } from "../static/harmonica-timing.js";
import {
  engraveHarmonicaBar,
  harmonicaSymbol,
} from "../static/harmonica-engraving.js";

import {
  harmonicaChart,
  harmonicaNotes,
  identifiedKey,
  positionConflict,
} from "../static/harmonica-model.js";

globalThis.alphaTab = createRequire(import.meta.url)(
  "../static/alphatab/alphaTab.min.js",
);

const onC = harmonicaChart(60);
assert.deepEqual(
  onC.get(67).map((p) => p.code),
  ["-2", "+3"],
);
assert.deepEqual(
  onC.get(69).map((p) => p.code),
  ["-3''"],
);
assert.equal(onC.get(82)[0].code, "+6o");
assert.equal(onC.get(85)[0].code, "-7o");
assert.equal(onC.get(94)[0].code, "+10''");
assert.equal(harmonicaChart(55).get(77)[0].code, "+6o");

const raw = {
  title: "Richter technique study",
  artist: "",
  bpm: 96,
  meter: 4,
  name: "Harmonica",
  kind: "pitched",
  program: 22,
  harpKey: 60,
  capo: 0,
  tuning: ["1", "2", "3", "4"],
  bars: [
    {
      ms: 0,
      slots: ["1:69", "1:82", "1:85", "1:20"],
      harp: [
        [0, 1, "-3''"],
        [1, 1, "+6o"],
        [2, 1, "-7o"],
      ],
    },
  ],
};
const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
  encodeGp(raw),
  new alphaTab.Settings(),
);
const [track] = score.tracks;
const [voice] = track.staves[0].bars[0].voices;
assert.equal(identifiedKey(track), 60);
assert.deepEqual(
  voice.beats.map((b) => harmonicaNotes(b, 60)[0]?.position?.code),
  ["-3''", "+6o", "-7o", undefined],
);
assert.equal(harmonicaNotes(voice.beats[1], 60)[0].given, true);
assert.equal(harmonicaNotes(voice.beats[1], 55)[0].given, false);
assert.equal(
  harmonicaNotes({ notes: [{ realValue: 67 }] }, 60)[0].alternatives[0].code,
  "+3",
);

const pitches = (...values) => ({
  notes: values.map((realValue) => ({ realValue })),
});
assert.deepEqual(
  harmonicaNotes(pitches(60, 64, 67), 60).map((n) => n.position.code),
  ["+1", "+2", "+3"],
);
assert.equal(positionConflict(harmonicaNotes(pitches(60, 62), 60)), true);

const tiedScore = {
  ...raw,
  harpDurations: true,
  bars: [
    { ms: 0, slots: ["", "", "1:82", "1:82~"], harp: [[2, 1, "+6o"]] },
    { ms: 2500, slots: ["1:82~", "1:82~", "", "1:82"] },
  ],
};
const tied = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
  encodeGp(tiedScore),
  new alphaTab.Settings(),
).tracks[0].staves[0];
assert.equal(tied.bars[1].voices[0].beats[0].notes[0].isTieDestination, true);
assert.equal(tied.bars[1].voices[0].beats[0].notes[0].tieOrigin?.realValue, 82);
assert.equal(
  harmonicaNotes(tied.bars[1].voices[0].beats[0], 60)[0].position.code,
  "+6o",
);
assert.equal(tied.bars[1].voices[0].beats[3].notes[0].isTieDestination, false);

const older = {
  ...raw,
  bars: [
    { ms: 0, slots: ["", "", "", "1:67"] },
    { ms: 2000, slots: ["", "", "", "1:67"] },
  ],
};
const wave = [...Array(3).fill(0), 0.75, 0.7, 0.65, 0.02, 0.7];
const estimated = estimateHarmonicaTiming(older, wave, 4000);
assert.deepEqual(estimated.bars[1].slots, ["1:67~", "1:67~", "", "1:67"]);
assert.equal(estimated.harpEstimated, true);
assert.equal(
  estimateHarmonicaTiming({ ...older, harpDurations: true }, wave, 4000)
    .harpEstimated,
  undefined,
);
assert.equal(older.bars[1].slots[0], "");

assert.equal(harmonicaSymbol(harmonicaNotes(pitches(60, 64, 67), 60)), "123");
assert.equal(harmonicaSymbol(harmonicaNotes(pitches(62, 67, 71), 60)), "−123");
assert.equal(harmonicaSymbol(harmonicaNotes(voice.beats[0], 60)), "−3′′");
assert.equal(harmonicaSymbol(harmonicaNotes(voice.beats[1], 60)), "6o");
const secondBar = engraveHarmonicaBar(tied.bars[1], 60);
assert.deepEqual(
  secondBar.events.map(({ start, end, symbol, attack }) => [
    start,
    end,
    symbol,
    attack,
  ]),
  [
    [0, 1920, "6o", false],
    [1920, 2880, "", false],
    [2880, 3840, "6o", true],
  ],
);
assert.deepEqual(secondBar.beatLines, [1, 2, 3, 4]);

const poly = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
  encodeGp({
    ...raw,
    bars: [
      {
        ms: 0,
        slots: ["1:60", "1:60~ 2:64", "1:60~ 2:64~", ""],
      },
    ],
  }),
  new alphaTab.Settings(),
).tracks[0].staves[0];
assert.deepEqual(
  engraveHarmonicaBar(poly.bars[0], 60).events.map(({ symbol }) => symbol),
  ["1", "↪1·2", ""],
);
