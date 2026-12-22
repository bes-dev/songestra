import { editValue, modal, dialog, action, content, node } from "../ui.js";
import { restBar } from "./model.js";
import { TUNINGS, INSTRUMENTS } from "./tunings.js";

const { Track, AutomationType } = alphaTab.model;
const PERCUSSION_CHANNEL = 9;

function addTrack(score) {
  const track = new Track();
  track.name = `Guitar ${score.tracks.length + 1}`;
  track.ensureStaveCount(1);
  const used = new Set(
    score.tracks
      .flatMap((t) => [
        t.playbackInfo.primaryChannel,
        t.playbackInfo.secondaryChannel,
      ])
      .concat(PERCUSSION_CHANNEL),
  );
  const [primary, secondary] = [...Array(16).keys()].filter(
    (channel) => !used.has(channel),
  );
  Object.assign(track.playbackInfo, {
    program: INSTRUMENTS["Acoustic (steel)"],
    primaryChannel: primary ?? 0,
    secondaryChannel: secondary ?? primary ?? 0,
  });
  const staff = track.staves[0];
  staff.stringTuning.tunings = [...TUNINGS["Standard (EADGBE)"]];
  staff.bars = score.masterBars.map(() => restBar());
  score.tracks.push(track);
}

function setProgram(track, program) {
  track.playbackInfo.program = program;
  for (const staff of track.staves)
    for (const bar of staff.bars)
      for (const voice of bar.voices)
        for (const beat of voice.beats)
          beat.automations = beat.automations.filter(
            (a) => a.type !== AutomationType.Instrument,
          );
}

// Track list: which tracks are shown, which one is edited, and their playback settings.
export function setupMixer(
  { api, doc, cursor, render },
  list,
  addButton,
  removeButton,
) {
  const shown = new Set();
  const tracks = () =>
    [...new Set([...shown, cursor.position.track])]
      .filter((i) => i < doc.score.tracks.length)
      .sort((a, b) => a - b);
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  function applyPlayback() {
    for (const track of doc.score.tracks) {
      api.changeTrackVolume([track], track.playbackInfo.volume / 16);
      api.changeTrackMute([track], track.playbackInfo.isMute);
      api.changeTrackSolo([track], track.playbackInfo.isSolo);
    }
  }

  function row(track) {
    const info = track.playbackInfo;
    const flag = (text, title, field, apply) =>
      el("button", {
        textContent: text,
        title,
        className: info[field] ? "on" : "",
        onclick: (e) => {
          info[field] = !info[field];
          e.target.className = info[field] ? "on" : "";
          apply([track], info[field]);
        },
      });
    const name = el("button", {
      textContent: track.name || `Track ${track.index + 1}`,
      title: "Select track; double-click to rename",
      className: "name",
      onclick: () => cursor.set({ track: track.index, bar: 0, beat: 0 }),
      ondblclick: () =>
        editValue("Track name", track.name, (name) =>
          doc.edit(() => {
            track.name = name;
          }),
        ),
    });
    const show = el("input", {
      type: "checkbox",
      title: "Show alongside selected track",
      checked: shown.has(track.index),
      onchange: (e) => {
        shown[e.target.checked ? "add" : "delete"](track.index);
        render();
      },
    });
    const base = info.volume;
    const volume = el("input", {
      type: "range",
      min: 0,
      max: 16,
      value: info.volume,
      ariaLabel: "Volume for " + track.name,
      title: "Volume",
      oninput: (e) => {
        info.volume = +e.target.value;
        e.target.style.setProperty("--level", (info.volume / 16) * 100 + "%");
        api.changeTrackVolume([track], info.volume / 16);
      },
      onchange: () => {
        // A MIDI controller initialized to zero silences even a raised mixer gain.
        if (!base && info.volume > 0) api.loadMidiForScore();
      },
    });
    volume.style.setProperty("--level", (info.volume / 16) * 100 + "%");
    const instrument = el(
      "select",
      {
        title: "Instrument",
        onchange: (e) => doc.edit(() => setProgram(track, +e.target.value)),
      },
      ...Object.entries(INSTRUMENTS).map(
        ([label, program]) => new Option(label, program),
      ),
    );
    if (!Object.values(INSTRUMENTS).includes(info.program))
      instrument.prepend(new Option(`MIDI ${info.program}`, info.program));
    instrument.value = info.program;
    if (track.staves[0].isPercussion) {
      instrument.replaceChildren(new Option("Drum kit", 0));
      instrument.disabled = true;
    }
    return el(
      "li",
      { className: track.index === cursor.position.track ? "active" : "" },
      show,
      name,
      flag("M", "Mute", "isMute", api.changeTrackMute.bind(api)),
      flag("S", "Solo", "isSolo", api.changeTrackSolo.bind(api)),
      volume,
      instrument,
    );
  }

  const build = () => list.replaceChildren(...doc.score.tracks.map(row));
  doc.changed.on(build);
  api.midiLoaded.on(applyPlayback);
  let active = 0;
  cursor.moved.on(({ track }) => {
    if (track === active) return;
    active = track;
    build();
    render();
  });
  addButton.onclick = () => {
    doc.edit(addTrack);
    cursor.set({ track: Infinity, bar: 0, beat: 0 });
  };
  doc.changed.on((score) => (removeButton.disabled = score.tracks.length <= 1));
  removeButton.onclick = () => {
    const index = cursor.position.track;
    dialog("Remove track");
    content.append(
      node("p", "Remove " + doc.score.tracks[index].name + " from this score?"),
    );
    action("Cancel", "x", () => modal.close());
    action("Remove track", "trash-2", () => {
      shown.clear();
      doc.edit((score) => score.tracks.splice(index, 1));
      modal.close();
    });
  };
  return { tracks, reset: () => shown.clear() };
}
