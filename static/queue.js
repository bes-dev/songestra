import { $, node, action, time } from "./ui.js";
import { json, request, isDesktop } from "./io.js";

const labels = {
  solo: "Solo guitar",
  band: "Practice parts",
  auto: "Auto-detect",
  coach: "Guitar coaching",
  take: "Practice take",
  local: "Local video",
};
export const active = (j) => !j.error && j.stage !== "ready";
const working = (j) => active(j) && j.stage !== "Queued";
const short = (s) =>
  s?.replace(/^https:\/\/www.youtube.com\/watch\?v=/, "YouTube · ");
export const jobName = (j) =>
  short(j.label?.startsWith("https://") ? j.videoTitle || j.label : j.label) ||
  j.title ||
  labels[j.mode] ||
  "Video";
const since = (start, finish = Date.now()) =>
  time(Math.max(0, Math.floor((finish - start) / 1000)));
const panel = $("queuePanel"),
  list = $("jobList");
let openResult,
  refreshTimer,
  revision = 0,
  toastTimer,
  latest = [],
  known = new Map();
const unread = new Set(JSON.parse(localStorage.getItem("unreadJobs") || "[]"));
function updateBadge() {
  const total = latest.filter(active).length;
  const b = $("queueCount");
  b.hidden = !(total || unread.size);
  b.textContent = total || unread.size;
  b.classList.toggle("finished", !total);
  $("queue").title = total
    ? total + " in progress"
    : unread.size
      ? unread.size + " new results"
      : "Queue";
  localStorage.setItem("unreadJobs", JSON.stringify([...unread]));
}
export function markRead(id) {
  unread.delete(id);
  updateBadge();
}
function open(job) {
  if (panel.open) panel.close();
  markRead(job.id);
  openResult(job.id, job.mode);
}
function toast(text, job) {
  const bar = $("jobToast");
  clearTimeout(toastTimer);
  bar.replaceChildren(node("span", text));
  action(
    job ? "Open" : "Queue",
    job ? "arrow-right" : "list-music",
    () => {
      bar.hidden = true;
      if (job) open(job);
      else showQueue();
    },
    bar,
  );
  bar.hidden = false;
  toastTimer = setTimeout(() => (bar.hidden = true), 6800);
}
export function queued(id, label) {
  known.set(id, true);
  toast("Queued · " + label);
  refresh();
}
function jobRow(job, position) {
  const row = node("article", "", "job");
  row.dataset.id = job.id;
  const state =
    job.stage === "Cancelled"
      ? "Cancelled"
      : job.error
        ? "Failed"
        : job.stage === "ready"
          ? "Ready"
          : working(job)
            ? "Running"
            : "Waiting · " + position;
  const head = node("div", "", "line");
  const name = node("strong", jobName(job));
  const badge = node("span", state, "jobState");
  row.classList.toggle("working", working(job));
  row.classList.toggle("failed", !!job.error && state !== "Cancelled");
  row.classList.toggle("done", state === "Ready");
  head.append(name, badge);
  const start = job.running || job.created;
  const meta = [
    labels[job.mode],
    new Date(job.created).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    }),
  ];
  if (job.sources?.length)
    meta.push(
      job.sources.length + " source" + (job.sources.length === 1 ? "" : "s"),
    );
  if (active(job))
    meta.push((working(job) ? "Running " : "Waiting ") + since(start));
  else if (job.updated) meta.push(since(start, job.updated));
  row.append(head, node("small", meta.join(" · ")));
  if (job.videoTitle && job.videoTitle !== name.textContent)
    row.append(node("p", job.videoTitle));
  if (job.description) row.append(node("p", job.description));
  if (active(job)) {
    const activity = node("div", "", "jobActivity");
    activity.append(
      node(
        "b",
        job.stage === "Queued"
          ? "Waiting for the previous analysis"
          : job.stage,
      ),
    );
    if (working(job) && job.activity?.at)
      activity.append(
        node(
          "small",
          job.activity.event + " · " + since(job.activity.at) + " ago",
        ),
      );
    row.append(activity);
  } else if (job.error && state !== "Cancelled")
    row.append(node("p", job.stage, "jobError"));
  else if (job.title && job.title !== name.textContent)
    row.append(node("p", job.title));
  if (job.sources?.length || job.summary) {
    const details = node("details");
    details.append(
      node("summary", "Sources" + (job.summary ? " & comparison" : "")),
    );
    job.sources?.forEach((s, i) =>
      details.append(
        node(
          "p",
          (i ? "Reference" : "Main") +
            " · " +
            (s.kind === "youtube" && !i
              ? job.videoTitle || short(s.name)
              : s.name),
        ),
      ),
    );
    if (job.summary) details.append(node("p", job.summary));
    row.append(details);
  }
  if (!active(job) && !job.error)
    action(
      job.mode === "coach" ? "Open feedback" : "Open tabs",
      "arrow-right",
      () => open(job),
      row,
    );
  if (active(job)) {
    const stop = action(
      "Cancel",
      "x",
      () => {
        const yes = node("button", "Cancel job", "danger");
        const no = node("button", "Keep running");
        const confirm = node("div", "", "row");
        confirm.append(no, yes);
        stop.replaceWith(confirm);
        row.classList.add("confirming");
        no.onclick = () => {
          row.classList.remove("confirming");
          confirm.replaceWith(stop);
        };
        yes.onclick = async () => {
          yes.disabled = true;
          try {
            const r = await request("/jobs/" + job.id + "/cancel", {
              method: "POST",
            });
            if (!r.ok && r.status !== 409)
              throw Error("Could not cancel this job.");
            row.classList.remove("confirming");
            await refresh();
          } catch (e) {
            yes.disabled = false;
            $("queueMessage").textContent = e.message;
          }
        };
      },
      row,
    );
  }
  return row;
}
function render() {
  const live = latest
    .filter(active)
    .sort(
      (a, b) =>
        Number(working(b)) - Number(working(a)) || a.created - b.created,
    );
  const recent = latest
    .filter((j) => !active(j))
    .sort((a, b) => (b.updated || b.created) - (a.updated || a.created))
    .slice(0, 20);
  const jobs = [...live, ...recent];
  const old = new Map(
    [...list.querySelectorAll("article")].map((row) => [row.dataset.id, row]),
  );
  const rows = [];
  let position = 0;
  $("queueSummary").textContent = live.length
    ? live.filter(working).length +
      " running · " +
      live.filter((j) => !working(j)).length +
      " waiting"
    : "No jobs in progress";
  for (const job of jobs) {
    if (job.stage === "Queued") position++;
    if (job === live[0]) rows.push(node("h3", "In progress"));
    if (job === recent[0]) rows.push(node("h3", "Recent"));
    const prev = old.get(job.id);
    if (prev?.classList.contains("confirming") && active(job)) {
      rows.push(prev);
      continue;
    }
    const el = jobRow(job, position);
    if (prev?.querySelector("details")?.open && el.querySelector("details"))
      el.querySelector("details").open = true;
    rows.push(el);
  }
  if (!rows.length)
    rows.push(
      node(
        "p",
        "Choose Transcribe video in Library or request feedback on a take. You can keep practicing while the analysis runs.",
      ),
    );
  const focused = document.activeElement;
  const focusId = focused?.closest("article")?.dataset.id;
  list.replaceChildren(...rows);
  if (focusId) {
    const row = rows.find((n) => n.dataset.id === focusId);
    const match =
      row &&
      [...row.querySelectorAll("button,summary")].find(
        (el) => el.textContent === focused.textContent,
      );
    match?.focus({ preventScroll: true });
  }
}
async function refresh() {
  const version = ++revision;
  clearTimeout(refreshTimer);
  try {
    const jobs = await json("/jobs");
    if (version !== revision) return;
    latest = jobs.filter((j) => !["take", "local"].includes(j.mode));
    for (const job of latest) {
      if (known.get(job.id) && !active(job))
        window.dispatchEvent(new CustomEvent("queuechange", { detail: job }));
      if (known.get(job.id) && !active(job) && job.stage !== "Cancelled") {
        unread.add(job.id);
        toast(
          (job.error
            ? "Analysis failed"
            : job.mode === "coach"
              ? "Feedback ready"
              : "Tabs ready") +
            " · " +
            jobName(job),
          job.error ? null : job,
        );
      }
    }
    known = new Map(latest.map((j) => [j.id, active(j)]));
    for (const id of unread) if (!known.has(id)) unread.delete(id);
    updateBadge();
    $("queueMessage").textContent = "";
    if (panel.open) render();
  } catch {
    $("queueMessage").textContent = "Queue unavailable. Reconnecting…";
  } finally {
    if (version === revision)
      refreshTimer = setTimeout(
        refresh,
        latest.some(active) || panel.open ? 2500 : 25000,
      );
  }
}
export function showQueue() {
  $("jobToast").hidden = true;
  if (!panel.open) panel.showModal();
  unread.clear();
  updateBadge();
  render();
  refresh();
}
export function bindQueue(openJob) {
  openResult = openJob;
  $("queue").onclick = showQueue;
  $("queueClose").onclick = () => panel.close();
  panel.onclick = (e) => {
    if (e.target === panel && e.clientX < panel.getBoundingClientRect().left)
      panel.close();
  };
  const alerts = $("alerts");
  if (isDesktop)
    json("/jobs/notifications")
      .then((v) => {
        alerts.checked = v.enabled;
        $("alertControl").hidden = !v.available;
      })
      .catch(() => {});
  alerts.onchange = async () => {
    alerts.disabled = true;
    const wanted = alerts.checked;
    try {
      const res = await request("/jobs/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(wanted),
      });
      if (!res.ok) throw Error("Could not change notifications.");
      const v = await res.json();
      if (v.error) throw Error(v.error);
      alerts.checked = v.enabled;
      $("alertInfo").textContent =
        wanted && !v.enabled
          ? "Allow alerts in System Settings → Notifications → Songestra."
          : v.enabled
            ? "macOS will notify you when analysis finishes or fails."
            : "";
    } catch (e) {
      alerts.checked = !wanted;
      $("alertInfo").textContent = e.message;
    } finally {
      alerts.disabled = false;
    }
  };
  window.addEventListener("focus", refresh);
  refresh();
}
