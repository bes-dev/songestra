import { createRequire } from "node:module";
import { Techniques } from "../static/fx.js";
import { encodeGp } from "../static/gp.js";
const require = createRequire(import.meta.url);
const assert = require("node:assert/strict");
global.alphaTab = require("../static/alphatab/alphaTab.min.js");
const song = {
  title: "FX",
  artist: "",
  meter: 4,
  bpm: 100,
  tuning: ["E4", "B3", "G3", "D3", "A2", "E2"],
  capo: 0,
  bars: [{ ms: 0, chord: "Am", slots: ["1:5 2:5", "1:7", "1:12", "1:4"] }],
};
function round(source = song) {
  const file = encodeGp(source);
  return alphaTab.importer.ScoreLoader.loadScoreFromBytes(
    file,
    new alphaTab.Settings(),
  );
}
for (const [id, g] of Techniques.lookup) {
  song.bars[0].fx = [[0, g.scope === "beat" ? 0 : 1, id]];
  const b = round().tracks[0].staves[0].bars[0].voices[0].beats[0];
  const n = b.notes.find((n) => n.string === 6);
  assert.ok(
    Techniques.read(g.scope === "beat" ? b : n, g.scope).includes(id),
    id,
  );
}
const back = round(require("../static/demo/techniques.json"));
assert.equal(back.tracks.length, 3);
assert.equal(back.tracks[2].staves[0].isPercussion, true);
assert.equal(
  back.tracks[2].staves[0].bars[0].voices[0].beats[2].notes.find(
    (n) => n.realValue === 38,
  ).accentuated,
  1,
);
song.tracks = [
  {
    name: "Piano",
    kind: "pitched",
    tuning: ["1", "2", "3", "4"],
    program: 0,
    capo: 0,
    bars: [
      {
        ms: 0,
        chord: "",
        slots: ["1:65 2:60", "1:62", "1:64", "1:68"],
        fx: [[1, 1, "short"]],
      },
    ],
  },
];
assert.equal(
  round().tracks[1].staves[0].bars[0].voices[0].beats[1].notes[0].isStaccato,
  true,
);
