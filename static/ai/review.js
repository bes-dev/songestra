import { action, content, dialog, modal, node, notice } from "../ui.js";
import { studioApi } from "../editor/studio.js";
import { library } from "../editor/library.js";
import { player } from "../player.js";
import { notationSettings } from "../notation.js";
import { propose, copy, scopeEdits } from "./proposals.js";

const { api, doc, pointer } = studioApi;
export function fingerprint() {
  return JSON.stringify([
    studioApi.id,
    doc.score.tracks.map((t) => [
      t.name,
      t.playbackInfo.volume,
      t.playbackInfo.isMute,
      t.playbackInfo.isSolo,
    ]),
  ]);
}
export function fresh(p) {
  if (doc.score !== p.base || fingerprint() !== p.signature)
    throw Error(
      "The score changed. Ask AI to update the proposal before applying it.",
    );
}
async function saveVersion(score) {
  score = copy(score, api.settings);
  score.title = (score.title || "Untitled") + " · Variation";
  const gp = new alphaTab.exporter.Gp7Exporter().export(score, api.settings);
  await library.put(crypto.randomUUID(), {
    title: score.title,
    artist: score.artist,
    tracks: score.tracks.length,
    barCount: score.masterBars.length,
    bytes: gp,
  });
}
export function reviewProposal(p, done) {
  fresh(p);
  scopeEdits(p.actions, p.marks);
  let result = propose(p.base, p.actions, api.settings);
  player.pause();
  dialog("Review changes");
  const panel = node("div", "", "aiReview"),
    toolbar = node("div", "", "row"),
    viewport = node("div", "", "compareScore"),
    notation = node("div"),
    list = node("div", "", "diffList"),
    buttons = node("div", "", "row"),
    message = node("small");
  content.append(panel);
  viewport.append(notation);
  panel.append(toolbar, viewport, list, message, buttons);
  const changes = result.changes,
    structural = changes.some((c) => !c.bar);
  const bars = [...new Set(changes.map((c) => c.bar).filter(Boolean))].sort(
    (a, b) => a - b,
  );
  const omitted = new Set();
  let start = bars[0] || Math.max(1, player.current + 1),
    after = true;
  const settings = notationSettings();
  settings.display.staveProfile = api.settings.display.staveProfile;
  settings.core.enableLazyLoading = false;
  settings.player.playerMode = alphaTab.PlayerMode.EnabledAutomatic;
  settings.player.soundFont = "/alphatab/soundfont/sonivox.sf3";
  settings.player.scrollMode = alphaTab.ScrollMode.Off;
  settings.display.barCount = 4;
  settings.player.enableElementHighlighting = false;
  const preview = new alphaTab.AlphaTabApi(notation, settings);
  modal.addEventListener("close", () => preview.destroy(), { once: true });
  const original = new Audio();
  const off = () => original.pause();
  modal.addEventListener(
    "close",
    () => {
      off();
      original.removeAttribute("src");
      original.load();
    },
    { once: true },
  );
  if (player.linked) {
    original.preload = "none";
    original.src = document.getElementById("video").src;
    action(
      "Original",
      "video",
      async () => {
        if (!original.paused) {
          off();
          return;
        }
        preview.pause();
        const from = player.times[start - 1],
          end = player.times[start + 3] ?? player.end;
        original.currentTime = from;
        original.playbackRate = api.playbackSpeed;
        original.ontimeupdate = () => {
          if (original.currentTime >= end) off();
        };
        try {
          await original.play();
        } catch {
          message.textContent = "Cannot play original video.";
        }
      },
      toolbar,
    );
  }
  const before = action("Before", "music-2", () => render(false), toolbar);
  const modified = action("After", "music-2", () => render(true), toolbar);
  const play = action(
    "Play",
    "play",
    () => {
      off();
      if (preview.playerState === alphaTab.synth.PlayerState.Playing) {
        preview.pause();
        return;
      }
      const first = preview.tickCache.getMasterBar(
        preview.score.masterBars[start - 1],
      );
      const last = preview.tickCache.getMasterBar(
        preview.score.masterBars[
          Math.min(start + 2, preview.score.masterBars.length - 1)
        ],
      );
      preview.playbackRange = Object.assign(
        new alphaTab.synth.PlaybackRange(),
        { startTick: first.start, endTick: last.end },
      );
      preview.tickPosition = first.start;
      preview.playbackSpeed = api.playbackSpeed;
      preview.play();
    },
    toolbar,
  );
  preview.playerStateChanged.on(
    (e) =>
      (play.textContent =
        e.state === alphaTab.synth.PlayerState.Playing ? "Pause" : "Play"),
  );
  preview.playerReady.on(() => (play.disabled = false));
  preview.midiLoaded.on(() => (play.disabled = !preview.isReadyForPlayback));
  preview.error.on((e) => (message.textContent = e.message));
  function render(show) {
    off();
    preview.stop();
    play.disabled = true;
    after = show;
    before.setAttribute("aria-pressed", !show);
    modified.setAttribute("aria-pressed", show);
    preview.settings.display.startBar = start;
    preview.updateSettings();
    const score = copy(show ? result.score : p.base, api.settings);
    const selected = changes.find((c) => c.bar === start)?.track;
    const index = structural
      ? show
        ? result.selected
        : (p.actions.find((a) => a.name === "arrange_track")?.args.track ?? 1) -
          1
      : selected
        ? selected - 1
        : result.selected;
    const track = Math.max(0, Math.min(score.tracks.length - 1, index));
    const visible = structural
      ? score.tracks.map((t) => t.index)
      : [
          ...new Set([
            track,
            ...changes
              .filter((c) => c.bar >= start && c.bar < start + 4)
              .map((c) => c.track - 1),
          ]),
        ];
    for (const t of score.tracks) {
      t.playbackInfo.isMute = !visible.includes(t.index);
      t.playbackInfo.isSolo = false;
    }
    preview.renderScore(score, visible);
  }
  preview.postRenderFinished.on(() => {
    viewport.querySelectorAll(".changePin").forEach((el) => el.remove());
    const seen = new Set();
    for (const c of changes) {
      if (!c.bar || omitted.has(c.bar) || c.bar < start || c.bar >= start + 4)
        continue;
      const beat =
        preview.score.tracks[c.track - 1]?.staves[0]?.bars[c.bar - 1]?.voices[
          (c.voice || 1) - 1
        ]?.beats[c.beat - 1];
      const bounds = beat && preview.boundsLookup?.findBeats(beat)?.at(-1);
      const string = after ? (c.moveTo ?? c.string) : c.string;
      const b =
        bounds?.notes?.find(
          (n) =>
            n.note.string === beat.voice.bar.staff.tuning.length + 1 - string,
        )?.noteHeadBounds || bounds?.visualBounds;
      if (!b || seen.has(b)) continue;
      seen.add(b);
      const pin = node("span", "", "changePin " + c.kind);
      pin.style.left = b.x - 3 + "px";
      pin.style.top = b.y - 3 + "px";
      pin.style.width = Math.max(b.w + 6, 14) + "px";
      pin.style.height = b.h + 6 + "px";
      pin.title = c.text;
      viewport.append(pin);
    }
  });
  const discard = action(
    "Discard",
    "x",
    () => {
      modal.close();
      done("Discarded");
    },
    buttons,
  );
  const save = action(
    "Save as copy",
    "download",
    async () => {
      save.disabled = true;
      try {
        fresh(p);
        await saveVersion(result.score);
        modal.close();
        done("Saved as a copy");
        notice("Variation saved in Library.");
      } catch (e) {
        message.textContent = e.message;
        save.disabled = false;
      }
    },
    buttons,
  );
  const apply = action(
    "Apply changes",
    "check",
    () => {
      try {
        fresh(p);
        doc.replace(result.score);
        pointer.set({ track: result.selected, bar: start - 1, beat: 0 });

        modal.close();
        done("Applied");
        notice("Changes applied. Use Cmd/Ctrl+Z to undo.");
      } catch (e) {
        message.textContent = e.message;
      }
    },
    buttons,
  );
  apply.className = "primary";
  discard.className = "discard";
  function update() {
    try {
      result = propose(p.base, p.actions, api.settings, omitted);
      apply.disabled = save.disabled = false;
      message.textContent =
        result.changes.length +
        (result.changes.length === 1 ? " change" : " changes") +
        " · Apply as one undo step";
      render(after);
    } catch (e) {
      off();
      preview.stop();
      apply.disabled = save.disabled = play.disabled = true;
      message.textContent = e.message;
    }
  }
  for (const bar of structural ? [null] : bars) {
    const row = node("div", "", "diffRow");
    list.append(row);
    if (!structural) {
      const box = node("input");
      box.type = "checkbox";
      box.checked = true;
      box.setAttribute("aria-label", "Include bar " + bar);
      row.append(box);
      box.onchange = () => {
        if (box.checked) omitted.delete(bar);
        else omitted.add(bar);
        row.classList.toggle("excluded", !box.checked);
        update();
      };
      action(
        "Bar " +
          bar +
          (player.linked ? " · " + player.times[bar - 1].toFixed(2) + "s" : ""),
        "locate-fixed",
        () => {
          start = bar;
          render(after);
        },
        row,
      );
    }
    const details = node("div");
    row.append(details);
    for (const c of changes.filter((c) => structural || c.bar === bar))
      details.append(
        node(
          "span",
          (c.bar
            ? "Track " + c.track + (c.beat ? " · Beat " + c.beat : "") + " · "
            : "") + c.text,
          c.kind,
        ),
      );
  }
  update();
}
