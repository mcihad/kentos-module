// Writes objects, lists, texts, and numbers as YAML for Docker Compose.

const plain = /^[A-Za-z][\w./-]*$/;
const special = /^(?:true|false|yes|no|on|off|null|y|n)$/i;
// They have a meaning for YAML, or nobody would see them.
const hidden = /[\x7f-\x9f\u2028\u2029\ufeff\ufffe\uffff]/g;

/** Writes an object line by line. What stands deeper than its lists is written in one line. */
export function toYAML(object, indent = "") {
  let text = "";
  for (const [name, value] of Object.entries(object)) {
    if (value === undefined) continue;
    if (Array.isArray(value) && value.some((one) => typeof one === "object")) {
      text += `${indent}${scalar(name)}:\n${value.map((one) => `${indent}  - ${inLine(one)}\n`).join("")}`;
    } else if (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0) {
      text += `${indent}${scalar(name)}:\n${toYAML(value, `${indent}  `)}`;
    } else {
      text += `${indent}${scalar(name)}: ${inLine(value)}\n`;
    }
  }
  return text;
}

function inLine(value) {
  if (Array.isArray(value)) return `[${value.map(inLine).join(", ")}]`;
  if (typeof value !== "object") return typeof value === "string" ? scalar(value) : String(value);
  const entries = Object.entries(value).map(([name, one]) => `${scalar(name)}: ${inLine(one)}`);
  return entries.length === 0 ? "{}" : `{ ${entries.join(", ")} }`;
}

// Compose replaces "$NAME" in every text, and "$$" stands for "$" itself.
function scalar(text) {
  if (plain.test(text) && !special.test(text)) return text;
  return JSON.stringify(text.replaceAll("$", "$$$$")).replace(hidden, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
