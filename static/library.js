import { videoUrl } from "./io.js";
import {
  $,
  node,
  dialog,
  modal,
  content,
  action,
  deleteControl,
  notice,
} from "./ui.js";
import { catalog, removeSong, removeJob } from "./projects.js";
import { studioApi } from "./editor/studio.js";
const type = (s) => (s.sourceId ? "Video + tabs" : s.draft ? "Tabs" : "Study");
const stamp = (t) =>
  new Date(t).toLocaleString("en", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const takeLabel = (s) =>
  ({ coach: "Feedback", take: "Take", local: "Video" })[s.mode];
function item(title, description, icon, click) {
  const row = node("div", "", "entry songRow");
  const button = action("", icon, click, row);
  const copy = node("span");
  copy.append(node("b", title), node("small", description));
  button.append(copy);
  return row;
}
function takeRow(t, open, onRemove) {
  const range = t.first
    ? "Bars " + t.first + "–" + t.last + " · " + Math.round(t.speed * 100) + "%"
    : "";
  const row = item(
    t.title || t.label || takeLabel(t),
    [takeLabel(t), t.track, range, stamp(t.created)]
      .filter(Boolean)
      .join(" · "),
    t.mode === "coach" ? "graduation-cap" : "video",
    () => open(t),
  );
  row.dataset.job = t.id;
  deleteControl(
    row,
    takeLabel(t).toLowerCase() + " " + (t.title || ""),
    async () => {
      await removeJob(t.id);
      onRemove?.(t);
    },
  );
  return row;
}
function songMeta(s) {
  return (
    [s.artist, s.tracks && s.tracks + " tracks", s.bars && s.bars + " bars"]
      .filter(Boolean)
      .join(" · ") || type(s)
  );
}
export function bindLibrary({ open, openRecording, removed }) {
  let data,
    recordings = false,
    revision = 0;
  const search = $("librarySearch");
  function card(s) {
    const resume = $("resume");
    resume.hidden = !s;
    resume.replaceChildren();
    if (!s) return;
    const panel = node("div", "", "resumeCopy");
    panel.append(
      node(
        "small",
        s.position.opened
          ? "CONTINUE PLAYING"
          : s.demo
            ? "FEATURED STUDY"
            : "RECENTLY ADDED",
      ),
      node("h2", s.title),
      node("p", songMeta(s)),
    );
    action(
      s.position.bar ? "Resume at bar " + (s.position.bar + 1) : "Open song",
      "play",
      () => open(s),
      panel,
    );
    const art = node("div", "", "resumeArt");
    art.setAttribute("aria-hidden", "true");
    if (s.sourceId) {
      const cover = node("video");
      cover.muted = true;
      cover.preload = "metadata";
      cover.playsInline = true;
      cover.src = videoUrl(s.sourceId) + "#t=0.1";
      art.append(cover);
    } else art.append(node("span", "𝄞"));
    resume.append(art, panel);
  }
  function render() {
    if (!data) return;
    const q = search.value.toLowerCase().trim();
    const list = $("catalog");
    list.replaceChildren();
    $("allSongs").setAttribute("aria-pressed", !recordings);
    $("recordings").setAttribute("aria-pressed", recordings);
    $("samples").hidden = recordings || !!q || !$("examples").childElementCount;
    $("resume").hidden = recordings || !!q || !$("resume").childElementCount;
    if (recordings) {
      for (const t of data.recordings) {
        if (
          ![t.title, t.songTitle, t.track, t.label]
            .join(" ")
            .toLowerCase()
            .includes(q)
        )
          continue;
        list.append(takeRow(t, openRecording, () => refresh()));
      }
    } else {
      for (const s of data.songs) {
        if (s.demo && !q && !s.position.opened) continue;
        if (![s.title, s.artist, s.summary].join(" ").toLowerCase().includes(q))
          continue;
        const row = item(
          s.title,
          songMeta(s),
          s.sourceId ? "video" : "music-2",
          () => open(s),
        );
        row.dataset.project = s.id;
        row.append(node("span", type(s), "fileKind"));
        if (s.saved) row.append(node("small", stamp(s.saved), "itemDate"));
        const count = s.history.filter((t) => t.mode === "take").length;
        if (s.history.length)
          action(
            count ? count + (count === 1 ? " take" : " takes") : "Feedback",
            "history",
            () => history(s.id),
            row,
          );
        if (!s.demo)
          deleteControl(
            row,
            (s.sourceId ? "song and source video “" : "song “") +
              s.title +
              "” (saved takes stay in Recordings)",
            async () => {
              await removeSong(s);
              removed(s.id);
              await refresh();
            },
          );
        list.append(row);
      }
    }
    if (!list.children.length)
      list.append(
        node(
          "p",
          q
            ? "No matches. Try a different title."
            : recordings
              ? "Record a take from any song to see it here."
              : "Open tabs, start a new score or try a study below.",
          "empty",
        ),
      );
  }
  async function refresh() {
    const version = ++revision;
    try {
      await studioApi.store();
      const next = await catalog();
      if (version !== revision) return;
      data = next;
      card(
        data.last ||
          data.songs.find((s) => !s.demo) ||
          data.songs.find((s) => s.id === "video-demo"),
      );
      $("examples").replaceChildren();
      for (const s of data.songs.filter((s) => s.demo && !s.position.opened)) {
        const example = item(
          s.sourceId ? "Amber Skies · Video" : s.title,
          s.artist,
          s.sourceId ? "video" : "guitar",
          () => open(s),
        );
        $("examples").append(example);
      }
      render();
    } catch (e) {
      notice("Could not load library. " + e.message);
    }
  }
  async function history(id) {
    const s = (await catalog()).songs.find((s) => s.id === id);
    dialog(s?.title || "Recordings");
    if (!s?.history.length)
      content.append(node("p", "No takes yet. Choose Record in the player."));
    for (const t of s?.history || [])
      content.append(
        takeRow(
          t,
          (job) => {
            modal.close();
            openRecording(job);
          },
          () => refresh(),
        ),
      );
    if (s)
      action("Record a take", "camera", async () => {
        modal.close();
        if (await open(s)) $("record").click();
      });
  }
  $("allSongs").onclick = () => {
    recordings = false;
    render();
  };
  $("recordings").onclick = () => {
    recordings = true;
    render();
  };
  search.oninput = render;
  return {
    refresh,
    history,
    async home() {
      recordings = false;
      search.value = "";
      await refresh();
    },
  };
}
