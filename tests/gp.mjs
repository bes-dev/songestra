import { createRequire } from "node:module";
import { encodeGp as encode } from "../static/gp.js";
const require = createRequire(import.meta.url);
const assert = require("node:assert/strict");
global.alphaTab = require("../static/alphatab/alphaTab.min.js");
const score = require("../static/demo/score.json");
for (const n of [8, 12, 16, 24]) {
  score.bars[0].slots = Array.from({ length: n }, (_, i) =>
    i % 2 ? "6:0 2:1" : "",
  );
  const data = encode(score);
  const s = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
    data,
    new alphaTab.Settings(),
  );
  assert.equal(s.masterBars.length, score.bars.length);
  const beats = s.tracks[0].staves[0].bars[0].voices[0].beats;
  assert.equal(beats.length, n);
  assert.equal(
    beats.reduce((sum, b) => sum + b.playbackDuration, 0),
    3840,
  );
}
score.tracks = [
  {
    name: "Bass",
    program: 33,
    tuning: ["G2", "D2", "A1", "E1"],
    capo: 0,
    bars: score.bars.map((b) => ({ ...b, slots: ["4:0", "", "", ""] })),
  },
];
const band = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
  encode(score),
  new alphaTab.Settings(),
);
assert.equal(band.tracks.length, 2);
assert.equal(band.tracks[1].playbackInfo.program, 33);
assert.equal(band.tracks[1].staves[0].tuning.length, 4);
