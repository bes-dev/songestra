import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
globalThis.alphaTab = require("../static/alphatab/alphaTab.min.js");
const { propose, exercise } = await import("../static/ai/proposals.js");
const { createDocument } = await import("../static/editor/document.js");
const { encodeGp } = await import("../static/gp.js");
const settings = new alphaTab.Settings();
const parse = (bytes) =>
  alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
const score = parse(encodeGp(require("../static/demo/score.json")));
const doc = createDocument(settings);
doc.load(score);
const note = (s) => s.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
const string = 7 - note(score).string;
const fret = note(score).fret;
const edit = {
  track: 1,
  bar: 1,
  beat: 1,
  string,
  fret: fret + 1,
  fx: ["outUp"],
};
const edits = (...edits) => [{ name: "propose_edits", args: { edits } }];
const base = doc.score;
const result = propose(
  base,
  edits(edit, { ...edit, bar: 2 }),
  settings,
  new Set([2]),
);
assert.equal(note(base).fret, fret);
assert.equal(note(result.score).fret, fret + 1);
assert.equal(result.changes.length, 1);
assert(note(result.score).slideOutType);
doc.replace(result.score);
doc.undo();
assert.equal(note(doc.score).fret, fret);
doc.redo();
assert.equal(note(doc.score).fret, fret + 1);
for (const invalid of [
  { fret: 25 },
  { track: 88 },
  { bar: -1 },
  { beat: 1.5 },
  { string: "6" },
  { fx: ["invalid"] },
]) {
  assert.throws(() =>
    propose(base, edits(edit, { ...edit, ...invalid }), settings),
  );
  assert.equal(note(base).fret, fret);
}
const arrange = (args) =>
  propose(
    base,
    [{ name: "arrange_track", args: { track: 1, ...args } }],
    settings,
  ).score;
const duplicate = arrange({ operation: "duplicate", name: "Doubled" });
const roundtrip = parse(
  new alphaTab.exporter.Gp7Exporter().export(duplicate, settings),
);
assert.equal(roundtrip.tracks.length, base.tracks.length + 1);
assert.equal(roundtrip.tracks[1].name, "Doubled");
assert.equal(
  roundtrip.tracks[1].staves[0].bars[0].voices[0].beats[0].notes[0].fret,
  fret,
);
assert.throws(() => arrange({ operation: "merge", other: 1 }));
assert.equal(
  arrange({
    operation: "retune",
    tuning: [64, 59, 55, 50, 45, 38],
  }).tracks[0].staves[0].tuning.at(-1),
  38,
);
assert.equal(exercise(base, { first: 2, speed: 0.7 }).last, 2);
assert.throws(() => exercise(base, { first: 3, last: 2 }));
assert.throws(() => exercise(base, { speed: 100 }));
const rhythm = (count) => ({
  name: "replace_bar",
  args: {
    track: 2,
    bar: 1,
    beats: Array.from({ length: count }, () => ({
      duration: 4,
      notes: [{ string: 2, fret: 4 }],
    })),
  },
});
const add = {
  name: "arrange_track",
  args: { track: 1, operation: "add", name: "Countermelody" },
};
const arranged = propose(base, [add, rhythm(4)], settings).score;
const written = parse(
  new alphaTab.exporter.Gp7Exporter().export(arranged, settings),
);
assert.equal(written.tracks[1].staves[0].bars[0].voices[0].beats.length, 4);
assert.equal(
  written.tracks[1].staves[0].bars[0].voices[0].beats[0].notes[0].fret,
  4,
);
assert.throws(
  () => propose(base, [add, rhythm(3)], settings),
  /time signature/,
);
const { scopeEdits } = await import("../static/ai/proposals.js");
scopeEdits(edits(edit), [{ first: 1, last: 1, track: 1 }]);
assert.throws(() =>
  scopeEdits(edits({ ...edit, bar: 2 }), [{ first: 1, last: 1, track: 1 }]),
);
assert.throws(() => scopeEdits([add], [{ first: 1, last: 1, track: 1 }]));
