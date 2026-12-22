import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  referenceFor,
  leadInMs,
  barForMoment,
  momentBar,
  takePayload,
} from "../static/reference.js";
const require = createRequire(import.meta.url);
const a = (globalThis.alphaTab = require("../static/alphatab/alphaTab.min.js"));
const file = new Uint8Array(readFileSync("static/demo/amber.gp"));
const score = a.importer.ScoreLoader.loadScoreFromBytes(file, new a.Settings());
const ref = referenceFor(score, {
  trackIndex: 2,
  first: 2,
  last: 3,
  speed: 0.75,
  countIn: true,
  backing: "silent",
  click: true,
});
assert.equal(ref.track, "Bass");
assert.deepEqual(
  ref.bars.map((b) => b.number),
  [2, 3],
);
assert.equal(leadInMs(ref), 4000);
assert.equal(ref.bars[0].voices[0][0].notes[0].string, 3);
ref.timeline = [
  [4000, 2],
  [8000, 3],
];
assert.equal(barForMoment(ref, 8200), 3);
assert.equal(momentBar(ref, { bar: 2, ms: 8200 }), 2);
assert.equal(momentBar(ref, { bar: 100, ms: 8200 }), 3);
ref.title = "Étude 🎵";
const { body, headers } = takePayload(new Blob(["video"]), ref, file);
const offset = +headers["x-reference-bytes"];
assert.deepEqual(
  JSON.parse(await body.slice(0, offset).text()).title,
  ref.title,
);
assert.equal(await body.slice(offset + file.length).text(), "video");
