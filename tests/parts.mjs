import { createRequire } from "node:module";
import { encodeGp as encode } from "../static/gp.js";
import assert from "node:assert/strict";
import { arrangeTabs } from "../static/editor/parts.js";
const require = createRequire(import.meta.url);
globalThis.alphaTab = require("../static/alphatab/alphaTab.min.js");
const settings = new alphaTab.Settings();
const parse = (b) =>
  alphaTab.importer.ScoreLoader.loadScoreFromBytes(b, settings);
const source = require("../static/demo/score.json");
const merge = { merge: 1, name: "Fingerstyle" };
const signature = (s) =>
  s.tracks
    .flatMap((t) =>
      t.staves[0].bars.flatMap((b, i) =>
        b.voices[0].beats.flatMap((beat, j) =>
          beat.notes.map((n) => [i, j, n.string, n.fret].join("/")),
        ),
      ),
    )
    .sort();
const base = parse(encode(source));
const expected = signature(base);
const normal = (s) =>
  alphaTab.model.JsonConverter.jsObjectToScore(
    alphaTab.model.JsonConverter.scoreToJsObject(s),
    settings,
  );
const roundtrip = (s) =>
  parse(new alphaTab.exporter.Gp7Exporter().export(normal(s), settings));
for (const rule of [
  { by: "strings", cut: 3 },
  { by: "pitch", cut: 55 },
]) {
  const split = { ...rule, high: "Treble", low: "Bass" };
  const study = roundtrip(arrangeTabs(base, 0, split, settings).score);
  assert.equal(study.tracks.length, 2);
  assert.deepEqual(signature(study), expected);
  assert.deepEqual(
    signature(roundtrip(arrangeTabs(study, 0, merge, settings).score)),
    expected,
  );
}
assert.throws(
  () => arrangeTabs(base, 0, { by: "strings", cut: 6 }, settings),
  /empty/,
);
const example = require("../static/demo/techniques.json");
const original = parse(encode({ ...example, tracks: [] }));
const split = arrangeTabs(
  original,
  0,
  { by: "strings", cut: 1, high: "Melody", low: "Backing" },
  settings,
).score;
const merged = roundtrip(arrangeTabs(normal(split), 0, merge, settings).score);
assert.deepEqual(signature(merged), signature(original));
assert.ok(
  merged.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].hasBend,
);
const duplicate = normal(base);
duplicate.tracks.push(normal(base).tracks[0]);
assert.throws(() => arrangeTabs(duplicate, 0, merge, settings), /string/);
