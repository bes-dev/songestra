const desktop = globalThis.songestraDesktop;
export const isDesktop = Boolean(desktop);
export function videoUrl(id) {
  if (id === "demo") return "/demo/video.mp4";
  const path = "/jobs/" + encodeURIComponent(id) + "/video.mp4";
  return desktop ? path + "?" + encodeURIComponent(desktop.session) : path;
}
function request(url, options = {}) {
  const headers = new Headers(options.headers);
  if (desktop) headers.set(desktop.header, desktop.session);
  return fetch(url, { ...options, headers });
}
async function json(url, options) {
  const r = await request(url, { cache: "no-store", ...options });
  if (!r.ok) throw Error("Could not open this session");
  return r.json();
}
async function saveBlob(blob, title, ext, videoId) {
  const { node, notice } = await import("./ui.js");
  if (desktop) {
    const saved = await request("/save/" + ext, {
      method: "POST",
      headers: {
        "x-title": encodeURIComponent(title),
        ...(videoId ? { "x-lesson-source": videoId } : {}),
      },
      body: blob,
    });
    if (!saved.ok) throw Error("Could not save to Downloads");
    notice("Saved to Downloads · " + (await saved.text()));
    return;
  }
  const a = node("a");
  a.href = URL.createObjectURL(blob);
  a.download = title + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export { request, json, saveBlob };
