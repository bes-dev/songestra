const $ = (id) => document.getElementById(id);
const modal = $("modal"),
  content = $("content");
const icon = (name) =>
  '<svg aria-hidden="true"><use href="/icons.svg#' + name + '"/></svg>';
function setIcon(button, name, label) {
  button.innerHTML = icon(name);
  button.title = label;
  button.setAttribute("aria-label", label);
}
for (const button of document.querySelectorAll("[data-i]")) {
  button.insertAdjacentHTML("afterbegin", icon(button.dataset.i));
  button.title = button.getAttribute("aria-label") || button.textContent;
}
const node = (tag, text = "", cls = "") => {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  return n;
};
const time = (s) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
function notice(text = "") {
  $("notice").textContent = text;
  $("notice").hidden = !text;
}
function dialog(title) {
  $("heading").textContent = title;
  content.replaceChildren();
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function action(text, symbol, fn, parent = content) {
  const b = node("button", text);
  b.insertAdjacentHTML("afterbegin", icon(symbol));
  b.onclick = fn;
  parent.append(b);
  return b;
}
$("close").onclick = () => modal.close();
function deleteControl(row, label, remove) {
  const trash = action(
    "",
    "trash-2",
    () => {
      const original = [...row.childNodes];
      const message = node("p", "Delete " + label + "? This cannot be undone.");
      const cancel = node("button", "Cancel");
      const yes = node("button", "Delete", "danger");
      const error = node("small");
      const controls = node("div", "", "row");
      controls.append(cancel, yes);
      row.classList.add("confirming");
      row.replaceChildren(message, controls, error);
      cancel.onclick = () => {
        row.classList.remove("confirming");
        row.replaceChildren(...original);
        trash.focus();
      };
      yes.onclick = async () => {
        yes.disabled = cancel.disabled = true;
        yes.textContent = "Deleting…";
        try {
          await remove();
          row.remove();
        } catch (e) {
          yes.disabled = cancel.disabled = false;
          yes.textContent = "Retry";
          error.textContent = e.message || "Could not delete the entry.";
        }
      };
      cancel.focus();
    },
    row,
  );
  trash.setAttribute("aria-label", "Delete " + label);
  trash.title = "Delete " + label;
}

export {
  $,
  modal,
  content,
  node,
  setIcon,
  time,
  dialog,
  action,
  deleteControl,
  notice,
};

export function field(name, value, type = "text") {
  const row = node("label", name, "setting"),
    input = node("input");
  input.type = type;
  input.value = value;
  row.append(input);
  content.append(row);
  return input;
}

export function editValue(title, value, save) {
  dialog(title);
  const input = field(title, value);
  const error = node("small");
  content.append(error);
  const apply = () => {
    try {
      const text = input.value.trim();
      if (!text) throw Error("Enter a value.");
      save(text);
      modal.close();
    } catch (e) {
      error.textContent = e.message;
    }
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") apply();
  };
  action("Apply", "check", apply);
  input.select();
}
