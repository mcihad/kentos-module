// Reads JSON as the panel does. JSON.parse stops with a message that depends on the version of Node.js, forgets the
// order of the names, and silently drops a name that stands there twice.

// Deeper lists and objects are no manifest any more.
const deepest = 10_000;

const code = (character) => character.charCodeAt(0);
const [colon, comma, quotation, backslash] = [":", ",", '"', "\\"].map(code);
const isDigit = (byte) => byte >= code("0") && byte <= code("9");
const isSpace = (byte) => byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09;

/** A text that is no JSON. The offset is the byte with the mistake, or undefined if the text ends too early. */
export class SyntaxProblem extends Error {
  constructor(offset) {
    super("no JSON");
    this.offset = offset;
  }
}

/**
 * Reads the first value of a text. A value is { kind: "object", entries: [[name, value], …] }, { kind: "list", items },
 * { kind: "text", value }, { kind: "number", value }, or { kind: "true" | "false" | "null" }.
 *
 * @param {Buffer} bytes
 * @returns {{value: object, rest: boolean}} The rest says whether something else follows the value.
 */
export function readJSON(bytes) {
  const reader = new Reader(bytes);
  const value = reader.value();
  return { value, rest: reader.hasMore() };
}

class Reader {
  // The lists and objects around the next value. An object also has the name whose value comes next.
  #open = [];
  #end = 0;

  constructor(bytes) {
    this.bytes = bytes;
  }

  hasMore() {
    return this.#afterSpace(this.#end) < this.bytes.length;
  }

  value() {
    for (;;) {
      const at = this.#next();
      const byte = this.bytes[at];
      const around = this.#open.at(-1);
      let value;
      switch (byte) {
        case code("{"):
        case code("["):
          if (this.#wantsName(around) || this.#open.length === deepest) throw new SyntaxProblem(at);
          this.#open.push(byte === code("{") ? { kind: "object", entries: [], name: undefined } : { kind: "list", items: [] });
          this.#end = at + 1;
          continue;
        case code("}"):
        case code("]"):
          if (around?.kind !== (byte === code("}") ? "object" : "list") || around.name !== undefined) throw new SyntaxProblem(at);
          this.#open.pop();
          this.#end = at + 1;
          value = around.kind === "object" ? { kind: "object", entries: around.entries } : around;
          break;
        case quotation:
          value = { kind: "text", value: this.#text(at) };
          break;
        case code("t"):
          value = this.#word(at, "true");
          break;
        case code("f"):
          value = this.#word(at, "false");
          break;
        case code("n"):
          value = this.#word(at, "null");
          break;
        default:
          if (byte !== code("-") && !isDigit(byte)) throw new SyntaxProblem(at);
          value = { kind: "number", value: this.#number(at) };
      }
      const parent = this.#open.at(-1);
      if (parent === undefined) return value;
      if (parent.kind === "list") {
        parent.items.push(value);
      } else if (parent.name !== undefined) {
        parent.entries.push([parent.name, value]);
        parent.name = undefined;
      } else if (value.kind === "text") {
        parent.name = value.value;
      } else {
        throw new SyntaxProblem(at); // Only a text can be a name.
      }
    }
  }

  #wantsName(around) {
    return around?.kind === "object" && around.name === undefined;
  }

  #afterSpace(at) {
    while (at < this.bytes.length && isSpace(this.bytes[at])) at++;
    return at;
  }

  /** Returns where the next value, name, or bracket begins, after the comma or colon that must stand before it. */
  #next() {
    const start = this.#afterSpace(this.#end);
    if (start === this.bytes.length) throw new SyntaxProblem();
    const given = this.bytes[start] === colon || this.bytes[start] === comma ? this.bytes[start] : undefined;
    const at = given === undefined ? start : this.#afterSpace(start + 1);
    const ends = at === this.bytes.length;
    if (this.#separator(ends ? quotation : this.bytes[at]) !== given) throw new SyntaxProblem(start);
    if (ends) throw new SyntaxProblem();
    return at;
  }

  #separator(next) {
    const around = this.#open.at(-1);
    if (around === undefined) return undefined;
    if (around.name !== undefined) return colon;
    const filled = around.kind === "object" ? around.entries.length > 0 : around.items.length > 0;
    return filled && next !== code("}") && next !== code("]") ? comma : undefined;
  }

  #word(at, word) {
    for (let i = 0; i < word.length; i++) {
      if (at + i === this.bytes.length) throw new SyntaxProblem();
      if (this.bytes[at + i] !== code(word[i])) throw new SyntaxProblem(at + i);
    }
    this.#end = at + word.length;
    return { kind: word };
  }

  #number(start) {
    let at = start;
    const digits = () => {
      if (at === this.bytes.length) throw new SyntaxProblem();
      if (!isDigit(this.bytes[at])) throw new SyntaxProblem(at);
      while (at < this.bytes.length && isDigit(this.bytes[at])) at++;
    };
    if (this.bytes[at] === code("-")) at++;
    if (this.bytes[at] === code("0")) at++;
    else digits();
    if (this.bytes[at] === code(".")) {
      at++;
      digits();
    }
    if (this.bytes[at] === code("e") || this.bytes[at] === code("E")) {
      at++;
      if (this.bytes[at] === code("+") || this.bytes[at] === code("-")) at++;
      digits();
    }
    this.#end = at;
    return Number(this.bytes.toString("latin1", start, at));
  }

  #text(start) {
    const { bytes } = this;
    const parts = [];
    let from = start + 1;
    let at = from;
    for (;;) {
      if (at >= bytes.length) throw new SyntaxProblem();
      const byte = bytes[at];
      if (byte === quotation) break;
      if (byte < 0x20) throw new SyntaxProblem(at);
      if (byte >= 0x80) {
        at += this.#characterLength(at);
      } else if (byte === backslash) {
        parts.push(bytes.toString("utf8", from, at));
        const [character, length] = this.#escape(at);
        parts.push(character);
        at += length;
        from = at;
      } else {
        at++;
      }
    }
    parts.push(bytes.toString("utf8", from, at));
    this.#end = at + 1;
    return parts.join("");
  }

  #escape(at) {
    const { bytes } = this;
    if (at + 1 >= bytes.length) throw new SyntaxProblem();
    const simple = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" }[String.fromCharCode(bytes[at + 1])];
    if (simple !== undefined) return [simple, 2];
    const first = this.#unit(at, at);
    if (first < 0xd800 || first > 0xdfff) return [String.fromCharCode(first), 6];
    // Half of a character makes sense only together with its other half.
    const second = this.#unit(at + 6, at);
    if (first > 0xdbff || second < 0xdc00 || second > 0xdfff) throw new SyntaxProblem(at);
    return [String.fromCharCode(first, second), 12];
  }

  /** Reads "\uXXXX". */
  #unit(at, start) {
    const written = this.bytes.toString("latin1", at, at + 6);
    if (/^\\u[0-9A-Fa-f]{4}$/.test(written)) return Number.parseInt(written.slice(2), 16);
    if (written.length < 6 && /^(?:\\(?:u[0-9A-Fa-f]*)?)?$/.test(written)) throw new SyntaxProblem();
    throw new SyntaxProblem(start);
  }

  /** Returns how many bytes a character has that is not ASCII. */
  #characterLength(at) {
    const { bytes } = this;
    const first = bytes[at];
    const length = first >= 0xc2 && first <= 0xdf ? 2 : first >= 0xe0 && first <= 0xef ? 3 : first >= 0xf0 && first <= 0xf4 ? 4 : 0;
    if (length === 0) throw new SyntaxProblem(at);
    const least = { 0xe0: 0xa0, 0xf0: 0x90 }[first] ?? 0x80;
    const most = { 0xed: 0x9f, 0xf4: 0x8f }[first] ?? 0xbf;
    for (let i = 1; i < length; i++) {
      if (at + i >= bytes.length) throw new SyntaxProblem();
      const byte = bytes[at + i];
      if (byte < (i === 1 ? least : 0x80) || byte > (i === 1 ? most : 0xbf)) throw new SyntaxProblem(at);
    }
    return length;
  }
}

/** Returns the line and the column of a byte in Turkish, both from 1. */
export function position(bytes, offset) {
  const before = bytes.toString("utf8", 0, offset);
  const line = before.split("\n").length;
  const column = [...before.slice(before.lastIndexOf("\n") + 1)].length + 1;
  return `${line}. satırın ${column}. karakterinde`;
}
