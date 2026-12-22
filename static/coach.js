import { compareTime } from "./timeline.js";

import { $, time, node, notice, action } from "./ui.js";
import { videoUrl, request, json } from "./io.js";
import { barForMoment, momentBar, takePayload } from "./reference.js";
let submit, practice, page, reference, pending, openSource;
const compare = $("comparisonVideo");

export function bindCoach(send, session, navigate, source) {
  practice = session;
  openSource = source;
  page = navigate;
  submit = send;
}
const take = $("take");
let clip, objectURL, takeId;
const intro = $("feedback").innerHTML;
function resetTake() {
  if (objectURL) URL.revokeObjectURL(objectURL);
  objectURL = clip = takeId = null;
  reference = pending = null;
  $("target").hidden = true;
  $("discuss").hidden = true;
  compare.pause();
  compare.removeAttribute("src");
  compare.load();
  compare.hidden = true;
  take.hidden = false;
  $("shareSource").hidden = true;
  $("compare").hidden = true;
  $("includeOriginal").checked = false;
  $("hearOriginal").setAttribute("aria-pressed", false);
  $("hearTake").setAttribute("aria-pressed", true);
  $("reviewTitle").textContent = "Review take";
  $("reviewBar").hidden = true;
  take.removeAttribute("src");
  take.load();
  $("review").hidden = false;
  $("review").textContent = "Get AI feedback";
  $("review").disabled = true;
  $("hint").hidden = false;
  $("privacy").hidden = false;
  $("shareSource").hidden = true;
  $("feedback").innerHTML = intro;
}
function preview(f) {
  resetTake();
  clip = f;
  objectURL = URL.createObjectURL(f);
  take.src = objectURL;
  take.controls = true;
  take.muted = false;
  $("hint").hidden = true;
  $("review").disabled = false;
}
$("chooseTake").onclick = () => $("file").click();
export async function saveTake(file, { reference, gp }) {
  const { body, headers } = takePayload(file, reference, gp);
  const res = await request("/jobs", {
    method: "POST",
    headers: { "x-mode": "take", ...headers },
    body,
  });
  if (!res.ok) throw Error(await res.text());
  const { id } = await res.json();
  for (;;) {
    const status = await json("/jobs/" + id + "/status.json");
    if (status.error) throw Error(status.stage);
    if (status.stage === "ready") return id;
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
}
async function savePractice() {
  const original = clip;
  $("review").disabled = true;
  try {
    const id = await saveTake(original, pending);
    if (clip !== original) return;
    takeId = id;
    if (reference?.imported) take.src = videoUrl(id);
    pending = null;
    notice("Take saved in Library. Get feedback when you’re ready.");
  } catch (e) {
    notice("Could not save your take. " + e.message);
  } finally {
    if (clip === original) $("review").disabled = !(clip || takeId);
  }
}
$("sourceVideo").onclick = () => openSource(reference);
function switchAudio(toSource, at) {
  const target = toSource ? compare : take;
  const other = toSource ? take : compare;
  const nextTime =
    at ??
    (target.hidden
      ? compareTime(
          reference,
          other.currentTime,
          take.duration,
          compare.duration,
          !toSource,
        )
      : target.currentTime);
  other.pause();
  target.hidden = false;
  other.hidden = true;
  target.playbackRate = toSource ? reference.speed : 1;
  if (Number.isFinite(nextTime)) target.currentTime = nextTime;
  target.play().catch(() => notice("Could not play this recording."));
  $("hearTake").setAttribute("aria-pressed", !toSource);
  $("hearOriginal").setAttribute("aria-pressed", toSource);
}
$("hearOriginal").onclick = () => switchAudio(true);
$("hearTake").onclick = () => switchAudio(false);
compare.ontimeupdate = () => {
  if (!reference || compare.hidden) return;
  $("reviewBar").textContent =
    "Bar " +
    barForMoment(
      reference,
      1000 *
        compareTime(
          reference,
          compare.currentTime,
          take.duration,
          compare.duration,
          true,
        ),
    );
};
take.ontimeupdate = () => {
  if (!reference || !compare.hidden) return;
  const ms = take.currentTime * 1000;
  $("reviewBar").textContent =
    ms < (reference.timeline[0]?.[0] ?? 0) && reference.countIn
      ? "Count-in"
      : "Bar " + barForMoment(reference, ms);
};
function showTarget() {
  $("target").hidden = !reference;
  if (!reference) return;
  $("sourceVideo").hidden = !reference.sourceId;
  $("shareSource").hidden =
    !reference.sourceId || reference.sourceId === "demo" || $("review").hidden;
  $("compare").hidden =
    !reference.sourceId ||
    !reference.sourceTimesMs?.length ||
    !reference.timeline.length;
  if (!$("compare").hidden) {
    const id = reference.sourceId;
    compare.src = videoUrl(id);
    $("includeOriginal").parentElement.hidden =
      id === "demo" || $("review").hidden;
  }
  $("reviewTitle").textContent = reference.title;
  $("reviewBar").hidden = !reference.timeline.length;
  take.ontimeupdate();
  $("targetTitle").textContent = reference.track;
  $("targetInfo").textContent =
    (reference.first === reference.last
      ? "Bar " + reference.first
      : "Bars " + reference.first + "–" + reference.last) +
    " · " +
    Math.round(reference.speed * 100) +
    "% · " +
    Math.round(reference.bars[0].bpm * reference.speed) +
    " BPM";
}
async function retry(bar) {
  try {
    const id = takeId,
      ref = reference,
      local = pending;
    take.pause();
    if (!page("studio")) return;
    await practice.restore(id, ref, bar, local?.gp);
  } catch (e) {
    notice(e.message);
  }
}
$("tryAgain").onclick = () => retry();
$("review").onclick = async () => {
  take.pause();
  compare.pause();
  if (reference) {
    if (pending) await savePractice();
    if (!pending && takeId) {
      const queued = await submit(null, false, "coach", {
        "x-take-id": takeId,
        ...($("includeOriginal").checked ? { "x-compare": "yes" } : {}),
      });
      if (queued) {
        $("review").disabled = true;
        $("review").textContent = "Feedback queued";
      }
    }
    return;
  }
  const file = clip || (await (await request(take.src)).blob());
  await submit(file, false, "coach");
};
async function openTake(id, mode) {
  resetTake();
  takeId = id;
  take.src = videoUrl(id);
  take.controls = true;
  take.muted = false;
  $("hint").hidden = true;
  $("review").disabled = mode === "coach";
  if (mode === "take") {
    const ref = await json("/jobs/" + id + "/reference.json");
    if (takeId !== id) return;
    reference = ref;
    showTarget();
    showPassage();
    return;
  }
  if (mode === "local") {
    showLocal();
    return;
  }
  const result = await json("/jobs/" + id + "/review.json");
  if (id !== takeId) return;
  reference = result.reference;
  $("review").hidden = true;
  $("privacy").hidden = true;
  showTarget();
  renderReview(result);
}
function showLocal() {
  const feedback = $("feedback");
  feedback.replaceChildren(
    node("h2", "Local video"),
    node(
      "p",
      "This video stays on your device. Choose a part to transcribe or request a lesson.",
    ),
  );
  for (const [text, kind] of [
    ["Auto-detect instruments", "auto"],
    ["Split for practice", "band"],
    ["Transcribe solo guitar", "solo"],
  ])
    action(
      text,
      "music-2",
      async () =>
        submit(clip || (await (await request(take.src)).blob()), false, kind),
      feedback,
    );
}
function renderReview(result) {
  const feedback = $("feedback");
  feedback.replaceChildren(node("h2", result.title), node("p", result.summary));
  for (const item of result.strengths)
    feedback.append(node("p", item, "positive"));
  for (const m of result.moments) {
    const links = node("div", "", "momentLinks");
    feedback.append(links);
    action(
      time(m.ms / 1000) + " · Replay",
      "play",
      () => {
        switchAudio(false, m.ms / 1000);
      },
      links,
    );
    if (reference) {
      const bar = momentBar(reference, m);
      if (m.cause) {
        links.append(
          node(
            "small",
            {
              performance: "Playing",
              score: "Check transcription",
              unclear: "Uncertain",
            }[m.cause] || "",
          ),
        );
      }
      if (m.cause !== "performance" && reference.sourceId)
        action(
          "Check score · Bar " + bar,
          "sparkles",
          () =>
            $("discuss").onclick({
              correction: { bar, observation: m.observation },
            }),
          links,
        );
      if (m.cause !== "score")
        action("Practice bar " + bar, "music-2", () => retry(bar), links);
    }
    feedback.append(node("p", m.observation), node("strong", m.exercise));
  }
  feedback.append(node("h3", "Next practice session"));
  result.practice.forEach((s, i) =>
    feedback.append(node("p", i + 1 + ". " + s)),
  );
}

export {
  take,
  reference,
  compare,
  clip,
  takeId,
  resetTake,
  preview,
  openTake,
  showLocal,
};

function showPassage() {
  const box = $("feedback");
  box.replaceChildren(node("h2", "Review your take"));
  const anchors = reference.timeline;
  if (anchors.length) {
    box.append(
      node(
        "p",
        "Choose a bar to hear your take. Switch to Original to compare the same passage when source video is available.",
      ),
    );
    const links = node("div", "", "takeBars");
    for (const [ms, bar] of anchors)
      action("Bar " + bar, "play", () => switchAudio(false, ms / 1000), links);
    box.append(links);
  } else
    box.append(
      node(
        "p",
        "This recording was imported. Coach will match your playing to the selected bars by ear.",
      ),
    );
  box.append(
    node("h3", "What to listen for"),
    node(
      "p",
      "Do your notes start on the beat? Listen for strings that keep ringing across a chord change.",
    ),
  );
}
async function receive(file, target) {
  preview(file);
  pending = target;
  reference = target.reference;
  showTarget();
  showPassage();
  await savePractice();
}
export async function useRecording(file) {
  if (!file) return;
  try {
    if (file.size > 300 * 1024 * 1024)
      throw Error("Choose a video up to 300 MB.");
    const target = practice.snapshot();
    target.reference.imported = true;
    target.reference.countIn = false;
    target.reference.backing = "unknown";
    if (page("coach")) await receive(file, target);
  } catch (e) {
    notice(e.message);
  }
}
