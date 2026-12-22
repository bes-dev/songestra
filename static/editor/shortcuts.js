// Builds toolbar buttons for the commands that have a label and binds their keys.
// Keys are matched by physical position, so they work in any keyboard layout.
export function setupShortcuts(commands, toolbar, typeDigit) {
  const hint = (c) =>
    [c.mod && "Ctrl", c.shift && "Shift", c.code.replace(/^Key|^Digit/, "")]
      .filter(Boolean)
      .join("+");
  toolbar.replaceChildren(
    ...commands
      .filter((c) => c.label)
      .map((command) => {
        const button = document.createElement("button");
        button.textContent = command.label;
        button.title = `${command.title} (${hint(command)})`;
        button.onclick = command.run;
        return button;
      }),
  );

  document.addEventListener("keydown", (e) => {
    if (
      document.getElementById("tabsPage").hidden ||
      document.body.classList.contains("taking") ||
      document.querySelector("dialog[open]") ||
      e.target.matches(
        "input:not([type=checkbox], [type=range]), textarea, select",
      ) ||
      e.altKey
    )
      return;
    if (
      (!document.getElementById("practicePanel").hidden ||
        document.body.classList.contains("stage")) &&
      e.code !== "Space"
    )
      return;
    const mod = e.ctrlKey || e.metaKey;
    const digit = /^(Digit|Numpad)(\d)$/.exec(e.code);
    const command = commands.find(
      (c) => c.code === e.code && !!c.mod === mod && !!c.shift === e.shiftKey,
    );
    if (digit && !mod) typeDigit(+digit[2]);
    else if (command) command.run();
    else return;
    e.preventDefault();
  });
}
