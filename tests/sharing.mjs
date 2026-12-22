import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { midiBytes, lessonPage } from "../static/share/export.js";
const require = createRequire(import.meta.url);
globalThis.alphaTab = require("../static/alphatab/alphaTab.min.js");
const settings = new alphaTab.Settings();
const gp = await fs.readFile("static/demo/amber.gp");
const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(gp, settings);
assert.equal(score.tracks.length, 3);
function check(index) {
  const buff = Buffer.from(midiBytes(score, settings, index));
  assert.equal(buff.subarray(0, 4).toString(), "MThd");
  assert.equal(buff.readUInt16BE(8), 1);
  let pos = 14,
    tracks = 0;
  while (pos < buff.length) {
    assert.equal(buff.subarray(pos, pos + 4).toString(), "MTrk");
    pos += 8 + buff.readUInt32BE(pos + 4);
    tracks++;
  }
  assert.equal(pos, buff.length);
  assert.equal(tracks, buff.readUInt16BE(10));
  return tracks;
}
assert(check() > check(2));
assert.equal(score.tracks.length, 3);
assert.throws(() => check(5));
globalThis.fetch = async (url) =>
  new Response(await fs.readFile("static" + url));
for (const withVideo of [true, false]) {
  const times = Array.from({ length: 16 }, (_, i) => i * 3);
  const blob = await lessonPage(
    gp,
    0,
    withVideo ? times : [],
    withVideo ? "/demo/video.mp4" : false,
    withVideo ? "both" : "tab",
  );
  const html = await blob.text();
  assert(html.includes('id="display"'));
  assert(html.includes(withVideo ? '"notation":"both"' : '"notation":"tab"'));
  assert(html.startsWith("<!doctype html>"));
  assert(
    !html.includes("__VIDEO__") &&
      !html.includes("songestraDesktop") &&
      !html.includes("localhost") &&
      !html.includes("127.0.0.1"),
  );
  assert.equal(
    html.includes('id="movie" type="text/plain"></script>'),
    !withVideo,
  );
  await fs.mkdir("target/lessons", { recursive: true });
  await fs.writeFile(
    "target/lessons/" + (withVideo ? "video" : "tabs") + ".html",
    html,
  );
}
