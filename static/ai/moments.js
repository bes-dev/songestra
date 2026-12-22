import { $, action, node, notice } from "../ui.js";
import { player, precise } from "../player.js";
import { studioApi } from "../editor/studio.js";
import { stage } from "../stage.js";
const { api, pointer, doc } = studioApi;
export function marker() {
  const range = player.active() ? null : api.playbackRange;
  const [first, last] = range
    ? player.passage()
    : [player.current + 1, player.current + 1];
  const start = range ? player.secondsAt(range.startTick) : player.now;
  const stop = range ? player.secondsAt(range.endTick) : start;
  const current = range ? range.startTick : player.tick;
  const bar = api.tickCache.getMasterBar(doc.score.masterBars[first - 1]);
  const beat =
    1 +
    ((current - bar.start) *
      doc.score.masterBars[first - 1].timeSignatureDenominator) /
      3840;
  const ms = (t) => Math.round(t * 1000);
  return {
    track: pointer.position.track + 1,
    first,
    last,
    beat: +beat.toFixed(2),
    ms: ms(start),
    endMs: ms(stop),
    clipStartMs: ms(Math.max(0, start - 2)),
    clipEndMs: ms(Math.min(player.end, stop + 3)),
    comment: "",
  };
}
export function attachPoint(c, point) {
  if (c.marks.length >= 8) throw Error("Send up to eight moments at a time.");
  if (point.clipEndMs - point.clipStartMs > 90000)
    throw Error("Select a passage shorter than 85 seconds.");
  if (c.marks.length && c.revision !== doc.score)
    throw Error("The score changed. Remove old markers and check again.");
  c.revision = doc.score;
  c.marks.push(point);
}
export function describeMark(m) {
  return (
    "Part " +
    m.track +
    " · Bar " +
    m.first +
    " · " +
    precise(m.ms / 1000) +
    (m.endMs !== m.ms ? " – " + precise(m.endMs / 1000) : "")
  );
}
export function showPoints(c, render) {
  const holder = $("aiPoints");
  holder.hidden = !c.marks.length;
  holder.replaceChildren();
  const pins = $("markPins");
  pins.replaceChildren();
  for (const point of c.marks) {
    const pin = node("i");
    pin.style.left = (100 * point.ms) / 1000 / Math.max(0.1, player.end) + "%";
    pins.append(pin);
  }
  for (const m of c.marks) {
    const row = node("div", "", "pointRow"),
      field = node("input");
    field.type = "text";
    field.placeholder = "Describe the issue or dictate…";
    field.maxLength = 500;
    field.value = m.comment;
    field.setAttribute("aria-label", "Comment for " + describeMark(m));
    field.oninput = () => (m.comment = field.value);
    const jump = action(
      describeMark(m),
      "locate-fixed",
      () => {
        player.pause();
        pointer.set({ track: m.track - 1 });
        player.seekSeconds(m.ms / 1000);
      },
      row,
    );
    const remove = action(
      "",
      "x",
      () => {
        c.marks.splice(c.marks.indexOf(m), 1);
        render();
      },
      row,
    );
    remove.ariaLabel = "Remove moment";
    remove.disabled = field.disabled = jump.disabled = !!c.controller;
    for (const b of [jump, remove]) b.type = "button";
    row.append(field);
    holder.append(row);
  }
}
export function bindMoments(getChat, open, render) {
  function add() {
    if (document.body.classList.contains("taking")) return;
    try {
      const point = marker();
      stage.close();
      let c = getChat();
      if (!c) {
        open();
        c = getChat();
      }
      if (!c || c.controller) return;
      attachPoint(c, point);
      render();
      const field = $("aiPoints").lastElementChild.querySelector("input");
      if (!player.active()) field.focus();
      else $("question").blur();
      $("aiPoints").scrollTop = $("aiPoints").scrollHeight;
    } catch (e) {
      notice(e.message);
    }
  }
  $("markMoment").title = "Check this moment (Shift+M)";
  $("markMoment").onclick = add;
  document.addEventListener(
    "keydown",
    (e) => {
      if (
        e.code === "KeyM" &&
        e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.repeat &&
        !e.target.matches("input,textarea,select") &&
        !$("tabsPage").hidden &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        add();
      }
    },
    true,
  );
}
let recognition;
export function stopDictation() {
  const r = recognition;
  recognition = null;
  r?.abort();
  $("dictate").textContent = "Dictate";
}
let target;
$("askForm").addEventListener("focusin", (e) => {
  if (e.target.matches("textarea,input[type=text]")) target = e.target;
});
$("dictate").onclick = () => {
  if (recognition) {
    recognition.stop();
    return;
  }
  const input = target?.isConnected ? target : $("question");
  input.focus();
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) {
    notice(
      "Use system dictation in the selected field. On Windows press Win + H. On Mac use the Dictation key.",
    );
    return;
  }
  if (
    !window.confirm(
      "Start dictation? Your browser may send speech to its recognition service. Review the text before sending.",
    )
  )
    return;
  player.pause();
  const r = (recognition = new Speech());
  r.lang = navigator.language;
  r.interimResults = false;
  r.onresult = (e) => {
    if (r !== recognition || !input.isConnected) return;
    input.value = (input.value + " " + e.results[0][0].transcript)
      .trim()
      .slice(0, input.maxLength);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  r.onerror = (e) => {
    if (e.error !== "aborted")
      notice("Dictation unavailable. Use system dictation or type a comment.");
  };
  r.onend = () => {
    if (recognition === r) stopDictation();
  };
  try {
    r.start();
    $("dictate").textContent = "Stop voice";
  } catch {
    stopDictation();
    notice("Use system dictation in the text field.");
  }
};
