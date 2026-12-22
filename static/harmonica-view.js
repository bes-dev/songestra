import { position, remember } from "./projects.js";
import { $, node } from "./ui.js";
import { estimatedHarmonicaTiming, identifiedKey } from "./harmonica-model.js";
import { engraveHarmonicaBar } from "./harmonica-engraving.js";
import { pitchLabel } from "./instrument-model.js";

const key = $("harmonicaKey"),
  notation = $("harmonicaNotation");
const sheet = $("harmonicaTabs"),
  viewport = $("viewport");
const bars = $("harmonicaBars"),
  legend = $("harmonicaLegend");
let projectId,
  keys = {};
const pageSize = 8;
let currentStaff,
  currentKey,
  page,
  stageLayout,
  tabZoom,
  measures = new Map(),
  active;

for (let pitch = 43; pitch <= 71; pitch++) {
  key.add(new Option(pitchLabel(pitch), pitch));
}

export function setHarmonicaProject(id) {
  projectId = id;
  keys = position(id).harpKeys ?? {};
  currentStaff = null;
}

function savedKey(track) {
  const pitch = keys[track.index];
  return Number.isInteger(pitch) && pitch >= 43 && pitch <= 71 ? pitch : null;
}

export function harmonicaKey(track) {
  return savedKey(track) ?? identifiedKey(track) ?? 60;
}

export function selectHarmonicaKey(track) {
  keys[track.index] = Number(key.value);
  remember(projectId, { harpKeys: keys });
}

function seek(bar, tick) {
  sheet.dispatchEvent(new CustomEvent("harpseek", { detail: { bar, tick } }));
}

function place(element, start, end = start + 1) {
  element.style.gridColumn = start + " / " + end;
  return element;
}

function renderPage(staff, start, keyPitch, stage, zoom) {
  const content = document.createDocumentFragment();
  const from = stage ? Math.max(0, start - 2) : start;
  const to = start + pageSize + (stage ? 2 : 0);
  measures = new Map();
  active = null;
  for (const bar of staff.bars.slice(from, to)) {
    const { grid, width, pulse, beatLines, events } = engraveHarmonicaBar(
      bar,
      keyPitch,
      zoom,
    );
    const measure = node("div", "", "harpBar");
    measure.dataset.bar = bar.index + 1;
    measure.style.setProperty("--harp-width", Math.ceil(width) + "px");
    measure.append(node("span", String(bar.index + 1), "harpBarNumber"));
    const phrase = node("div", "", "harpGrid");
    phrase.style.gridTemplateColumns = grid;
    for (const [i, line] of beatLines.entries()) {
      const beat = node("span", String(i + 1), "harpPulse");
      beat.ariaHidden = "true";
      phrase.append(place(beat, line));
    }
    const cells = events.map((event) => {
      const {
        start,
        end,
        notes,
        symbol,
        column,
        nextColumn,
        conflict,
        attack,
      } = event;
      const button = node("button", "", "harpBeat");
      button.type = "button";
      const warning =
        "These holes cannot sound together. Check the source or Richter key.";
      const length = Number(((end - start) / pulse).toFixed(2));
      const label = [
        notes.length ? notes.map((note) => note.label).join("; ") : "Rest",
        length + (length === 1 ? " beat" : " beats"),
        conflict && warning,
      ]
        .filter(Boolean)
        .join(" · ");
      button.ariaLabel = button.title = label;
      if (!notes.length) button.classList.add("rest");
      const glyph = node("span", notes.length ? symbol : "—", "harpGlyph");
      if (notes.length && !attack) {
        glyph.classList.add("held");
        glyph.prepend(node("span", "↪", "harpTie"));
      }
      if (notes.some((note) => !note.position)) glyph.classList.add("unmapped");
      if (notes.some((note) => note.alternatives.length && !note.given))
        glyph.classList.add("ambiguous");
      if (conflict) glyph.append(node("sup", "!", "harpConflict"));
      const rail = node("span", "", "harpDuration");
      glyph.ariaHidden = rail.ariaHidden = "true";
      button.append(glyph, rail);
      button.onclick = () => seek(bar, start);
      phrase.append(place(button, column, nextColumn));
      return { ...event, button };
    });
    measure.append(phrase);
    content.append(measure);
    measures.set(bar, { measure, cells });
  }
  bars.replaceChildren(content);
}

export function drawHarmonicaTabs(bar, tick, harp, follow, force, scale) {
  const editing = !$("editStrip").hidden;
  const showing = harp && notation.value === "tab" && !editing;
  $("display").hidden = harp;
  notation.hidden = key.parentElement.hidden = !harp;
  notation.disabled = editing;
  sheet.hidden = !showing;
  viewport.classList.toggle("harmonica-tabs", showing);
  if (!harp) return false;

  const track = bar.staff.track;
  const selected = harmonicaKey(track);
  if (Number(key.value) !== selected) key.value = selected;
  if (!showing) return false;

  const stage = document.body.classList.contains("stage");
  const zoom = scale / 1.08;
  const start = Math.floor(bar.index / pageSize) * pageSize;
  const next =
    follow || currentStaff !== bar.staff || stageLayout !== stage
      ? start
      : (page ?? start);
  const rebuild =
    currentStaff !== bar.staff ||
    currentKey !== selected ||
    page !== next ||
    stageLayout !== stage ||
    tabZoom !== zoom;
  if (rebuild) {
    sheet.style.setProperty("--harp-zoom", zoom);
    renderPage(bar.staff, next, selected, stage, zoom);
    viewport.scrollTop = viewport.scrollLeft = bars.scrollLeft = 0;
    currentStaff = bar.staff;
    currentKey = selected;
    page = next;
    stageLayout = stage;
    tabZoom = zoom;
  }
  const inferred = savedKey(track) === null && identifiedKey(track) === null;
  const label =
    (inferred ? "Assumed key " : "Key ") +
    pitchLabel(selected) +
    (estimatedHarmonicaTiming(track) ? " · Estimated durations" : "");
  if (legend.textContent !== label) legend.textContent = label;
  const data = measures.get(bar);
  const lookup = Math.round(tick);
  const now = data?.cells.find(
    (event) => event.start <= lookup && lookup < event.end,
  );
  const changed = now !== active;
  if (changed) {
    active?.button.classList.remove("current");
    active?.button.closest(".harpBar").classList.remove("playing-bar");
    now?.button.classList.add("current");
    data?.measure.classList.toggle("playing-bar", !!now);
    active = now;
  }
  if (now) {
    const progress =
      Math.max(
        0,
        Math.round(((tick - now.start) / (now.end - now.start)) * 100),
      ) + "%";
    if (now.button.style.getPropertyValue("--note-progress") !== progress)
      now.button.style.setProperty("--note-progress", progress);
  }
  if (now && (force || (follow && (changed || rebuild)))) {
    if (stage) {
      const area = bars.getBoundingClientRect();
      const onset = now.button.getBoundingClientRect().left;
      if (
        force ||
        rebuild ||
        onset < area.left + 12 ||
        onset > area.left + area.width * 0.8
      )
        bars.scrollLeft += onset - area.left - area.width * 0.2;
    } else {
      const area = viewport.getBoundingClientRect();
      const bounds = data.measure.getBoundingClientRect();
      const onset = now.button.getBoundingClientRect().left;
      if (bar.index === page) viewport.scrollTop = 0;
      else if (bounds.top < area.top || bounds.bottom > area.bottom)
        viewport.scrollTop += bounds.top - area.top - 10;
      if (onset < area.left || onset > area.right - 28)
        viewport.scrollLeft += onset - area.left - 24;
    }
  }
  return true;
}
