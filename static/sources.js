import { node, dialog, modal, content, action } from "./ui.js";

const formats = {
  video: [
    "mp4",
    "m4v",
    "mov",
    "webm",
    "mkv",
    "avi",
    "mpeg",
    "mpg",
    "mts",
    "3gp",
  ],
  audio: ["mp3", "m4a", "wav", "flac", "ogg", "aac", "opus"],
  image: ["jpg", "jpeg", "png", "webp"],
  pdf: ["pdf"],
  score: [
    "gp",
    "gp3",
    "gp4",
    "gp5",
    "gpx",
    "xml",
    "mxl",
    "musicxml",
    "cap",
    "capx",
    "alphatex",
    "txt",
  ],
};
function type(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  return (
    Object.keys(formats).find((k) => formats[k].includes(ext)) ||
    ["video", "audio"].find((k) => file.type.startsWith(k + "/"))
  );
}
const isVideo = (s) => s.kind === "video" || s.kind === "youtube";
export function isReference(file) {
  return ["pdf", "audio", "image", "score"].includes(type(file));
}
async function uploadFile(s) {
  if (s.kind !== "score" || /\.(txt|alphatex)$/i.test(s.name)) return s.file;
  const bytes = await s.file.arrayBuffer();
  const worker = new Worker("/score-worker.js");
  try {
    const text = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) =>
        data.text
          ? resolve(data.text)
          : reject(Error(s.name + " · " + data.error));
      worker.onerror = () => reject(Error("Could not read " + s.name));
      worker.postMessage(bytes, [bytes]);
    });
    return new Blob([text], { type: "text/plain" });
  } finally {
    worker.terminate();
  }
}
export async function makeBatch(sources, mode, label, description) {
  if (!sources.length || !isVideo(sources[0]))
    throw Error("Choose a main video.");
  const form = new FormData();
  form.append(
    "manifest",
    JSON.stringify({
      mode,
      label,
      description,
      sources: sources.map(({ kind, name, url }) => ({ kind, name, url })),
    }),
  );
  for (const s of sources)
    if (s.file) form.append("file", await uploadFile(s), "input");
  return form;
}
export function sourceDialog(files, submit) {
  dialog("New transcription");
  const list = node("div", "", "sourceList");
  const message = node("small", "", "sourceError");
  message.setAttribute("role", "alert");
  const picker = node("input");
  picker.type = "file";
  picker.multiple = true;
  picker.hidden = true;
  picker.accept = Object.values(formats)
    .flat()
    .map((x) => "." + x)
    .join(",");
  const label = node("input");
  label.placeholder = "Song name (optional)";
  label.maxLength = 120;
  label.setAttribute("aria-label", "Song name");
  const description = node("textarea");
  description.rows = 2;
  description.maxLength = 600;
  description.placeholder =
    "Notes for the transcription, e.g. “Use the PDF for rhythm and the second video for fingering.”";
  description.setAttribute("aria-label", "Transcription notes");
  const modes = node("select");
  modes.setAttribute("aria-label", "Arrangement");
  for (const [id, title] of [
    ["auto", "Auto-detect instruments"],
    ["solo", "Solo guitar"],
    ["band", "Split for practice"],
  ])
    modes.add(new Option(title, id));
  modes.id = "batchMode";

  const url = node("input");
  url.type = "url";
  url.placeholder = "Paste a YouTube link";
  url.setAttribute("aria-label", "YouTube link");
  const addRow = node("div", "", "row");
  addRow.append(url);
  const sources = [];
  const addLink = () => {
    const link = url.value.trim();
    if (!link) return true;
    try {
      const u = new URL(link);
      if (
        ![
          "www.youtube.com",
          "youtube.com",
          "m.youtube.com",
          "youtu.be",
        ].includes(u.hostname) ||
        !["https:", "http:"].includes(u.protocol)
      )
        throw Error();
    } catch {
      message.textContent = "Enter a YouTube video URL.";
      return false;
    }
    if (sources.length >= 8) {
      message.textContent = "Up to 8 sources.";
      return false;
    }
    if (sources.some((s) => s.url === link)) {
      message.textContent = "This link is already in the list.";
      return false;
    }
    sources.push({ name: link, kind: "youtube", url: link });
    url.value = "";
    render();
    return true;
  };
  action("Add", "plus", addLink, addRow);
  url.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addLink();
    }
  };
  function addFiles(items) {
    let warning = "";
    for (const file of items) {
      const kind = type(file);
      if (!kind) {
        warning = "Unsupported file: " + file.name;
        continue;
      }
      if (
        file.size >
        (["video", "audio"].includes(kind) ? 300 : 32) * 1024 * 1024
      ) {
        warning = "File too large: " + file.name;
        continue;
      }
      if (sources.length >= 8) {
        warning = "Up to 8 sources.";
        break;
      }
      if (
        !sources.some(
          (s) =>
            s.name === file.name &&
            s.file?.size === file.size &&
            s.file?.lastModified === file.lastModified,
        )
      )
        sources.push({ kind, name: file.name, file });
    }
    render();
    message.textContent = warning;
  }
  const choose = action("Add files", "upload", () => picker.click(), addRow);
  picker.onchange = () => {
    addFiles(picker.files);
    picker.value = "";
  };
  const drop = node("div", "", "sourceDrop");
  drop.append(list, addRow, picker);
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add("over");
  };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    drop.classList.remove("over");
    addFiles(e.dataTransfer.files);
  };
  content.append(
    node(
      "p",
      "One set of tabs. The main video sets the timing. Use the other sources to check notes, rhythm or fingering.",
    ),
    drop,
    label,
    description,
    modes,
    message,
    node(
      "small",
      "Up to 8 sources · 1 GB total. Media up to 10 min / 300 MB each. Scores, images and PDFs up to 32 MB each. PDF uses the first 32 pages. Codex will analyze the selected material.",
    ),
  );
  const send = action("Add to queue", "arrow-right", async () => {
    if (!addLink()) return;
    if (sources.reduce((sum, s) => sum + (s.file?.size || 0), 0) > 1000000000) {
      message.textContent = "Choose less than 1 GB of files.";
      return;
    }
    send.disabled = choose.disabled = true;
    send.textContent = "Preparing sources…";
    drop.inert = true;
    try {
      const form = await makeBatch(
        sources,
        modes.value,
        label.value.trim() || sources[0]?.name?.slice(0, 120) || "",
        description.value.trim(),
      );
      if (!send.isConnected || !modal.open) return;
      send.textContent = "Adding to queue…";
      if ((await submit(form, false, modes.value)) && send.isConnected)
        modal.close();
    } catch (e) {
      message.textContent = e.message;
    } finally {
      drop.inert = false;
      send.disabled = choose.disabled = false;
      send.textContent = "Add to queue";
    }
  });
  send.classList.add("primary");
  function render() {
    message.textContent = "";
    const main = sources.findIndex(isVideo);
    if (main > 0) sources.unshift(sources.splice(main, 1)[0]);
    list.replaceChildren();
    if (!sources.length)
      list.append(
        node("p", "Drop videos, audio, GP, MusicXML, PDF or images here."),
      );
    for (const [i, s] of sources.entries()) {
      const row = node("div", "", "sourceRow");
      const text = node("div");
      text.append(
        node("strong", s.name),
        node(
          "small",
          !i && isVideo(s)
            ? "Main video"
            : s.kind.toUpperCase() + " · Reference",
        ),
      );
      row.append(text);
      if (i && isVideo(s))
        action(
          "Set main",
          "video",
          () => {
            sources.unshift(...sources.splice(i, 1));
            render();
          },
          row,
        );
      action(
        "",
        "x",
        () => {
          sources.splice(i, 1);
          render();
        },
        row,
      ).setAttribute("aria-label", "Remove " + s.name);
      list.append(row);
    }
  }

  addFiles(files);
  if (url.value) addLink();
  if (!sources.length) url.focus();
  else label.focus();
}
