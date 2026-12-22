import assert from "node:assert/strict";
import { atTick, atTime } from "../static/timeline.js";
import { attachHistory } from "../static/projects.js";
const args = [[0, 3840, 7680], [1, 4.2, 7.1], 11520, 10.8];
for (const t of [0, 1510, 3840, 7680, 11040]) {
  const { seconds } = atTick(t, ...args);
  assert.ok(Math.abs(atTime(seconds, ...args).tick - t) < 1e-6);
}
assert.equal(atTime(0, ...args).tick, 0);
const songs = [
  { id: "one", title: "Blue", history: [] },
  { id: "media-v", title: "Blue", history: [] },
];
const recordings = attachHistory(songs, [
  { projectId: "one" },
  { sourceId: "v" },
  { songTitle: "Blue" },
  { projectId: "missing", songTitle: "Blue" },
]);
assert.deepEqual(
  recordings.map((r) => r.owner),
  ["one", "media-v", undefined, undefined],
);
assert.ok(songs.every((s) => s.history.length === 1));
const { compareTime } = await import("../static/timeline.js");
const ref = {
  timeline: [
    [4000, 2],
    [8000, 3],
  ],
  sourceTimesMs: [0, 3000, 6000, 9000],
};
assert.equal(compareTime(ref, 6, 12, 10), 4.5);
assert.equal(compareTime(ref, 4.5, 12, 10, true), 6);
assert.equal(compareTime(ref, 1, 12, 10), 3);
const { scoreClock } = await import("../static/timeline.js");
const clock = scoreClock(
  [
    { start: 0, end: 3840, tempoChanges: [{ tick: 0, tempo: 120 }] },
    {
      start: 3840,
      end: 7680,
      tempoChanges: [
        { tick: 3840, tempo: 60 },
        { tick: 5760, tempo: 120 },
      ],
    },
    { start: 7680, end: 11520, tempoChanges: [] },
  ],
  120,
);
assert.equal(clock.elapsed(3840), 2);
assert.equal(clock.elapsed(5760), 4);
assert.equal(clock.elapsed(7680), 5);
assert.equal(clock.ticks(5), 7680);
assert.equal(clock.bar(3840).start, 3840);
assert.equal(clock.elapsed(clock.end), 7);
const { createFollower } = await import("../static/follower.js");
let visible = true,
  plays = 0,
  seeks = 0;
const media = {
  t: 0,
  playbackRate: 1,
  seeking: false,
  get currentTime() {
    return this.t;
  },
  set currentTime(v) {
    this.t = v;
    seeks++;
  },
  pause() {
    this.paused = true;
  },
  play() {
    plays++;
    this.paused = false;
    return Promise.resolve();
  },
};
const follower = createFollower(media, () => visible);
follower.seek(24);
for (let i = 0; i < 80; i++) {
  media.t = 24 + i / 40;
  follower.chase(24 + i / 40, 1);
}
assert.equal(plays, 1);
assert.equal(seeks, 1);
follower.chase(24, 0.75);
assert.equal(seeks, 2);
visible = false;
follower.chase(25, 0.75);
assert.ok(media.paused);
