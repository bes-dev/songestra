import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const a = (globalThis.alphaTab = require("../static/alphatab/alphaTab.min.js"));

const { addDrums, setDrums } = await import("../static/editor/drums.js");
const settings = new a.Settings();
const parse = (b) => a.importer.ScoreLoader.loadScoreFromBytes(b, settings);
const s = parse(
  new Uint8Array(require("fs").readFileSync("static/demo/amber.gp")),
);
addDrums(s);
const next = a.model.JsonConverter.jsObjectToScore(
  a.model.JsonConverter.scoreToJsObject(s),
  settings,
);
const t = next.tracks.at(-1),
  beat = t.staves[0].bars[0].voices[0].beats[0];
setDrums(t, beat, new Set([36, 42]));
const fixed = a.model.JsonConverter.jsObjectToScore(
  a.model.JsonConverter.scoreToJsObject(next),
  settings,
);
const back = parse(new a.exporter.Gp7Exporter().export(fixed, settings));
assert.deepEqual(
  back.tracks
    .at(-1)
    .staves[0].bars[0].voices[0].beats[0].notes.map((n) => n.realValue)
    .sort(),
  [36, 42],
);
