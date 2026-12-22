import { emitter } from "./emitter.js";

// The editing position: a beat of the first voice of a track and a string (1 is the lowest).
export function createCursor(api, doc, surface, box) {
  const position = { track: 0, bar: 0, beat: 0, string: 1 };
  const moved = emitter();
  let clickY = 0;

  const staff = () => doc.score.tracks[position.track].staves[0];
  const bar = () => staff().bars[position.bar];
  const beat = () => bar().voices[0].beats[position.beat];
  const note = () => beat().notes.find((n) => n.string === position.string);
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  const tabBounds = (target) => api.boundsLookup?.findBeats(target)?.at(-1);

  function draw() {
    const bounds = tabBounds(beat());
    box.hidden = !bounds;
    if (!bounds) return;
    if (api.settings.display.staveProfile === alphaTab.StaveProfile.Score) {
      const r =
        bounds.notes?.find((n) => n.note === note())?.noteHeadBounds ??
        bounds.visualBounds;
      Object.assign(box.style, {
        left: r.x - 3 + "px",
        top: r.y - 3 + "px",
        width: r.w + 6 + "px",
        height: r.h + 6 + "px",
      });
      return;
    }
    const lines = staff().tuning.length;
    const { y, h } = bounds.barBounds.visualBounds;
    const step = lines > 1 ? h / (lines - 1) : h;
    const top = lines > 1 ? y + (lines - position.string - 0.5) * step : y;
    Object.assign(box.style, {
      left: `${bounds.visualBounds.x - 4}px`,
      top: `${top}px`,
      width: `${bounds.visualBounds.w + 8}px`,
      height: `${step}px`,
    });
  }

  function set(patch) {
    Object.assign(position, patch);
    position.track = clamp(position.track, 0, doc.score.tracks.length - 1);
    position.bar = clamp(position.bar, 0, staff().bars.length - 1);
    position.beat = clamp(position.beat, 0, bar().voices[0].beats.length - 1);
    position.string = clamp(position.string, 1, staff().tuning.length || 1);
    draw();
    moved.emit(position);
  }

  surface.addEventListener(
    "pointerdown",
    (e) => {
      clickY = e.clientY - surface.getBoundingClientRect().top;
    },
    true,
  );
  api.beatMouseDown.on((clicked) => {
    if (clicked.voice.index) return;
    const clickedBar = clicked.voice.bar;
    const patch = {
      track: clickedBar.staff.track.index,
      bar: clickedBar.index,
      beat: clicked.index,
    };
    const lines = clickedBar.staff.tuning.length;
    const bounds = tabBounds(clicked);
    const head = api.boundsLookup
      ?.findBeats(clicked)?.[0]
      ?.notes?.find(
        (n) =>
          clickY >= n.noteHeadBounds.y - 2 &&
          clickY <= n.noteHeadBounds.y + n.noteHeadBounds.h + 2,
      );
    if (
      head?.note.string > 0 &&
      api.settings.display.staveProfile !== alphaTab.StaveProfile.Tab
    )
      patch.string = head.note.string;
    else if (
      bounds &&
      lines > 1 &&
      api.settings.display.staveProfile !== alphaTab.StaveProfile.Score
    ) {
      const { y, h } = bounds.barBounds.visualBounds;
      const step = h / (lines - 1);
      if (clickY > y - step && clickY < y + h + step)
        patch.string = lines - Math.round((clickY - y) / step);
    }
    set(patch);
  });
  api.postRenderFinished.on(draw);
  doc.changed.on(() => set());

  return {
    position,
    moved,
    set,
    staff,
    bar,
    beat,
    note,
    reveal: () => box.scrollIntoView({ block: "nearest", inline: "nearest" }),
  };
}
