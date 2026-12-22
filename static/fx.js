import groups from "./effects.json" with { type: "json" };
// One set of alphaTab mappings for the editor and video export.
// Each choice is [id, label, compact symbol, value].
export const Techniques = (() => {
  const lookup = new Map();
  for (const g of groups)
    for (const [id, label, mark, value] of g.choices)
      lookup.set(id, { ...g, id, label, mark, value });
  function read(target, scope) {
    if (!target) return [];
    const ids = [];
    for (const g of groups) {
      if ((g.scope === "beat") !== (scope === "beat")) continue;
      if (g.key === "bend") {
        if (target.hasBend)
          ids.push(
            target.bendType === 4
              ? "bendRelease"
              : target.maxBendPoint?.value === 2
                ? "half"
                : "full",
          );
      } else {
        const opt = g.choices.find((c) => c[3] === target[g.key]);
        if (opt) ids.push(opt[0]);
      }
    }
    return ids;
  }
  function set(target, id, enabled = true) {
    const fx = lookup.get(id);
    if (!fx || !target)
      throw Error("Missing target or unknown technique: " + id);
    const { key, value } = fx;
    if (key === "bend") {
      const { BendPoint, BendType } = alphaTab.model;
      target.bendPoints = [];
      target.maxBendPoint = null;
      target.bendType = enabled
        ? id === "bendRelease"
          ? BendType.BendRelease
          : BendType.Bend
        : BendType.None;
      if (enabled) {
        target.addBendPoint(new BendPoint(0, 0));
        // alphaTab represents the apex as the end of the rise and start of the release.
        if (id === "bendRelease") {
          target.addBendPoint(new BendPoint(30, value));
          target.addBendPoint(new BendPoint(30, value));
        }
        target.addBendPoint(
          new BendPoint(
            BendPoint.MaxPosition,
            id === "bendRelease" ? 0 : value,
          ),
        );
      }
      return;
    }
    target[key] = enabled
      ? value
      : typeof value === "boolean"
        ? false
        : key === "dynamics"
          ? 4
          : 0;
    if (key === "brushType")
      target.brushDuration = enabled ? (value > 2 ? 120 : 48) : 0;
    if (key === "harmonicType")
      target.harmonicValue = enabled ? (value === 1 ? target.fret : 12) : 0;
    if (key === "dynamics") {
      target.showDynamics = enabled;
      for (const note of target.notes) note.dynamics = target.dynamics;
    }
  }
  function panel(container, ids, kind = "fretted", includeNote = true) {
    const active = new Set(ids);
    const buttons = new Map();
    const render = () =>
      buttons.forEach((b, id) =>
        b.setAttribute("aria-pressed", active.has(id)),
      );
    const wrapper = document.createElement("div");
    wrapper.className = "fx-panel";
    for (const [title, scope] of [
      ["Note", "note"],
      ["Beat", "beat"],
    ]) {
      if (scope === "note" && !includeNote) continue;
      const h = document.createElement("strong");
      h.textContent = title;
      wrapper.append(h);
      for (const g of groups) {
        if ((g.scope === "beat") !== (scope === "beat")) continue;
        if (
          kind !== "fretted" &&
          (g.scope === "guitar" ||
            [
              "pickStroke",
              "brushType",
              "slap",
              "pop",
              "tap",
              "golpe",
              "deadSlapped",
            ].includes(g.key))
        )
          continue;
        if (kind === "drums" && g.key === "vibrato") continue;
        const line = document.createElement("div");
        if (g.choices.length > 1) {
          const label = document.createElement("small");
          label.textContent = g.label;
          line.append(label);
        }
        for (const [id, label] of g.choices) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = label;
          btn.onclick = () => {
            const on = active.has(id);
            g.choices.forEach(([code]) => active.delete(code));
            if (!on) active.add(id);
            render();
          };
          line.append(btn);
          buttons.set(id, btn);
        }
        wrapper.append(line);
      }
    }
    render();
    container.append(wrapper);
    return () => [...active];
  }
  const drums = {
    35: "Acoustic kick",
    36: "Kick",
    37: "Side stick",
    38: "Snare",
    39: "Clap",
    40: "Electric snare",
    41: "Low floor tom",
    42: "Closed hi-hat",
    43: "High floor tom",
    44: "Pedal hi-hat",
    45: "Low tom",
    46: "Open hi-hat",
    47: "Low mid tom",
    48: "High mid tom",
    49: "Crash",
    50: "High tom",
    51: "Ride",
    52: "China",
    53: "Ride bell",
    54: "Tambourine",
    55: "Splash",
    56: "Cowbell",
    57: "Crash 2",
    58: "Vibraslap",
    59: "Ride 2",
    60: "High bongo",
    61: "Low bongo",
    62: "Muted conga",
    63: "Open conga",
    64: "Low conga",
    65: "High timbale",
    66: "Low timbale",
    67: "High agogo",
    68: "Low agogo",
    69: "Cabasa",
    70: "Maracas",
    71: "Short whistle",
    72: "Long whistle",
    73: "Short guiro",
    74: "Long guiro",
    75: "Claves",
    76: "High block",
    77: "Low block",
    78: "Muted cuica",
    79: "Open cuica",
    80: "Muted triangle",
    81: "Triangle",
  };
  const pitch = (n) =>
    ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][n % 12] +
    (Math.floor(n / 12) - 1);
  return { groups, lookup, read, set, panel, drums, pitch };
})();
