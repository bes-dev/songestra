import { $ } from "./ui.js";

const key = "countInBars";
const controls = ["countIn", "practiceCountIn", "leadTake"].map($);
export function countInBars() {
  const value = Number(controls[0].value);
  return value === 1 || value === 2 ? value : 0;
}
function sync(value) {
  for (const control of controls) control.value = value;
}
sync(
  localStorage.getItem(key) ??
    (localStorage.getItem("recordCount") === "on" ? "1" : "0"),
);
for (const control of controls) {
  control.addEventListener("change", () => {
    sync(control.value);
    localStorage.setItem(key, String(countInBars()));
  });
}
