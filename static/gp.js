import { Techniques } from "./fx.js";
function slotNotes(slot) {
  return slot
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const [lane, value] = token.split(":");
      return {
        lane: Number(lane),
        value: value.replace(/~$/, ""),
        tie: value.endsWith("~"),
      };
    });
}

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
        const frets = slotNotes(slot).map(({ lane, value }) =>
          special ? value : value + "." + lane,
        );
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
  // The text importer supplies a default string tuning even for a staff marked score-only.
  // Pitched MIDI notes need an untuned staff so selecting it does not offer fretboard UI.
  tracks.forEach((part, index) => {
    if (part.kind === "pitched") {
      const staff = parsed.tracks[index].staves[0];
      staff.stringTuning.tunings = [];
      staff.stringTuning.name = "";
      staff.showTablature = false;
    }
  });
  tracks.forEach((part, ti) => {
    let last = new Map();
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
      const slots = bar.slots.map(slotNotes);
      const pitchOf = (slot, lane) =>
        Number(slots[slot].find((n) => n.lane === lane)?.value);
      if (part.kind === "pitched" && part.program === 22) {
        const markers = [];
        if (part.harpKey) markers.push("HarpKey=" + part.harpKey);
        if (part.harpEstimated) markers.push("HarpTiming=estimated");
        if (bi === 0 && markers.length) beats[0].text = markers.join(" ");
        slots.forEach((slot, j) => {
          const next = new Map();
          for (const { lane, value, tie } of slot) {
            const note = beats[j].notes.find(
              (n) => n.realValue === Number(value),
            );
            const origin = last.get(lane);
            if (tie && origin?.realValue === note.realValue) {
              note.isTieDestination = true;
              note.tieOrigin = origin;
              origin.tieDestination = note;
            }
            next.set(lane, note);
          }
          last = next;
        });
        for (const [slot, lane, code] of bar.harp || []) {
          const beat = beats[slot];
          beat.text = [beat.text, "Harp" + pitchOf(slot, lane) + "=" + code]
            .filter(Boolean)
            .join(" ");
        }
      }
      for (const [j, lane, code] of bar.fx || []) {
        const beat = beats[j];
        const pitch = pitchOf(j, lane);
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
    });
  });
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
