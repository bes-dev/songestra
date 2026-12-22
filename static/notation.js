// Both workspaces use the same engraving and fonts. Playback is owned by the caller.
export function notationSettings() {
  const settings = new alphaTab.Settings();
  const { Color, FontWeight } = alphaTab.model;
  const { display, core, notation } = settings;
  core.fontDirectory = "/alphatab/font/";
  core.scriptFile = location.origin + "/alphatab/alphaTab.min.js";
  core.includeNoteBounds = true;
  display.padding = [26, 24, 26, 32];
  display.scale = 1.08;
  display.staveProfile = alphaTab.StaveProfile.Tab;
  display.systemPaddingTop = 15;
  display.systemPaddingBottom = 17;
  const r = display.resources;
  r.mainGlyphColor = new Color(23, 36, 58);
  r.secondaryGlyphColor = new Color(72, 88, 111);
  r.barSeparatorColor = new Color(107, 121, 141);
  r.staffLineColor = new Color(155, 167, 184);
  r.barNumberColor = new Color(85, 101, 124);
  r.tablatureFont.family = "Manrope";
  r.tablatureFont.size = 14;
  r.tablatureFont.weight = FontWeight.Bold;
  for (const key of [
    "ScoreTitle",
    "ScoreArtist",
    "ScoreSubTitle",
    "ScoreAlbum",
    "ScoreMusic",
    "ScoreWords",
    "ScoreWordsAndMusic",
    "GuitarTuning",
    "ChordDiagrams",
  ])
    notation.elements.set(alphaTab.NotationElement[key], false);
  notation.rhythmMode = alphaTab.TabRhythmMode.Automatic;
  return settings;
}

// Also inlined into standalone lessons. Never change the underlying score.
export function configureNotation(api, select, staff, preferred) {
  const fretted =
    staff.isStringed && staff.showTablature && !staff.isPercussion;
  const mode =
    fretted && ["both", "notes", "tab"].includes(preferred)
      ? preferred
      : fretted
        ? "tab"
        : "notes";
  select.disabled = !fretted;
  select.value = mode;
  const { Tab, ScoreTab, Score } = alphaTab.StaveProfile;
  const profile = mode === "both" ? ScoreTab : mode === "notes" ? Score : Tab;
  if (api.settings.display.staveProfile === profile) return;
  api.settings.display.staveProfile = profile;
  api.updateSettings();
}
export function beatBox(matches) {
  if (!matches?.length) return;
  const beat = matches.at(-1),
    bar = beat.barBounds.visualBounds;
  let top = bar.y,
    bottom = top + bar.h;
  for (const match of matches) {
    const r = match.barBounds.visualBounds;
    top = Math.min(top, r.y);
    bottom = Math.max(bottom, r.y + r.h);
  }
  return { beat, bar: { x: bar.x, w: bar.w, y: top, h: bottom - top } };
}
