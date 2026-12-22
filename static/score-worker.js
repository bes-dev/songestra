// The importer resets alphaTab's model IDs. Keep this conversion away from the editor.
self.importScripts("/alphatab/alphaTab.min.js");
self.onmessage = ({ data }) => {
  try {
    const settings = new alphaTab.Settings();
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
      new Uint8Array(data),
      settings,
    );
    if (!score.masterBars.length) throw Error("Empty score");
    const text = new alphaTab.exporter.AlphaTexExporter().exportToString(
      score,
      settings,
    );
    self.postMessage({ text });
  } catch {
    self.postMessage({
      error: "Unsupported score. Try MusicXML or PDF instead.",
    });
  }
};
