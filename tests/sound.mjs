import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const a = (globalThis.alphaTab = require("../static/alphatab/alphaTab.min.js"));
const { encodeGp } = await import("../static/gp.js");
const soundFont = new Uint8Array(
  readFileSync("static/alphatab/soundfont/sonivox.sf3"),
);
const songs = [
  new Uint8Array(readFileSync("static/demo/amber.gp")),
  encodeGp(require("../static/demo/techniques.json")),
];
for (const bytes of songs) {
  const settings = new a.Settings();
  const score = a.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  const file = new a.midi.MidiFile();
  const generator = new a.midi.MidiFileGenerator(
    score,
    settings,
    new a.midi.AlphaSynthMidiFileHandler(file),
  );
  generator.generate();
  for (const sampleRate of [16000, 24000, 32000, 44100, 48000, 96000]) {
    const opts = new a.synth.AudioExportOptions();
    opts.sampleRate = sampleRate;
    opts.soundFonts = [soundFont];
    const render = a.synth.AlphaSynth.prototype.exportAudio.call(
      {},
      opts,
      file,
      [],
      new Map(),
    );
    let max = 0,
      energy = 0;
    for (let i = 0; i < 8; i++) {
      const { samples } = render.render(500);
      for (const n of samples) {
        max = Math.max(max, Math.abs(n));
        energy += n * n;
      }
    }
    assert.ok(
      Number.isFinite(max) && max < 8 && energy > 0.001 * sampleRate,
      score.title +
        " at " +
        sampleRate +
        " Hz: peak " +
        max +
        " energy " +
        energy,
    );
    console.log(score.title, sampleRate, max.toFixed(3));
  }
}
