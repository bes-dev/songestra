import { Techniques } from "./fx.js";
export function toModel(score) {
  const { AlphaTexImporter } = alphaTab.importer;
  const settings = new alphaTab.Settings();
  const text = (s) => s.replace(/["\\\r\n]/g, " ");
  const lines = [
    '\\title "' + text(score.title) + '"',
    '\\artist "' + text(score.artist) + '"',
    "\\tempo " + score.bpm,
    ".",
  ];
  const tracks = [score, ...(score.tracks || [])];
  const expected = tracks.map((part, index) => {
    const special = part.kind === "drums" || part.kind === "pitched";
    lines.push(
      '\\track "' + text(part.name || "Guitar") + '"',
      special ? "\\staff{score}" : "\\staff{score tabs}",
      "\\instrument " +
        (part.kind === "drums" ? "percussion" : (part.program ?? 25)),
      special ? "" : "\\tuning " + part.tuning.join(" "),
      special ? "" : "\\capo " + part.capo,
    );
    if (!index) lines.push("\\ts " + score.meter + " 4");
    const notes = [];
    part.bars.forEach((bar, i) => {
      const unit = bar.slots.length / score.meter;
      const triplet = unit % 3 === 0;
      const duration = triplet ? (unit * 8) / 3 : unit * 4;
      const beats = bar.slots.map((slot) => {
        const frets = slot.trim()
          ? slot
              .trim()
              .split(/\s+/)
              .map((pair) =>
                special
                  ? pair.split(":")[1]
                  : pair.split(":").reverse().join("."),
              )
          : [];
        notes.push(frets.slice().sort().join(" "));
        if (part.kind === "pitched")
          frets.forEach((v, i) => (frets[i] = Techniques.pitch(+v)));
        return (
          (frets.length > 1 || (part.kind === "drums" && frets.length)
            ? "(" + frets.join(" ") + ")"
            : frets[0] || "r") +
          "." +
          duration +
          (triplet ? "{tu 3}" : "")
        );
      });
      lines.push((i ? "| " : "") + beats.join(" "));
    });
    return notes;
  });
  score.bars.forEach((b, i) => lines.push("\\sync (" + i + " 0 " + b.ms + ")"));
  const importer = new AlphaTexImporter();
  importer.initFromString(lines.join("\n"), settings);
  const parsed = importer.readScore();
  tracks.forEach((part, ti) =>
    part.bars.forEach((bar, bi) => {
      const beats = parsed.tracks[ti].staves[0].bars[bi].voices[0].beats;
      if (bar.chord || bar.uncertain) {
        const chord = new alphaTab.model.Chord();
        chord.name = (bar.chord || "") + (bar.uncertain ? " ?" : "");
        chord.showDiagram = chord.showFingering = false;
        chord.showName = true;
        const id = "h" + ti + "-" + bi;
        parsed.tracks[ti].staves[0].addChord(id, chord);
        beats[0].chordId = id;
      }
      for (const [j, lane, code] of bar.fx || []) {
        const beat = beats[j];
        const pitch = Number(
          bar.slots[j]
            .split(/\s+/)
            .find((s) => s.startsWith(lane + ":"))
            ?.split(":")[1],
        );
        const target =
          lane === 0
            ? beat
            : beat.notes.find((n) =>
                part.kind === "drums" || part.kind === "pitched"
                  ? n.realValue === pitch
                  : n.string === part.tuning.length + 1 - lane,
              );
        Techniques.set(target, code);
      }
    }),
  );
  return { parsed, expected, tracks, settings };
}
export function encodeGp(score) {
  const { parsed, expected, tracks, settings } = toModel(score);
  const { ScoreLoader } = alphaTab.importer;
  const data = new alphaTab.exporter.Gp7Exporter().export(parsed, settings);
  const back = ScoreLoader.loadScoreFromBytes(data, settings);
  const found = back.tracks.map((t, ti) =>
    t.staves[0].bars.flatMap((b) =>
      b.voices[0].beats.map((beat) =>
        beat.notes
          .map((n) =>
            ["drums", "pitched"].includes(tracks[ti].kind)
              ? String(n.realValue)
              : n.fret + "." + (t.staves[0].tuning.length + 1 - n.string),
          )
          .sort()
          .join(" "),
      ),
    ),
  );
  if (
    back.masterBars.length !== score.bars.length ||
    JSON.stringify(found) !== JSON.stringify(expected)
  )
    throw Error("Export verification failed");
  return data;
}
