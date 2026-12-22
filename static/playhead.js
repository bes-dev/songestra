import { drawHarmonicaTabs, selectHarmonicaKey } from "./harmonica-view.js";
import { instrumentView } from "./instrument-model.js";
import { beatBox } from "./notation.js";
import { drawInstrument } from "./instrument-view.js";
import { drawGrip } from "./grip.js";
import { $ } from "./ui.js";

// The editing caret belongs to the selected string. The playhead follows the
// sounding beat, even when the audio clock is the source video.
export function createPlayhead(api, pointer) {
  const port = $("viewport"),
    block = $("measure"),
    head = $("playhead"),
    follow = $("follow");
  let lastBeat,
    lastBar = -1,
    followOn = localStorage.getItem("autoFollow") !== "off";
  let latest;
  function ensureVisible(r, x, force) {
    const h = port.clientHeight,
      w = port.clientWidth;
    if (!h || !w || (!force && !followOn)) return;
    if (document.body.classList.contains("stage")) {
      port.scrollTop = Math.max(0, r.y - (h - r.h) / 2);
      if (
        force ||
        x < port.scrollLeft + 12 ||
        r.x + r.w > port.scrollLeft + w * 0.88
      )
        port.scrollLeft = Math.max(
          0,
          Math.round((r.w > w ? x : r.x) - w * 0.16),
        );
      return;
    }
    if (r.y < port.scrollTop + 34 || r.y + r.h > port.scrollTop + h - 46)
      port.scrollTop = Math.max(
        0,
        Math.round(r.y - Math.min(65, Math.max(32, (h - r.h) * 0.29))),
      );
    if (x < port.scrollLeft + 20 || x > port.scrollLeft + w - 30)
      port.scrollLeft = Math.max(0, Math.round(x - w * 0.35));
  }
  function draw(force = false) {
    if (!latest || $("tabsPage").hidden) return;
    const { index, relative } = latest;
    const bar = pointer.staff()?.bars[index];
    const beats = bar?.voices[0]?.beats;
    if (!beats?.length) return;
    const harp = instrumentView(bar.staff) === "harmonica";
    const tabs = drawHarmonicaTabs(
      bar,
      relative,
      harp,
      force || followOn,
      force,
      api.settings.display.scale,
    );
    drawInstrument(bar, harp ? Math.round(relative) : relative);
    const beat =
      beats.findLast((b) => b.playbackStart <= relative + 1) || beats[0];
    const master = bar.masterBar;
    const unit = 3840 / master.timeSignatureDenominator;
    const pulse = Math.min(
      master.timeSignatureNumerator,
      1 + Math.floor(relative / unit),
    );
    const label = "Beat " + pulse + " / " + master.timeSignatureNumerator;
    if ($("liveBeat").textContent !== label) $("liveBeat").textContent = label;
    if (tabs) {
      $("grip").hidden = true;
      lastBeat = null;
      return;
    }
    if (!force && beat === lastBeat) return;
    if (document.body.classList.contains("stage")) drawGrip(bar, beat);
    const hit = beatBox(api.boundsLookup?.findBeats(beat));
    if (!hit) return;
    const { beat: bounds, bar: r } = hit;
    const x = bounds.visualBounds.x + bounds.visualBounds.w / 2;
    const newLine = lastBar !== index;
    lastBar = index;
    lastBeat = beat;
    Object.assign(block.style, {
      left: r.x + "px",
      top: r.y - 8 + "px",
      width: r.w + "px",
      height: r.h + 16 + "px",
    });
    Object.assign(head.style, {
      left: x - 1 + "px",
      top: r.y - 8 + "px",
      height: r.h + 16 + "px",
    });
    head.hidden = block.hidden = false;
    if (force || newLine || r.w > port.clientWidth) ensureVisible(r, x, force);
  }
  function update(index, relative, force = false) {
    latest = { index, relative };
    draw(force);
  }
  function reset() {
    lastBeat = latest = null;
    lastBar = -1;
    head.hidden = block.hidden = true;
  }
  follow.setAttribute("aria-pressed", followOn);
  follow.onclick = () => {
    followOn = !followOn;
    follow.setAttribute("aria-pressed", followOn);
    localStorage.setItem("autoFollow", followOn ? "on" : "off");
    if (followOn) draw(true);
  };
  $("harmonicaNotation").onchange = () => draw(true);
  $("harmonicaKey").onchange = () => {
    const track = pointer.staff()?.track;
    if (track) selectHarmonicaKey(track);
    draw(true);
  };
  new MutationObserver(() => draw(true)).observe($("editStrip"), {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  api.postRenderFinished.on(() => {
    lastBeat = null;
    lastBar = -1;
    draw(document.body.classList.contains("stage"));
  });
  new ResizeObserver(() => {
    lastBeat = null;
    lastBar = -1;
    draw();
  }).observe(port);
  return { update, reset };
}
