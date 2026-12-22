import { $ } from "./ui.js";
const names = "C C♯ D D♯ E F F♯ G G♯ A A♯ B".split(" ");
const label = (n) => names[(Math.round(n) + 120) % 12];
const canvas = $("strings"),
  box = $("neck");
let latest, key;
const namesOn = () => $("noteNames").ariaPressed === "true";
function bend(note, fraction) {
  const points = note.bendPoints;
  if (!points?.length) return 0;
  const t = fraction * 60;
  const i = points.findIndex((p) => p.offset >= t);
  if (i <= 0) return points[i === 0 ? 0 : points.length - 1].value / 2;
  const a = points[i - 1],
    b = points[i];
  return (
    (a.value +
      ((b.value - a.value) * (t - a.offset)) /
        Math.max(1, b.offset - a.offset)) /
    2
  );
}
export function drawNeck(bar, relative) {
  latest = { bar, relative };
  const staff = bar.staff,
    n = staff.tuning.length;
  $("fretboard").disabled = staff.isPercussion || !n;
  if ($("fretboard").disabled) {
    box.hidden = true;
    $("fretboard").ariaPressed = "false";
    return;
  }
  if (box.hidden) return;
  const notes = [];
  for (const voice of bar.voices) {
    const beat = voice.beats.findLast((b) => b.playbackStart <= relative + 1);
    if (!beat) continue;
    for (const note of beat.notes) {
      const elapsed = relative - beat.playbackStart;
      if (elapsed >= beat.playbackDuration || !note.string) continue;
      const f = Math.max(0, elapsed / Math.max(1, beat.playbackDuration));
      const shift = bend(note, f);
      const slide = note.slideTarget?.fret;
      const pos =
        slide == null
          ? note.fret
          : note.fret + Math.max(0, (f - 0.55) / 0.45) * (slide - note.fret);
      const vibrato = !!(note.vibrato || beat.vibrato);
      notes.push({
        s: n - note.string,
        f: Math.round(pos * 10) / 10,
        shift: Math.round(shift * 10) / 10,
        slide,
        vibrato,
        pitch: note.isDead
          ? "×"
          : label(note.realValue + pos - note.fret + shift),
      });
    }
  }
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const signature = JSON.stringify([
    w,
    h,
    staff.tuning,
    staff.capo,
    namesOn(),
    notes,
  ]);
  if (w < 1 || key === signature) return;
  key = signature;
  const scale = window.devicePixelRatio || 1;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const c = canvas.getContext("2d");
  c.scale(scale, scale);
  const dx = (w - 45) / 24,
    dy = (h - 35) / Math.max(1, n - 1),
    x = (f) => 29 + dx * (f - 0.5),
    y = (s) => 12 + dy * s;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "11px system-ui";
  for (let i = 0; i <= 24; i++) {
    c.fillStyle = i ? "#8697ae" : "#dce4ef";
    c.fillRect(29 + i * dx, y(0), i ? 1 : 3, dy * (n - 1));
    if (i && (dx > 18 || [3, 5, 7, 9, 12, 15, 17, 19, 21, 24].includes(i)))
      c.fillText(i, x(i), h - 8);
    if ([3, 5, 7, 9, 12, 15, 17, 19, 21, 24].includes(i))
      for (const r of i % 12 ? [0.5] : [0.32, 0.68]) {
        c.fillStyle = "#546881";
        c.beginPath();
        c.arc(x(i), y((n - 1) * r), 3.7, 0, Math.PI * 2);
        c.fill();
      }
  }
  for (let s = 0; s < n; s++) {
    c.fillStyle = "#b6c4d5";
    c.fillText(label(staff.tuning[s] + staff.capo), 12, y(s));
    c.fillRect(29, y(s), w - 45, 0.65 + s * 0.21);
  }
  c.font = "bold 11px system-ui";
  for (const a of notes) {
    const px = a.f ? x(a.f) : 13,
      py = y(a.s);
    c.fillStyle = a.shift || a.vibrato ? "#ffc55c" : "#ff8b67";
    c.beginPath();
    c.arc(px, py, Math.min(10, dy * 0.58), 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#101a2d";
    c.fillText(
      namesOn() || a.pitch === "×" ? a.pitch : Math.round(a.f),
      px,
      py,
    );
    if (a.slide != null || a.vibrato || a.shift) {
      c.fillStyle = "#ffd49d";
      c.fillText(
        a.vibrato ? "∿" : a.shift ? "↑" : a.slide > a.f ? "↗" : "↘",
        px + 16,
        py,
      );
    }
  }
  $("nowNotes").textContent =
    (staff.capo ? "Capo " + staff.capo + " · " : "") +
    notes
      .map(
        (a) =>
          a.pitch +
          " · S" +
          (a.s + 1) +
          " / " +
          Math.round(a.f) +
          (a.shift ? " ↑" + a.shift : "") +
          (a.vibrato ? " ∿" : ""),
      )
      .join("     ");
}
function redraw() {
  key = null;
  if (latest) drawNeck(latest.bar, latest.relative);
}
$("fretboard").onclick = () => {
  box.hidden = !box.hidden;
  $("fretboard").ariaPressed = String(!box.hidden);
  redraw();
};
$("noteNames").onclick = () => {
  $("noteNames").ariaPressed = String(!namesOn());
  redraw();
};
new ResizeObserver(redraw).observe(canvas);

// Pick a string and fret to find its next occurrence, wrapping at the last bar.
canvas.title = "Click a fret to find the next matching note";
canvas.onclick = (e) => {
  if (!latest) return;
  const rect = canvas.getBoundingClientRect();
  const staff = latest.bar.staff;
  const lane = Math.max(
    0,
    Math.min(
      staff.tuning.length - 1,
      Math.round(
        ((e.clientY - rect.top - 12) * (staff.tuning.length - 1)) /
          (rect.height - 35),
      ),
    ),
  );
  const fret = Math.max(
    0,
    Math.min(
      24,
      Math.ceil(((e.clientX - rect.left - 29) * 24) / (rect.width - 45)),
    ),
  );
  let first, next;
  for (const bar of staff.bars) {
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        if (
          !beat.notes.some(
            (n) => n.string === staff.tuning.length - lane && n.fret === fret,
          )
        )
          continue;
        first ??= beat;
        if (
          bar.index > latest.bar.index ||
          (bar.index === latest.bar.index &&
            beat.playbackStart > latest.relative + 5)
        ) {
          next = beat;
          break;
        }
      }
      if (next) break;
    }
    if (next) break;
  }
  const beat = next || first;
  if (beat) canvas.dispatchEvent(new CustomEvent("neckseek", { detail: beat }));
  else
    $("nowNotes").textContent =
      label(staff.tuning[lane] + staff.capo + fret) +
      " · No matching note on string " +
      (lane + 1) +
      " in this part";
};
