import {
  bindMoments,
  describeMark,
  showPoints,
  stopDictation,
  attachPoint,
  marker,
} from "./moments.js";
import { $, node, notice, action, modal, dialog, content } from "../ui.js";
import { request, json } from "../io.js";
import { catalog } from "../projects.js";
import { account, refreshAccount, showAccount } from "../account.js";
import { studioApi } from "../editor/studio.js";
import { player } from "../player.js";
import { practice } from "../practice.js";
import { referenceFor } from "../reference.js";
import { Techniques } from "../fx.js";
import { exercise } from "./proposals.js";
import { reviewProposal, fingerprint, fresh } from "./review.js";

const { api, pointer, doc } = studioApi;
const panel = $("assistant"),
  log = $("messages"),
  box = $("question"),
  toggle = $("askAI");
const chats = new Map();
let current;
function get(id) {
  if (!chats.has(id)) {
    let messages = [];
    try {
      messages = JSON.parse(localStorage.getItem("ask:" + id)) || [];
    } catch {}
    chats.set(id, {
      id,
      messages,
      files: [],
      marks: [],
      conversation: crypto.randomUUID(),
      draft: "",
    });
  }
  return chats.get(id);
}
function save(c) {
  if (c.forgotten) return;
  c.messages = c.messages.slice(-60);
  try {
    localStorage.setItem(
      "ask:" + c.id,
      JSON.stringify(
        c.messages.map(({ role, text, status }) => ({ role, text, status })),
      ),
    );
  } catch {
    notice("Chat history could not be saved.");
  }
}
function selection() {
  const [first, end] = player.passage();
  const last = api.playbackRange ? end : first;
  const track = pointer.position.track;
  return {
    first,
    last,
    track: track + 1,
    label:
      (doc.score.tracks[track].name || "Track " + (track + 1)) +
      " · " +
      (first === last ? "Bar " + first : "Bars " + first + "–" + last),
  };
}
function context() {
  if (panel.hidden) return;
  try {
    const text = selection().label;
    if ($("aiSelection").textContent !== text)
      $("aiSelection").textContent = text;
  } catch {
    $("aiSelection").textContent = "Loading…";
  }
}
function snapshot(c) {
  const score = doc.score;
  const project = {
    title: score.title,
    bars: score.masterBars.length,
    tempo: score.tempo,
    selection: selection(),
    speed: api.playbackSpeed,
    source: player.original ? "Original" : player.mixed ? "Mix" : "Synth",
    moments: c.marks,
    loop: api.isLooping,
    click: $("metro").ariaPressed === "true",
    attachments: c.files.map((f) => f.label),
    tracks: [],
    techniques: [...Techniques.lookup.keys()],
  };
  const tracks = score.tracks.map((t, trackIndex) => {
    const r = referenceFor(score, { trackIndex, first: 1, last: project.bars });
    project.tracks.push({
      number: trackIndex + 1,
      name: r.track,
      tuning: r.tuning,
      capo: r.capo,
      muted: t.playbackInfo.isMute,
      solo: t.playbackInfo.isSolo,
    });
    return r.bars;
  });
  if (c.files.some((f) => f.source) || (c.marks.length && player.linked))
    project.timestampsMs = player.times.map((t) => Math.round(t * 1000));
  return { project, tracks };
}
function scroll() {
  log.scrollTop = log.scrollHeight;
}
function message(text, kind = "") {
  const el = node("div", text, "chatLine " + kind);
  log.append(el);
  return el;
}
function applyPlayback(args) {
  const a = exercise(doc.score, args);
  if (practice.open()) practice.leave();
  player.pause();
  if (a.track !== undefined)
    pointer.set({ track: a.track - 1, bar: a.first - 1, beat: 0 });
  if (a.solo !== undefined) {
    if (player.original) player.useOriginal(false);
    for (const t of doc.score.tracks) {
      const solo = a.solo && t.index === pointer.position.track;
      if (t.playbackInfo.isSolo !== solo)
        $("tracks").children[t.index].querySelector('[title="Solo"]').click();
    }
  }
  if (a.speed !== undefined) {
    const v = a.speed + "×",
      speed = $("tabSpeed");
    if (![...speed.options].some((o) => o.value === v))
      speed.add(new Option(v, v));
    speed.value = v;
    speed.onchange();
  }
  if (a.click !== undefined && a.click !== ($("metro").ariaPressed === "true"))
    $("metro").click();
  if (args.first || args.last) player.setRange(a.first - 1, a.last - 1);
  if (a.loop !== undefined) player.setLoop(a.loop);
  if (a.play) $("tabPlay").click();
}
function render() {
  if (panel.hidden || !current) return;
  const c = current;
  log.replaceChildren();
  if (!c.messages.length) {
    const welcome = node("div", "", "aiWelcome");
    welcome.append(
      node("strong", "What would you like to work on?"),
      node("p", "Select bars in the tabs or ask about the current bar."),
    );
    for (const [text, prompt] of [
      [
        "Explain this passage",
        "Explain how to play the selected bars, including the fingering.",
      ],
      [
        "Simplify the fingering",
        "Propose easier fingering for this passage while keeping the melody and rhythm.",
      ],
      [
        "Set up a practice loop",
        "Loop the selected bars at 70% speed with a metronome.",
      ],
    ])
      action(
        text,
        "arrow-right",
        () => {
          box.value = c.draft = prompt;
          box.focus();
        },
        welcome,
      );
    log.append(welcome);
  }
  for (const m of c.messages) {
    const el = message(m.text, m.role);
    if (m.status) el.append(node("small", m.status));
    if (m.proposal && m.proposal.base !== doc.score) {
      delete m.proposal;
      m.status = "Score changed · Ask again to refresh";
    }
    if (m.proposal) {
      const p = m.proposal;
      const finish = (status) => {
        m.status = status;
        delete m.proposal;
        save(c);
        render();
      };
      const guarded = (fn) => () => {
        try {
          fresh(p);
          fn();
        } catch (e) {
          notice(e.message);
        }
      };
      if (p.actions.length)
        action(
          "Review changes",
          "pencil",
          guarded(() => reviewProposal(p, finish)),
          el,
        );
      if (p.controls.length)
        action(
          "Set up playback",
          "play",
          guarded(() => {
            for (const a of p.controls) applyPlayback(a);
            if (!p.actions.length) finish("Playback updated");
          }),
          el,
        );
    }
  }
  if (c.controller) message(c.progress || "Connecting…", "thinking");
  box.readOnly = !!c.controller;
  $("sendAI").hidden = !!c.controller;
  $("stopAI").hidden = !c.controller;
  $("clearAI").disabled = !!c.controller;
  $("attachAI").disabled = !!c.controller;
  $("aiAttachments").hidden = !c.files.length;
  $("aiAttachments").textContent = c.files.map((f) => f.label).join(" · ");
  $("aiPrivacy").textContent = c.files.length
    ? "Sends tabs + selected media"
    : "Sends tabs · ChatGPT quota";
  showPoints(c, render);
  $("dictate").disabled = !!c.controller;
  if (c.marks.length)
    $("aiPrivacy").textContent = c.files.some((f) => f.source)
      ? "Full video + tabs"
      : player.linked
        ? "Sends clips + tabs"
        : "Sends tabs + notes";
  context();
  scroll();
}
bindMoments(() => current, open, render);
function open() {
  if (
    !player.song ||
    $("tabsPage").hidden ||
    document.body.matches(".taking,.stage") ||
    modal.open
  )
    return;
  current = get(player.song.id);
  panel.hidden = false;
  toggle.setAttribute("aria-expanded", true);
  box.value = current.draft;
  render();
  box.focus();
}
function close() {
  if (panel.hidden) return false;
  stopDictation();
  current.draft = box.value;
  panel.hidden = true;
  toggle.setAttribute("aria-expanded", false);
  current = null;
  return true;
}
async function discuss(job, ref, correction) {
  open();
  if (!current) return;
  if (correction) {
    const c = current;
    if (c.controller) return;
    const valid = () => current === c && player.song?.id === c.id;
    if (
      !player.linked ||
      ref.trackIndex >= doc.score.tracks.length ||
      !correction.bar ||
      correction.bar > doc.score.masterBars.length
    ) {
      for (let n = 0; n < 40 && !player.linked && valid(); n++)
        await new Promise((r) => setTimeout(r, 75));
    }
    if (!valid()) return;
    if (
      !player.linked ||
      !correction.bar ||
      ref.trackIndex >= doc.score.tracks.length ||
      correction.bar > doc.score.masterBars.length
    ) {
      notice(
        "The original video or part is no longer linked. Select the passage to review.",
      );
      return;
    }
    player.pause();
    pointer.set({ track: ref.trackIndex, bar: correction.bar - 1, beat: 0 });
    player.setRange(correction.bar - 1, correction.bar - 1);
    const m = marker();
    m.comment = correction.observation;
    try {
      attachPoint(c, m);
    } catch (e) {
      notice(e.message);
      return;
    }
    box.value =
      "Verify this passage against the original. Propose a score correction only if supported.";
    render();
    box.focus();
    return;
  }
  current.files = [
    {
      id: job.id,
      mode: job.mode,
      label: "My take · " + ref.track + " · Bars " + ref.first + "–" + ref.last,
    },
  ];
  box.value =
    "What should I practice next in this take? Focus on " +
    ref.track +
    ", bars " +
    ref.first +
    "–" +
    ref.last +
    ".";
  render();
  box.focus();
  box.select();
}
export const assistant = { close, discuss };
$("viewport").addEventListener("contextmenu", (e) => {
  if (document.body.matches(".taking,.stage") || !api.tickCache) return;
  e.preventDefault();
  const selected = selection();
  dialog(selected.label);
  const suggest = (text, prompt) =>
    action(text, "sparkles", () => {
      modal.close();
      open();
      if (current && prompt) {
        box.value = prompt;
        box.select();
      }
    });
  suggest("Ask AI");
  suggest("Explain this passage", "How should I play these bars?");
  suggest(
    "Simplify",
    "Simplify this passage, preserving the melody. Propose the edits.",
  );
  suggest(
    "Improve fingering",
    "Make the fingering more comfortable without changing pitches.",
  );
  if (player.song.sourceId)
    action("Check against video", "video", () => {
      modal.close();
      open();
      if (!current) return;
      current.files = [
        { id: player.song.sourceId, source: true, label: "Original video" },
      ];
      box.value =
        "Check this passage against the attached video and propose corrections if needed.";
      render();
      box.focus();
    });
});
window.addEventListener("forgetSong", ({ detail: id }) => {
  const c = chats.get(id);
  if (c) {
    c.forgotten = true;
    c.controller?.abort();
    chats.delete(id);
  }
});
toggle.title = /Mac/.test(navigator.platform)
  ? "Ask AI (⌘J)"
  : "Ask AI (Ctrl+J)";
player.playback.addEventListener("song", () => $("markPins").replaceChildren());
toggle.onclick = () => {
  if (!close()) open();
};
$("closeAI").onclick = close;
$("record").addEventListener("click", close);
$("expand").addEventListener("click", close);
$("video").addEventListener("dblclick", close);
pointer.moved.on(context);
player.playback.addEventListener("bar", context);
api.playbackRangeChanged.on(context);
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.code === "KeyJ" && !$("tabsPage").hidden) {
    e.preventDefault();
    toggle.click();
  }
});
box.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!current.controller) $("askForm").requestSubmit();
  }
};
$("clearAI").onclick = () => {
  const c = current;
  dialog("Clear this conversation?");
  content.append(
    node(
      "p",
      "This removes the local chat and pending suggestions. Applied changes stay in your score.",
    ),
  );
  action("Clear chat", "trash-2", () => {
    localStorage.removeItem("ask:" + c.id);
    chats.delete(c.id);
    modal.close();
    open();
  });
};
$("attachAI").onclick = async () => {
  const c = current,
    source = player.song.sourceId;
  try {
    const recordings = (await catalog()).recordings
      .filter((t) => t.owner === c.id && ["take", "coach"].includes(t.mode))
      .slice(0, 12);
    if (c !== current) return;
    dialog("Attach to Ask AI");
    content.append(
      node(
        "p",
        "Selected videos and take notes will be shared with Codex on your next message. Choose up to four.",
      ),
    );
    const options = [];
    function option(file) {
      const label = node("label", file.label, "aiFile"),
        input = node("input");
      input.type = "checkbox";
      input.checked = c.files.some((f) => f.id === file.id);
      options.push({ file, input });
      label.prepend(input);
      content.append(label);
    }
    if (source) option({ source: true, id: source, label: "Original video" });
    for (const t of recordings)
      option({
        id: t.id,
        label:
          (t.mode === "coach" ? "Reviewed take" : "Take") +
          " · " +
          new Date(t.created).toLocaleString("en-US") +
          (t.first ? " · Bar " + t.first : ""),
        mode: t.mode,
      });
    if (!options.length)
      content.append(
        node(
          "p",
          "No recordings yet. Use Record in the player to create a take.",
        ),
      );
    action("Done", "check", () => {
      const files = options.filter((o) => o.input.checked).map((o) => o.file);
      if (files.length > 4) {
        content.append(node("p", "Select at most four videos."));
        return;
      }
      c.files = files;
      modal.close();
      render();
      box.focus();
    });
  } catch (e) {
    notice(e.message);
  }
};
async function poll(c, stop = false) {
  const r = await request("/ask/progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversation: c.conversation, stop }),
  });
  if (!r.ok || stop) return;
  const text = await r.json();
  if (!c.controller || !text) return;
  c.progress =
    text + " · " + Math.floor((performance.now() - c.started) / 1000) + "s";
  const el = log.querySelector(".thinking");
  if (c === current && el) el.textContent = c.progress;
}
$("stopAI").onclick = () => {
  poll(current, true).catch(() => {});
  current.controller?.abort();
};
$("askForm").onsubmit = async (e) => {
  e.preventDefault();
  const c = current,
    question =
      box.value.trim() ||
      (c?.marks.length
        ? "Check the marked moments. Explain each issue and propose only supported corrections."
        : "");
  if (!c || !question || c.controller || c.id !== player.song?.id) return;
  const controller = (c.controller = new AbortController());
  const base = doc.score,
    signature = fingerprint();
  let added = false,
    interval;
  c.progress = "Connecting…";
  c.started = performance.now();
  try {
    stopDictation();
    if (c.marks.length && c.revision !== base)
      throw Error("The score changed. Remove the old markers and mark again.");
    const data = snapshot(c),
      files = c.files.slice();
    const pending = c.messages.findLast((m) => m.proposal?.base === base);
    if (pending) data.project.pending = pending.proposal.actions;
    data.project.lastDecision = c.messages.findLast(
      (m) => m.role === "answer" && m.status,
    )?.status;
    render();
    if (!account?.loggedIn) await refreshAccount();
    if (controller.signal.aborted) return;
    if (!account?.loggedIn) {
      if (c === current) await showAccount();
      return;
    }
    for (const [i, f] of files.entries()) {
      if (f.source) continue;
      const review =
        f.mode === "coach"
          ? await json("/jobs/" + f.id + "/review.json")
          : null;
      const ref =
        review?.reference ?? (await json("/jobs/" + f.id + "/reference.json"));
      data.project.attachments[i] = {
        label: f.label,
        track: ref.track,
        first: ref.first,
        last: ref.last,
        speed: ref.speed,
        timeline: ref.timeline,
        summary: review?.summary,
        moments: review?.moments,
      };
    }
    if (controller.signal.aborted) return;
    const history = c.messages.slice(-12).map((m) => ({
      role: m.role,
      text: m.text.slice(0, 3000),
      status: m.status,
    }));
    c.messages.push({
      role: "user",
      text: question,
      status: [
        data.project.selection.label,
        ...files.map((f) => f.label),
        ...c.marks.map((m) => describeMark(m) + " " + m.comment),
      ].join(" · "),
    });
    const clipId =
      c.marks.length && player.linked && !files.some((f) => f.source)
        ? player.song.sourceId
        : null;
    added = true;
    c.draft = "";
    c.files = [];
    if (c === current) {
      box.value = "";
      render();
    }
    interval = setInterval(() => poll(c).catch(() => {}), 1400);
    const res = await request("/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        snapshot: data,
        conversation: c.conversation,
        history,
        media: files.map((f) => f.id),
        clipId,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw Error((await res.text()).slice(0, 500));
    const { answer, actions } = await res.json();
    if (player.song?.id === c.id) $("markPins").replaceChildren();
    const marks = c.marks;
    c.marks = [];
    const m = { role: "answer", text: answer || "Your suggestion is ready." };
    if (actions.length)
      m.proposal = {
        base,
        marks,
        signature,
        actions: actions.filter((a) => a.name !== "set_playback"),
        controls: actions
          .filter((a) => a.name === "set_playback")
          .map((a) => a.args),
      };
    if (m.proposal?.actions.length && pending) {
      pending.status = "Superseded";
      delete pending.proposal;
    }
    c.messages.push(m);
    if (
      !c.forgotten &&
      c !== current &&
      !document.body.classList.contains("taking")
    )
      notice("Ask AI replied · " + data.project.title);
  } catch (e) {
    c.conversation = crypto.randomUUID();
    c.messages.push({
      role: "error",
      text: controller.signal.aborted ? "Stopped." : e.message,
    });
    if (added && c === current && !box.value) box.value = question;
  } finally {
    clearInterval(interval);
    c.controller = null;
    save(c);
    if (c === current) render();
  }
};
