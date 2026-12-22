import { countBefore } from "../count-in.js";
import { configureNotation, beatBox } from "../notation.js";
import { atTime, atTick, scoreClock } from "../timeline.js";
export function midiBytes(score, settings, track) {
  const { MidiFile, AlphaSynthMidiFileHandler, MidiFileGenerator } =
    alphaTab.midi;
  const { JsonConverter } = alphaTab.model;
  const raw = JsonConverter.scoreToJsObject(score);
  const source = JsonConverter.jsObjectToScore(raw, settings);
  if (track !== undefined) {
    if (!source.tracks[track]) throw Error("Select an existing part.");
    source.tracks = [source.tracks[track]];
    source.tracks[0].index = 0;
  }
  const file = new MidiFile();
  file.format = 1;
  new MidiFileGenerator(
    source,
    settings,
    new AlphaSynthMidiFileHandler(file, true),
  ).generate();
  return file.toBinary();
}
export function binary64(bytes) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 24576)
    result += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)));
  return result;
}
const encode = (x) => JSON.stringify(x).replaceAll("<", "\\u003c");
async function asset(url) {
  const r = await fetch(url);
  if (!r.ok) throw Error("Missing export asset " + url);
  return r;
}
export async function lessonPage(bytes, track, times, media, notation = "tab") {
  const [template, code, js, font, sf, ...notices] = await Promise.all(
    [
      "/share/lesson.html",
      "/share/lesson.js",
      "/alphatab/alphaTab.min.js",
      "/alphatab/font/Bravura.woff2",
      "/alphatab/soundfont/sonivox.sf3",
      "/alphatab/LICENSE",
      "/alphatab/font/Bravura-OFL.txt",
      "/alphatab/soundfont/LICENSE",
    ].map(asset),
  );
  const pack = async (r) => binary64(new Uint8Array(await r.arrayBuffer()));
  const payload = {
    js: await pack(js),
    font: await pack(font),
    sf: await pack(sf),
    credits:
      "Songestra · Offline player. alphaTab 1.9.0 with VoiceLowPass cutoff clamped to 0.49. Source: https://github.com/CoderLine/alphaTab/tree/v1.9.0\n" +
      (await Promise.all(notices.map((r) => r.text()))).join("\n"),
  };
  const script = [
    atTime,
    atTick,
    scoreClock,
    countBefore,
    configureNotation,
    beatBox,
    await code.text(),
  ].join("\n");
  const page = (await template.text())
    .replace("__DATA__", () =>
      encode({ gp: binary64(new Uint8Array(bytes)), track, times, notation }),
    )
    .replace("__ASSETS__", () => encode(payload))
    .replace("__SCRIPT__", () => script);

  return assemble(page, media);
}
async function assemble(page, media) {
  const [head, end] = page.split("__VIDEO__");
  if (!media) return new Blob([head, end], { type: "text/html" });
  if (media === true) return new Blob([page], { type: "text/html" });
  const response = await asset(media),
    blob = await response.blob(),
    parts = [head];
  for (let i = 0; i < blob.size; i += 3 * 1024 * 1024)
    parts.push(
      binary64(
        new Uint8Array(await blob.slice(i, i + 3 * 1024 * 1024).arrayBuffer()),
      ),
    );
  return new Blob([...parts, end], { type: "text/html" });
}
