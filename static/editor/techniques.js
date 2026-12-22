import { $, node, dialog, notice, action, modal, content } from "../ui.js";
import { Techniques } from "../fx.js";
import { isFretted } from "./model.js";

import { addDrums, setDrums } from "./drums.js";
export function setupTechniques(doc, pointer, api) {
  $("addDrums").onclick = () => {
    api.pause();
    doc.edit(addDrums);
    pointer.set({ track: doc.score.tracks.length - 1, beat: 0 });
  };
  $("techniques").onclick = () => {
    api.pause();
    const beat = pointer.beat(),
      staff = pointer.staff();
    const kind = staff.isPercussion
      ? "drums"
      : isFretted(staff)
        ? "fretted"
        : "pitched";
    const track = doc.score.tracks[pointer.position.track];
    dialog("Playing techniques");
    content.append(
      node(
        "p",
        track.name +
          " · Bar " +
          (pointer.position.bar + 1) +
          " · Beat " +
          (pointer.position.beat + 1),
      ),
    );
    const hits = new Set(beat.notes.map((n) => n.realValue));
    if (kind === "drums") {
      const pads = node("div", "", "drum-pads");
      for (const code of [36, 38, 42, 46, 49, 51, 45, 48, 41, 37, 39, 54]) {
        const pad = node("button", Techniques.drums[code]);
        pad.setAttribute("aria-pressed", hits.has(code));
        pad.onclick = () => {
          if (hits.has(code)) hits.delete(code);
          else hits.add(code);
          pad.setAttribute("aria-pressed", hits.has(code));
        };
        pads.append(pad);
      }
      content.append(node("strong", "Kit hits"), pads);
      const extra = node("select");
      extra.setAttribute("aria-label", "More percussion");
      extra.add(new Option("More percussion…", ""));
      const update = () => {
        for (const opt of Array.from(extra.options).slice(1))
          opt.textContent =
            (hits.has(+opt.value) ? "✓ " : "") + Techniques.drums[opt.value];
      };
      for (const midi of Object.keys(Techniques.drums))
        if (
          !Array.from(pads.children).some(
            (b) => b.textContent === Techniques.drums[midi],
          )
        )
          extra.add(new Option("", midi));
      extra.onchange = () => {
        const v = +extra.value;
        if (!v) return;
        if (hits.has(v)) hits.delete(v);
        else hits.add(v);
        update();
        extra.value = "";
      };
      update();
      content.append(extra);
    }
    const choice = node("select");
    choice.setAttribute("aria-label", "Note to edit");
    for (const [i, n] of beat.notes.entries()) {
      const text =
        kind === "drums"
          ? Techniques.drums[n.realValue] || "Hit " + n.realValue
          : kind === "pitched"
            ? Techniques.pitch(n.realValue)
            : "String " +
              (staff.tuning.length + 1 - n.string) +
              " · fret " +
              n.fret;
      choice.add(new Option(text, i));
    }
    if (beat.notes.length) {
      choice.selectedIndex = Math.max(0, beat.notes.indexOf(pointer.note()));
      content.append(choice);
    } else
      content.append(
        node(
          "small",
          kind === "drums"
            ? "Select hits and apply, then select a hit to add an accent."
            : "This is a rest. Enter a note for note-level effects.",
        ),
      );
    const holder = node("div");
    content.append(holder);
    const saved = beat.notes.map((n) => new Set(Techniques.read(n, "note")));
    let beatIds = new Set(Techniques.read(beat, "beat")),
      current,
      values;
    const stash = () => {
      if (!values) return;
      beatIds = new Set(
        values().filter((id) => Techniques.lookup.get(id).scope === "beat"),
      );
      if (current >= 0)
        saved[current] = new Set(
          values().filter((id) => Techniques.lookup.get(id).scope !== "beat"),
        );
    };
    choice.onchange = () => {
      stash();
      current = choice.selectedIndex;
      holder.replaceChildren();
      values = Techniques.panel(
        holder,
        [...beatIds, ...(saved[current] || [])],
        kind,
        current >= 0,
      );
    };
    choice.onchange();
    const error = node("small");
    content.append(error);
    action("Apply techniques", "check", () => {
      stash();
      function apply(target, scope, desired) {
        const before = Techniques.read(target, scope);
        for (const id of before)
          if (!desired.has(id)) Techniques.set(target, id, false);
        for (const id of desired)
          if (!before.includes(id)) Techniques.set(target, id);
      }
      try {
        doc.edit(() => {
          beat.notes.forEach((n, i) => apply(n, "note", saved[i]));
          if (kind === "drums") setDrums(track, beat, hits);
          apply(beat, "beat", beatIds);
        });
        modal.close();
      } catch (e) {
        modal.close();
        notice(e.message);
      }
    });
  };
}
