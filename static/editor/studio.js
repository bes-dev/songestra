import {
  $,
  node,
  dialog,
  notice,
  action,
  modal,
  content,
  field,
} from "../ui.js";
import { saveBlob } from "../io.js";
import { Techniques } from "../fx.js";
import { setupTechniques } from "./techniques.js";
import { createDocument } from "./document.js";
import { createEditor } from "./editor.js";
import { createCursor } from "./cursor.js";
import { setupMixer } from "./mixer.js";
import { setupShortcuts } from "./shortcuts.js";
import { parseAsciiTab } from "./asciitab.js";
import { library } from "./library.js";
import { isFretted, noteName } from "./model.js";
import { retune } from "./retune.js";
import { TUNINGS } from "./tunings.js";

import { notationSettings, configureNotation } from "../notation.js";
const settings = notationSettings();
let preferredNotation = "tab";
settings.core.enableLazyLoading = false;
settings.player.playerMode = alphaTab.PlayerMode.EnabledAutomatic;
settings.player.outputMode = alphaTab.PlayerOutputMode.WebAudioAudioWorklets;
// The fallback ScriptProcessor needs two stereo blocks per callback, even on a low-rate device.
settings.player.bufferTimeInMilliseconds =
  window.AudioWorkletNode && isSecureContext ? 650 : 2100;
settings.player.positionUpdateIntervalInMilliseconds = 25;
settings.player.scrollMode = alphaTab.ScrollMode.Off;
settings.player.enableAnimatedBeatCursor = false;
settings.player.enableElementHighlighting = false;

settings.player.soundFont = "/alphatab/soundfont/sonivox.sf3";
settings.player.scrollElement = $("viewport");
const api = new alphaTab.AlphaTabApi($("notation"), settings);
const doc = createDocument(api.settings);
const pointer = createCursor(api, doc, $("notation"), $("caret"));
setupTechniques(doc, pointer, api);
const editor = createEditor(doc, pointer, api.settings);
const render = () => {
  api.player?.resetChannelStates();
  api.renderScore(doc.score, mixer.tracks());
};
// Apply the appropriate profile before the mixer renders the new part.
pointer.moved.on(() =>
  configureNotation(api, $("display"), pointer.staff(), preferredNotation),
);
const mixer = setupMixer(
  { api, doc, cursor: pointer, render },
  $("tracks"),
  $("addTrack"),
  $("removeTrack"),
);
const bytes = () =>
  new alphaTab.exporter.Gp7Exporter().export(doc.score, api.settings);
let committing = Promise.resolve();
let id,
  loading = false,
  dirty = false,
  delay;
const label = () => doc.score.title || "Untitled";
async function store() {
  if (!dirty || !id) return committing;
  try {
    const key = id,
      data = bytes();
    dirty = false;
    const title = label(),
      artist = doc.score.artist,
      barCount = doc.score.masterBars.length,
      tracks = doc.score.tracks.length;
    $("saveState").textContent = "Saving…";
    committing = committing
      .then(() =>
        library.put(key, { title, artist, barCount, tracks, bytes: data }),
      )
      .then(() => {
        if (key === id) $("saveState").textContent = "Saved locally";
      })
      .catch((e) => {
        if (id === key) dirty = true;
        notice("Could not save your draft. " + e.message);
      });
    await committing;
  } catch (e) {
    dirty = true;
    notice("Could not save your draft. " + e.message);
  }
}
function edited() {
  if (loading) return;
  dirty = true;
  clearTimeout(delay);
  delay = setTimeout(store, 450);
}
window.addEventListener("pagehide", store);
function load(data, key, initial = {}) {
  try {
    let next;
    try {
      next = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
        new Uint8Array(data),
        api.settings,
      );
    } catch (e) {
      const tex = parseAsciiTab(new TextDecoder().decode(data));
      if (!tex) throw e;
      const importer = new alphaTab.importer.AlphaTexImporter();
      importer.initFromString(tex, api.settings);
      next = importer.readScore();
    }
    if (!next.tracks.length || !next.masterBars.length)
      throw Error("The score is empty.");
    store();
    loading = true;
    api.stop();
    api.playbackRange = null;
    mixer.reset();
    preferredNotation = initial.notation ?? "tab";
    doc.load(next);
    pointer.set({
      track: initial.track || 0,
      bar: initial.bar || 0,
      beat: initial.beat || 0,
      string: 1,
    });
    id = key || crypto.randomUUID();
    $("viewport").scrollTop = 0;
    notice();
    loading = false;
    $("saveState").textContent = "";
    if (!key) {
      dirty = true;
      store();
    }
    return id;
  } catch (e) {
    loading = false;
    notice("Could not open tabs. " + e.message);
  }
}
function refresh() {
  const staff = pointer.staff();
  const tuning = Object.entries(TUNINGS).find(
    ([, v]) => v.join() === staff.tuning.join(),
  )?.[0];
  $("tuneName").textContent = staff.isPercussion
    ? "Drum kit"
    : !isFretted(staff)
      ? "Pitched"
      : tuning || "Custom tuning";
  $("techniques").textContent = staff.isPercussion
    ? "Hits & techniques"
    : "Techniques";

  $("tune").disabled = !isFretted(staff);
  $("position").textContent =
    "Bar " +
    (pointer.position.bar + 1) +
    " of " +
    doc.score.masterBars.length +
    "   ·   Beat " +
    (pointer.position.beat + 1) +
    "   ·   " +
    (isFretted(staff)
      ? "String " +
        (staff.tuning.length - pointer.position.string + 1) +
        "   ·   " +
        staff.tuning
          .slice()
          .reverse()
          .map((v) => noteName(v))
          .join("  ")
      : "Notation");
  const effects = [
    ...Techniques.read(pointer.beat(), "beat").filter((id) => id !== "f"),
    ...Techniques.read(pointer.note(), "note"),
  ];
  if (effects.length)
    $("position").textContent +=
      " · " + effects.map((id) => Techniques.lookup.get(id).label).join(" · ");
}
doc.changed.on((s) => {
  $("song").textContent = label();
  $("details").textContent = [
    s.artist,
    s.tempo + " BPM",
    s.tracks.length + (s.tracks.length === 1 ? " track" : " tracks"),
    s.masterBars.length + (s.masterBars.length === 1 ? " bar" : " bars"),
  ]
    .filter(Boolean)
    .join("   ·   ");
  refresh();
  render();
  edited();
});
pointer.moved.on(refresh);
$("tracks").addEventListener("input", edited);
$("tracks").addEventListener("click", (e) => {
  if (e.target.matches("button:not(.name)")) edited();
});
$("rename").onclick = () =>
  $("tracks").querySelector(".active .name")?.ondblclick();
$("songInfo").onclick = () => {
  dialog("Song settings");
  const title = field("Title", label()),
    artist = field("Artist", doc.score.artist || ""),
    tempo = field("Tempo (BPM)", doc.score.tempo, "number");
  tempo.min = 20;
  tempo.max = 320;
  tempo.required = true;
  action("Apply", "check", () => {
    if (!tempo.reportValidity()) return;
    doc.edit((s) => {
      s.title = title.value.trim() || "Untitled";
      s.artist = artist.value;
      if (s.tempo !== +tempo.value) {
        const m = s.masterBars[0];
        m.tempoAutomations = m.tempoAutomations.filter(
          (a) => a.ratioPosition > 0,
        );
        m.tempoAutomations.unshift(
          alphaTab.model.Automation.buildTempoAutomation(
            false,
            0,
            +tempo.value,
            2,
          ),
        );
      }
    });
    modal.close();
  });
  action("Restart audio", "volume-2", () => {
    modal.close();
    studioApi.restartSound();
  });
  title.select();
};
$("tune").onclick = () => {
  api.pause();
  tune(doc.score, pointer.position.track, (copy) => doc.replace(copy));
};
function tune(source, index, commit) {
  const track = source.tracks[index],
    staff = track.staves[0];
  dialog("Tune " + track.name);
  const preset = node("select");
  preset.setAttribute("aria-label", "Tuning preset");
  preset.add(new Option("Custom tuning", ""));
  for (const name of Object.keys(TUNINGS)) preset.add(new Option(name, name));
  content.append(
    preset,
    node(
      "small",
      "Choose an open pitch for each string, starting with the top line of the tab.",
    ),
  );
  const rows = node("div", "", "strings");
  content.append(rows);
  let target = Array.from(staff.tuning);
  const transpose = field("Transpose (semitones)", 0, "number"),
    capo = field("Capo", staff.capo || 0, "number");
  transpose.min = -24;
  transpose.max = 24;
  capo.min = 0;
  capo.max = 24;
  transpose.required = capo.required = true;
  const info = node("p");
  content.append(info);
  const count = (s) =>
    s.bars.reduce(
      (sum, b) =>
        sum +
        b.voices.reduce(
          (a, v) => a + v.beats.reduce((n, t) => n + t.notes.length, 0),
          0,
        ),
      0,
    );
  function preview() {
    if (!transpose.checkValidity() || !capo.checkValidity()) return null;
    const copy = alphaTab.model.JsonConverter.jsObjectToScore(
      alphaTab.model.JsonConverter.scoreToJsObject(source),
      api.settings,
    );
    let shifted = 0,
      lost = 0;
    for (const part of copy.tracks[index].staves.filter(isFretted)) {
      const before = count(part);
      shifted += retune(part, target, +transpose.value);
      part.capo = +capo.value;
      lost += before - count(part);
    }
    info.textContent =
      shifted || lost
        ? "Octave shifts: " +
          shifted +
          ". Notes removed from chords: " +
          lost +
          "."
        : "All notes fit the selected tuning. Capo changes the sounding pitch.";
    return copy;
  }
  function rebuild() {
    preset.value =
      Object.keys(TUNINGS).find((n) => TUNINGS[n].join() === target.join()) ||
      "";
    rows.replaceChildren();
    target.forEach((v, i) => {
      const row = node("label", "String " + (i + 1)),
        pitch = node("select");
      for (let n = 12; n <= 95; n++) pitch.add(new Option(noteName(n), n));
      pitch.value = v;
      pitch.onchange = () => {
        target[i] = +pitch.value;
        preset.value = "";
        preview();
      };
      row.append(pitch);
      rows.append(row);
    });
    preview();
  }
  preset.onchange = () => {
    if (preset.value) {
      target = [...TUNINGS[preset.value]];
      rebuild();
    }
  };
  transpose.oninput = capo.oninput = preview;
  rebuild();
  action("Apply to this track", "check", () => {
    if (!transpose.reportValidity() || !capo.reportValidity()) return;
    const copy = preview();
    if (copy) {
      commit(copy);
      modal.close();
    }
  });
}
$("toggleEdit").onclick = () => {
  $("editStrip").hidden = !$("editStrip").hidden;
  $("toggleEdit").setAttribute("aria-pressed", !$("editStrip").hidden);
};
function update() {
  api.updateSettings();
  api.render();
}
$("display").onchange = () => {
  preferredNotation = $("display").value;
  configureNotation(api, $("display"), pointer.staff(), preferredNotation);
  api.render();
};
for (const [id, delta] of [
  ["smaller", -0.1],
  ["larger", 0.1],
])
  $(id).onclick = () => {
    api.settings.display.scale = Math.max(
      0.5,
      Math.min(2, api.settings.display.scale + delta),
    );
    update();
  };
setupShortcuts(
  [
    ...editor.commands,
    { code: "Space", run: () => $("tabPlay").click() },
    {
      code: "KeyS",
      mod: true,
      run: () =>
        saveBlob(new Blob([bytes()]), label(), "gp").catch((e) =>
          notice(e.message),
        ),
    },
  ],
  $("editTools"),
  editor.typeDigit,
);
export const studioApi = {
  load,
  api,
  doc,
  store,
  pointer,
  bytes,
  get id() {
    return id;
  },
  forget(key) {
    if (id === key) {
      clearTimeout(delay);
      dirty = false;
      id = null;
    }
  },
};
import { arrangeTabs } from "./parts.js";

function arrange() {
  const source = doc.score;
  const index = pointer.position.track;
  const list = source.tracks;
  const selected = list[index];
  if (!selected) return;
  api.pause();
  dialog("Merge / split");
  const heading = node("strong", selected.name || "Guitar");
  const mode = node("select");
  mode.setAttribute("aria-label", "Track operation");
  if (list.length > 1)
    mode.add(new Option("Merge with another track", "merge"));
  mode.add(new Option("Split by string", "strings"));
  mode.add(new Option("Split by pitch", "pitch"));
  content.append(heading, mode);
  const fixed = content.childElementCount;
  function options() {
    while (content.childElementCount > fixed) content.lastChild.remove();
    const choice = node("select");
    const merging = mode.value === "merge";
    if (merging) {
      choice.setAttribute("aria-label", "Track to merge");
      list.forEach((track, i) => {
        if (i !== index)
          choice.add(new Option(i + 1 + " · " + (track.name || "Guitar"), i));
      });
      content.append(
        node(
          "p",
          "Keep the selected instrument and combine notes at matching positions. Both tracks need the same tuning and capo. The tab editor also requires matching beat durations.",
        ),
      );
    } else if (mode.value === "strings") {
      choice.setAttribute("aria-label", "String boundary");
      const size = pointer.staff().tuning.length;
      const range = (a, b) => (a === b ? String(a) : a + "–" + b);
      for (let n = 1; n < size; n++)
        choice.add(
          new Option("Strings " + range(1, n) + " / " + range(n + 1, size), n),
        );
      choice.value = Math.ceil(size / 2);
      content.append(
        node(
          "p",
          "String 1 is the highest string. Assign each note to a track by the string it is played on.",
        ),
      );
    } else {
      choice.setAttribute("aria-label", "First pitch of upper part");
      for (let n = 24; n < 96; n++)
        choice.add(new Option(noteName(n) + " and higher", n));
      choice.value = "55";
      content.append(
        node(
          "p",
          "Notes at or above the selected pitch go to the upper track. The boundary uses pitches before capo.",
        ),
      );
    }
    content.append(choice);
    const first = field(
      merging ? "Track name" : "Upper part",
      merging ? "Fingerstyle" : "Treble",
    );
    const second = merging ? null : field("Lower part", "Bass");
    const info = node("p");
    info.setAttribute("role", "status");
    content.append(info);
    const apply = action(
      merging ? "Merge tracks" : "Split track",
      "check",
      () => {
        try {
          const next = build();
          mixer.reset();
          doc.replace(next.score);
          pointer.set({ track: next.selected });
          modal.close();
          notice(merging ? "Tracks merged." : "Track split into two parts.");
        } catch (e) {
          info.textContent = e.message;
        }
      },
    );
    function build() {
      const name = first.value.trim(),
        low = second?.value.trim();
      if (!name || (!merging && !low) || name.length > 40 || low?.length > 40)
        throw Error("Use track names between 1 and 40 characters.");
      const rule = merging
        ? { merge: +choice.value, name }
        : { by: mode.value, cut: +choice.value, high: name, low };
      return arrangeTabs(source, index, rule, api.settings);
    }
    function preview() {
      try {
        const result = build();
        const output = result.score.tracks;
        const count = (t) =>
          t.staves[0].bars.reduce(
            (sum, b) =>
              sum +
              b.voices.reduce(
                (a, v) =>
                  a + v.beats.reduce((k, beat) => k + beat.notes.length, 0),
                0,
              ),
            0,
          );
        const counts = output
          .slice(result.selected, result.selected + (merging ? 1 : 2))
          .map(count);
        info.textContent =
          counts.join(" + ") + " notes · " + "Undo with Cmd/Ctrl + Z.";
        apply.disabled = false;
      } catch (e) {
        apply.disabled = true;
        info.textContent = e.message;
      }
    }
    choice.onchange = preview;
    first.oninput = preview;
    if (second) second.oninput = preview;
    preview();
  }
  mode.onchange = options;
  options();
}
$("arrangeTabs").onclick = arrange;
