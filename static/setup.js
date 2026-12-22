import { content, modal, dialog, node, action } from "./ui.js";
import { json } from "./io.js";

export async function systemCheck() {
  dialog("System check");
  const loading = node("p", "Checking local tools…");
  content.append(loading);
  try {
    const { version, tools } = await json("/setup");
    if (!modal.open || !loading.isConnected) return;
    loading.textContent =
      "Version " +
      version +
      " · Opening, editing and exporting local tabs work without these optional tools.";
    const rows = node("div", "", "toolList");
    for (const [name, state, feature] of tools) {
      const item = node("div");
      item.append(
        node("strong", name),
        node(
          "span",
          state,
          state === "Missing" || state.startsWith("Check") ? "missing" : "",
        ),
        node("small", feature),
      );
      rows.append(item);
    }
    content.append(rows);
    const packages = [
      "ffmpeg",
      "yt-dlp",
      "node",
      "poppler",
      "@openai/codex",
      "@agentclientprotocol/codex-acp",
    ];
    const missing = packages.filter((_, i) => tools[i][1] === "Missing");
    const commands = [];
    for (const [cmd, list] of [
      ["brew install", missing.filter((p) => !p.startsWith("@"))],
      ["npm install -g", missing.filter((p) => p.startsWith("@"))],
    ])
      if (list.length) commands.push(cmd + " " + list.join(" "));
    if (commands.length && /Mac/.test(navigator.platform))
      content.append(
        node(
          "p",
          "If you use Homebrew and npm, install the tools you need in Terminal.",
        ),
        node("pre", commands.join("\n")),
      );
    if (commands.length && !/Mac/.test(navigator.platform))
      content.append(
        node(
          "p",
          "Install the missing commands listed in the download guide, then restart Songestra. Make sure they are on PATH.",
        ),
      );
    if (tools[0][1].startsWith("Check"))
      content.append(
        node("p", "Install an FFmpeg build with the libx264 encoder."),
      );
    content.append(
      node(
        "p",
        "Only local tools were checked. Sign-in, quota and model availability are separate.",
      ),
    );
    action("Check again", "repeat-2", systemCheck);
  } catch {
    loading.textContent = "Could not check the local setup.";
  }
}
