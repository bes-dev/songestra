import { time } from "./ui.js";
export function systems(api, surface, staff, times) {
  const bars = staff.bars;
  const bounds = (i, j) =>
    api.boundsLookup?.findBeats(staff.bars[i].voices[0].beats[j])?.at(-1);

  const top = surface.getBoundingClientRect().top;
  const marks = bars.map((bar, i) => {
    const b = bounds(i, 0)?.barBounds.visualBounds;
    if (!b) throw Error("Wait for the score to finish rendering.");
    return {
      y: b.y,
      x: b.x,
      label: times ? i + 1 + " · " + time(times[i]) : "Bar " + (i + 1),
    };
  });
  const systems = Array.from(
    surface.querySelectorAll("svg.at-surface-svg"),
    (svg) => {
      const box = svg.getBoundingClientRect();
      const copy = svg.cloneNode(true);
      const texts = svg.querySelectorAll("text");
      copy.querySelectorAll("text").forEach((el, i) => {
        const css = getComputedStyle(texts[i]);
        el.setAttribute(
          "font-family",
          css.fontFamily.includes("alphaTab") ? "Bravura" : "Manrope",
        );
        el.setAttribute("font-size", css.fontSize);
        el.setAttribute("stroke", "none");
        if (css.dominantBaseline === "middle")
          el.setAttribute("dominant-baseline", "middle");
        el.removeAttribute("style");
      });
      const labels = marks
        .filter((m) => m.y >= box.top - top && m.y < box.bottom - top)
        .map((m) => [m.x, m.label]);
      return {
        width: box.width,
        height: box.height,
        labels,
        svg: copy.innerHTML,
      };
    },
  ).filter((s) => s.labels.length);
  if (systems.reduce((sum, s) => sum + s.labels.length, 0) !== bars.length)
    throw Error("The score is still rendering. Try again in a moment.");
  return systems;
}
