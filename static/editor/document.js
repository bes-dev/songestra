import { emitter } from "./emitter.js";

const { JsonConverter } = alphaTab.model;
const HISTORY_LIMIT = 200;
const DERIVED_LINKS = [
  "tieOrigin",
  "tieDestination",
  "hammerPullOrigin",
  "hammerPullDestination",
  "slideOrigin",
  "slideTarget",
];
const SLUR_LINKS = ["slurOrigin", "slurDestination"];

// Links between notes are saved by note id and would point to notes an edit has removed.
// Ties, hammer-ons and slides are rebuilt from the note flags; slurs are kept while both ends exist.
function unlink(score) {
  const notes = score.tracks
    .flatMap((t) => t.staves)
    .flatMap((s) => s.bars)
    .flatMap((b) => b.voices)
    .flatMap((v) => v.beats)
    .flatMap((b) => b.notes);
  const alive = new Set(notes);
  for (const note of notes) {
    for (const link of DERIVED_LINKS) note[link] = null;
    for (const link of SLUR_LINKS)
      if (!alive.has(note[link]) || note.isTieDestination) note[link] = null;
  }
}

// Holds the score and its undo history. Every change goes through a JSON round trip,
// so edits may leave derived model state (indexes, lookups, neighbours) stale: it is rebuilt from scratch.
export function createDocument(settings) {
  const changed = emitter();
  const undone = [];
  const redone = [];
  let score;
  let snapshot;

  const set = (next) => {
    snapshot = next;
    score = JsonConverter.jsObjectToScore(next, settings);
    changed.emit(score);
  };
  // A change the model cannot be rebuilt from is rolled back.
  const commit = (next) => {
    const before = snapshot;
    unlink(next);
    try {
      set(JsonConverter.scoreToJsObject(next));
    } catch (error) {
      set(before);
      throw error;
    }
    undone.push(before);
    if (undone.length > HISTORY_LIMIT) undone.shift();
    redone.length = 0;
  };
  const step = (from, to) => {
    if (!from.length) return;
    to.push(snapshot);
    set(from.pop());
  };

  return {
    get score() {
      return score;
    },
    get isEdited() {
      return undone.length > 0;
    },
    changed,
    load(next) {
      undone.length = redone.length = 0;
      set(JsonConverter.scoreToJsObject(next));
    },
    replace: commit,
    edit(mutate) {
      try {
        mutate(score);
      } catch (error) {
        set(snapshot);
        throw error;
      }
      commit(score);
    },
    undo: () => step(undone, redone),
    redo: () => step(redone, undone),
  };
}
