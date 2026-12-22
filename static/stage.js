import { isDesktop } from "./io.js";
import { $, setIcon } from "./ui.js";
import { studioApi } from "./editor/studio.js";
import { player } from "./player.js";
const { api } = studioApi;
const open = () => document.body.classList.contains("stage");
let singleClick, normal;
function change(on) {
  if (on === open()) return false;
  clearTimeout(singleClick);
  const d = api.settings.display;
  if (on) normal = { layoutMode: d.layoutMode, padding: d.padding };
  Object.assign(
    d,
    on
      ? {
          layoutMode: alphaTab.LayoutMode.Horizontal,
          padding: [28, 12, 28, 12],
        }
      : normal,
  );
  document.body.classList.toggle("stage", on);
  $("stageTitle").textContent = player.song?.title || $("song").textContent;
  setIcon(
    $("expand"),
    on ? "minimize" : "maximize",
    on ? "Exit full screen (Esc)" : "Full screen with tabs",
  );
  $("grip").hidden = true;
  api.updateSettings();
  api.render();
  if (isDesktop && window.ipc) {
    if (!globalThis.__songestraSmoke)
      window.ipc.postMessage(on ? "stage:enter" : "stage:exit");
  } else if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement)
    document.exitFullscreen().catch(() => {});
  return true;
}
export const stage = { close: () => change(false) };
$("expand").onclick = () => change(!open());
$("video").onclick = (e) => {
  clearTimeout(singleClick);
  if (e.detail < 2 && !document.body.classList.contains("taking"))
    singleClick = setTimeout(() => $("tabPlay").click(), 250);
};
$("video").ondblclick = $("expand").onclick;
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) stage.close();
});
