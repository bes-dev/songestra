import assert from "node:assert/strict";
import { videoUrl, isDesktop } from "../static/io.js";

assert.equal(isDesktop, false);
assert.equal(videoUrl("demo"), "/demo/video.mp4");
assert.equal(videoUrl("job"), "/jobs/job/video.mp4");
globalThis.songestraDesktop = { session: "fixture", header: "x-songestra" };
const native = await import("../static/io.js?native");
assert(native.isDesktop);
assert.equal(native.videoUrl("demo"), "/demo/video.mp4");
assert.equal(native.videoUrl("job"), "/jobs/job/video.mp4?fixture");
globalThis.fetch = async (url, { headers }) => {
  assert.equal(url, "/jobs");
  assert.equal(headers.get("x-songestra"), "fixture");
  assert.equal(headers.get("x-mode"), "take");
  return Response.json({ ok: true });
};
await native.request("/jobs", { headers: { "x-mode": "take" } });
