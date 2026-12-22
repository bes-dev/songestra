import assert from "node:assert/strict";
import { guardSound } from "../static/sound.js";

globalThis.alphaTab = {
  PlayerMode: { Disabled: 0 },
  PlayerOutputMode: { WebAudioScriptProcessor: 1 },
  synth: { PlayerState: { Playing: 1 } },
};
globalThis.window = new EventTarget();
globalThis.document = new EventTarget();
const event = () => {
  const handlers = [];
  return {
    on: (f) => handlers.push(f),
    emit: (e) => handlers.forEach((f) => f(e)),
  };
};
const mediaContext = () =>
  Object.assign(new EventTarget(), { state: "running" });
const range = { startTick: 960, endTick: 1920 };
const api = {
  player: { output: { context: mediaContext() } },
  settings: { player: { playerMode: 2, outputMode: 0 } },
  score: {},
  playerState: 0,
  tickPosition: 1440,
  playbackRange: range,
  playbackSpeed: 0.65,
  isLooping: true,
  masterVolume: 0.5,
  metronomeVolume: 0.4,
  isReadyForPlayback: true,
  playerPositionChanged: event(),
  playerStateChanged: event(),
  playerReady: event(),
  pause() {
    this.playerState = 0;
    this.playerStateChanged.emit();
  },
  updateSettings() {
    if (this.settings.player.playerMode === 0) {
      this.player.output.context = null;
    } else {
      this.player.output.context = mediaContext();
      this.isReadyForPlayback = true;
      this.playerReady.emit();
    }
  },
};
let tick;
const notices = [];
guardSound(api, {
  report: (text) => notices.push(text),
  rememberTick: (value) => (tick = value),
});
api.playerState = 1;
api.playerStateChanged.emit();
// The clock never advances despite a running context and Playing state.
await new Promise((resolve) => setTimeout(resolve, 2580));
assert.equal(api.playerState, 0);
assert.equal(api.settings.player.outputMode, 1);
assert.equal(tick, 1440);
assert.equal(api.playbackRange, range);
assert.equal(api.isLooping, true);
assert.equal(api.playbackSpeed, 0.65);
assert.equal(api.masterVolume, 0.5);
assert.equal(api.metronomeVolume, 0.4);
assert.match(notices.at(-1), /Audio restored/);
