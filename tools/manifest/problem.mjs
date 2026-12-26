// The mistakes of a manifest, and the paths of the fields that they are about.

// These limits keep the answer about a broken file small. Nobody repairs more at once.
const maxProblems = 100;
export const maxMessage = 1000;
export const maxPathName = 120;

/** Collects the problems while a manifest is read and checked. */
export class Report {
  /** @type {{field: string, message: string}[]} An empty field means the file as a whole. */
  problems = [];
  // The fields that are missing or do not have the form of their type.
  #lost = new Set();

  /**
   * Notes a problem once. A field that could not be read already has one, and another one about its content would only
   * confuse.
   */
  add(field, message) {
    if (this.problems.length > maxProblems || !this.readable(field)) return;
    message = shortened(message, maxMessage);
    if (this.problems.some((known) => known.field === field && known.message === message)) return;
    if (this.problems.length < maxProblems) {
      this.problems.push({ field, message });
    } else {
      this.problems.push({
        field: "",
        message: "Dosyada başka sorunlar da var. Önce bunları düzeltin, sonra dosyayı yeniden denetleyin.",
      });
    }
  }

  /** Notes a field that is missing or does not have the form of its type. */
  lose(field, message) {
    this.add(field, message);
    this.#lost.add(field);
  }

  /** Says whether the field and everything around it could be read. */
  readable(field) {
    if (this.#lost.has("") || this.#lost.has(field)) return false;
    for (let i = 0; i < field.length; i++) {
      if ((field[i] === "." || field[i] === "[") && this.#lost.has(field.slice(0, i))) return false;
    }
    return true;
  }
}

/** Shows a problem as "processes.web.health: …". */
export const show = ({ field, message }) => (field === "" ? message : `${field}: ${message}`);

// A name that stands in a path without quotes.
const plainName = /^[A-Za-z0-9_$-]+$/;

/** Returns the path of a field inside another one. */
export function join(path, ...names) {
  for (const name of names) {
    const short = shortened(name, maxPathName);
    if (!plainName.test(short)) path += `[${quote(short)}]`;
    else if (path === "") path = short;
    else path += `.${short}`;
  }
  return path;
}

/** Returns the path of an element of a list. */
export const item = (path, index) => `${path}[${index}]`;

/** Cuts a long text to a number of bytes. */
export function shortened(text, limit) {
  if (text.length * 3 <= limit) return text;
  const bytes = Buffer.from(text);
  if (bytes.length <= limit) return text;
  let end = limit;
  while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
  return `${bytes.toString("utf8", 0, end)}…`;
}

const printable = /[\p{L}\p{M}\p{N}\p{P}\p{S} ]/u;
const shortEscapes = new Map(Object.entries({ "\x07": "\\a", "\b": "\\b", "\f": "\\f", "\n": "\\n", "\r": "\\r", "\t": "\\t", "\v": "\\v" }));

/** Puts a text into quotes and shows what nobody could see otherwise, such as "\n". */
export function quote(text) {
  let quoted = "";
  for (const character of text) {
    const code = character.codePointAt(0);
    const hex = (length) => code.toString(16).padStart(length, "0");
    if (character === '"' || character === "\\") quoted += `\\${character}`;
    else if (printable.test(character)) quoted += character;
    else if (shortEscapes.has(character)) quoted += shortEscapes.get(character);
    else if (code < 0x20 || code === 0x7f) quoted += `\\x${hex(2)}`;
    else if (code < 0x10000) quoted += `\\u${hex(4)}`;
    else quoted += `\\U${hex(8)}`;
  }
  return `"${quoted}"`;
}

/** Returns the length of a text in characters, as a person counts them. */
export function characters(text) {
  let count = 0;
  for (const _ of text) count++;
  return count;
}

const space = /^[\t-\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$/;

/** Removes the spaces and line breaks around a text. Unlike trim(), it leaves the invisible mark U+FEFF alone. */
export function trimSpace(text) {
  let [start, end] = [0, text.length];
  while (start < end && space.test(text[start])) start++;
  while (end > start && space.test(text[end - 1])) end--;
  return text.slice(start, end);
}

/** Orders texts by their bytes, so the order is the same on every computer. */
export const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** Shows a text of the file in a message, without line breaks and not longer than needed. */
export function quoted(text) {
  const all = [...text];
  return quote(all.length > 80 ? `${all.slice(0, 80).join("")}…` : text);
}

/** Joins names for a message. */
export const list = (names) => (names.length === 0 ? "yok" : joined(names, ", "));

/** Joins names, and stops where a message is cut anyway. */
export function joined(names, separator) {
  let text = "";
  for (const [i, name] of names.entries()) {
    if (i > 0) text += separator;
    if (Buffer.byteLength(text) > maxMessage) break;
    text += shortened(name, maxPathName);
  }
  return text;
}
