import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
globalThis.alphaTab = require("../static/alphatab/alphaTab.min.js");
const { retune } = await import("../static/editor/retune.js");
const { TUNINGS } = await import("../static/editor/tunings.js");
const settings = new alphaTab.Settings();
const parse = (data) =>
  alphaTab.importer.ScoreLoader.loadScoreFromBytes(
    new Uint8Array(data),
    settings,
  );
const score = parse(readFileSync("static/demo/amber.gp"));
const staff = (i) => score.tracks[i].staves[0];
const pitches = (s) =>
  s.bars.flatMap((b) =>
    b.voices.flatMap((v) =>
      v.beats.flatMap((t) =>
        t.notes.map((n) => s.tuning[s.tuning.length - n.string] + n.fret),
      ),
    ),
  );
const original = pitches(staff(0)),
  bass = pitches(staff(2));
assert.equal(retune(staff(0), TUNINGS["Drop D"]), 0);
assert.deepEqual(pitches(staff(0)), original);
assert.equal(retune(staff(0), [65, 59, 54, 49, 44, 37], 2), 0);
assert.deepEqual(
  pitches(staff(0)),
  original.map((p) => p + 2),
);
assert.deepEqual(pitches(staff(2)), bass);
const copy = alphaTab.model.JsonConverter.jsObjectToScore(
  alphaTab.model.JsonConverter.scoreToJsObject(score),
  settings,
);
const exported = parse(
  new alphaTab.exporter.Gp7Exporter().export(copy, settings),
);
assert.deepEqual(
  pitches(exported.tracks[0].staves[0]),
  original.map((p) => p + 2),
);
assert.deepEqual(pitches(exported.tracks[2].staves[0]), bass);
