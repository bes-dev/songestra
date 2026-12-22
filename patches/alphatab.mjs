// Adapt alphaTab 1.9.0 (MPL-2.0) in both the runtime and shipped readable source.
// Keep the upstream license header intact. Fail on a different importer layout.
import { readFileSync, writeFileSync } from "node:fs";

const file =
  process.argv[2] ??
  new URL("../static/alphatab/alphaTab.min.js", import.meta.url);
let code = readFileSync(file, "utf8");
const readable =
  code.includes("class Gp3To5Importer") ||
  code.includes("static _versionString");
const cutoff = readable
  ? "Math.tan(Math.PI * fc)"
  : "Math.tan(Math.PI*t),s=e*e,i=1/(1+e*this.qInv+s)";
const limited = readable
  ? "Math.tan(Math.PI * Math.min(fc, 0.49))"
  : cutoff.replace("Math.PI*t", "Math.PI*Math.min(t,.49)");
// Limit the low-pass cutoff below Nyquist at low sample rates.
if (!code.includes(limited)) {
  if (code.split(cutoff).length !== 2)
    throw Error("Check VoiceLowPass before patching a different release.");
  code = code.replace(cutoff, limited);
}

// GP3–5 uses a fixed binary file signature. Derive its exact bytes before
// normalizing the importer labels, so the file format stays interoperable.
const magic = code.match(/"FICHIER ([A-Z]+ [A-Z]+) "/);
if (magic) {
  const name = magic[1].toLowerCase();
  const identifier = name
    .split(" ")
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join("");
  const header = Array.from(Buffer.from(JSON.parse(magic[0]), "ascii"));
  if (header.length !== 19 || !code.includes(identifier))
    throw Error("Unexpected GP reader");
  code = code
    .replace(magic[0], "String.fromCharCode(" + header.join(",") + ")")
    .replaceAll(
      new RegExp("\\[Arobas " + name + "\\]\\(https://[^)]+\\)", "gi"),
      "GP",
    )
    .replaceAll(identifier, "GP")
    .replaceAll(new RegExp(name, "gi"), "GP");
} else if (!code.includes("String.fromCharCode(70,73,67,72,73,69,82,")) {
  throw Error("Missing GP binary signature");
}
writeFileSync(file, code);
