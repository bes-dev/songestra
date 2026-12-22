import { library, sourceKey } from "./editor/library.js";
import { json, request, videoUrl } from "./io.js";
import { encodeGp } from "./gp.js";
import {
  estimateHarmonicaTiming,
  needsHarmonicaTiming,
} from "./harmonica-timing.js";

export const studies = [
  {
    id: "demo",
    title: "Amber Skies",
    artist: "Fingerstyle · 3 tracks",
    demo: true,
  },
  {
    id: "technique-study",
    title: "Touch & Tone",
    artist: "Guitar, bass & drums · 4 bars",
    demo: true,
  },
];
export const isTake = (j) => ["local", "coach", "take"].includes(j.mode);
const key = (id) => "player:" + id;
function read(name) {
  try {
    return JSON.parse(localStorage.getItem(name));
  } catch {
    return null;
  }
}
export const position = (id) => read(key(id)) || {};
export function remember(id, patch) {
  if (!id) return;
  try {
    localStorage.setItem(
      key(id),
      JSON.stringify({ ...position(id), ...patch, opened: Date.now() }),
    );
    localStorage.setItem("recentSong", id);
  } catch {}
}
export function attachHistory(songs, items) {
  const byId = new Map(songs.map((s) => [s.id, s]));
  const history = [];
  for (const item of items) {
    const legacy =
      item.sourceId === "demo"
        ? "video-demo"
        : item.sourceId
          ? "media-" + item.sourceId
          : null;
    let song = byId.get(item.projectId || legacy);
    if (!song && !item.projectId && !legacy && item.songTitle) {
      const matching = songs.filter((s) => s.title === item.songTitle);
      if (matching.length === 1) song = matching[0];
    }
    if (song) song.history.push(item);
    history.push({ ...item, owner: song?.id });
  }
  return history;
}
export async function catalog() {
  const [drafts, jobs] = await Promise.all([library.list(), json("/jobs")]);
  const ready = jobs.filter((j) => !j.error && j.stage === "ready");
  const list = new Map(studies.map((s) => [s.id, { ...s }]));
  list.set("video-demo", {
    id: "video-demo",
    title: "Amber Skies",
    artist: "Synced video · Acoustic guitar",
    sourceId: "demo",
    demo: true,
  });
  for (const j of ready.filter((j) => !isTake(j))) {
    const id = "media-" + j.id;
    list.set(id, {
      id,
      sourceId: j.id,
      title: j.title || j.label || "Untitled",
      artist: j.label !== j.title ? j.label : "",
      saved: j.created,
      summary: j.summary,
    });
  }
  for (const d of drafts) {
    const prev = list.get(d.name) || {};
    list.set(d.name, {
      ...prev,
      id: d.name,
      title: d.data.title || "Untitled",
      artist: d.data.artist || prev.artist,
      tracks: d.data.tracks,
      bars: d.data.barCount,
      saved: d.saved,
      draft: true,
      demo: false,
    });
  }
  const songs = [...list.values()].map((s) => ({
    ...s,
    position: position(s.id),
    history: [],
  }));
  const recordings = attachHistory(songs, ready.filter(isTake));
  songs.sort(
    (a, b) =>
      (b.position.opened || b.saved || 0) - (a.position.opened || a.saved || 0),
  );
  return {
    songs,
    recordings,
    last: songs.find((s) => s.id === localStorage.getItem("recentSong")),
  };
}
function mediaDuration(id) {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const finish = (duration) => {
      clearTimeout(timeout);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute("src");
      video.load();
      resolve(duration);
    };
    const timeout = setTimeout(() => finish(0), 1800);
    video.onloadedmetadata = () => finish(video.duration * 1000);
    video.onerror = () => finish(0);
    video.preload = "metadata";
    video.src = videoUrl(id);
  });
}

export async function openData(project) {
  const draft = await library.get(project.id);
  if (project.sourceId) {
    const base =
      project.sourceId === "demo" ? "/demo" : "/jobs/" + project.sourceId;
    const original = await json(base + "/score.json");
    const raw = read(sourceKey(project.sourceId)) || original;
    if (draft) return { bytes: draft.data.bytes, raw };
    let score = raw;
    if (needsHarmonicaTiming(raw)) {
      const [wave, duration] = await Promise.all([
        json(base + "/wave.json", { signal: AbortSignal.timeout(1800) }).catch(
          () => null,
        ),
        mediaDuration(project.sourceId),
      ]);
      score = estimateHarmonicaTiming(raw, wave, duration);
    }
    return { bytes: encodeGp(score), raw };
  }
  if (draft) return { bytes: draft.data.bytes };
  if (project.id === "demo")
    return { bytes: await (await fetch("/demo/amber.gp")).arrayBuffer() };
  if (project.id === "technique-study")
    return { bytes: encodeGp(await json("/demo/techniques.json")) };
  throw Error("This song is no longer available.");
}
export async function removeJob(id) {
  const res = await request("/jobs/" + id, { method: "DELETE" });
  if (!res.ok && res.status !== 404)
    throw Error("Could not remove this item. Check that the job has finished.");
}
export async function removeSong(s) {
  if (s.sourceId && s.sourceId !== "demo") await removeJob(s.sourceId);
  if (s.draft) await library.remove(s.id);
  if (s.sourceId) localStorage.removeItem(sourceKey(s.sourceId));
  localStorage.removeItem(key(s.id));
  window.dispatchEvent(new CustomEvent("forgetSong", { detail: s.id }));
  localStorage.removeItem("ask:" + s.id);
  if (localStorage.getItem("recentSong") === s.id)
    localStorage.removeItem("recentSong");
}
