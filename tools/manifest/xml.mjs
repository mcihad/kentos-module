// Reads XML piece by piece, as strictly as the panel does. A lenient reader would see another drawing than a browser.

export class BrokenXML extends Error {}

const xmlSpace = "http://www.w3.org/XML/1998/namespace";
const entities = { lt: "<", gt: ">", amp: "&", apos: "'", quot: '"' };
const nameForm = /^[\p{L}_:][\p{L}\p{M}\p{N}._:·-]*$/u;
const forbidden = /[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * Yields { kind: "start", name, attributes, size }, { kind: "end" }, { kind: "text", size }, { kind: "directive" }, and
 * { kind: "instruction", target }. A name is { space, local }, and a size counts the bytes in the file.
 *
 * @param {Buffer} content
 */
export function* readXML(content) {
  const reader = new Reader(content);
  while (!reader.ended) yield* reader.piece();
  if (reader.open.length > 0) throw new BrokenXML();
}

class Reader {
  /** The elements around the next piece, each with its written name and the name spaces that it knows. */
  open = [];
  #at = 0;

  constructor(content) {
    this.content = content;
    // One character for each byte, so a position is the same in both.
    this.bytes = content.toString("latin1");
  }

  get ended() {
    return this.#at === this.bytes.length;
  }

  *piece() {
    const start = this.#at;
    if (this.bytes[start] !== "<") {
      const end = this.bytes.indexOf("<", start);
      this.#at = end < 0 ? this.bytes.length : end;
      if (this.bytes.slice(start, this.#at).includes("]]>")) throw new BrokenXML();
      this.#text(start, this.#at);
      yield { kind: "text", size: this.#at - start };
    } else if (this.#takes("</")) {
      const name = this.#name();
      this.#space();
      this.#need(">");
      if (this.open.pop()?.written !== name) throw new BrokenXML();
      yield { kind: "end" };
    } else if (this.#takes("<?")) {
      yield this.#instruction();
    } else if (this.#takes("<!--")) {
      this.#until("--");
      this.#need(">");
    } else if (this.#takes("<![CDATA[")) {
      this.#decode(this.#at, this.#until("]]>"));
      yield { kind: "text", size: this.#at - start };
    } else if (this.#takes("<!")) {
      if (/^[-[]$/.test(this.bytes[this.#at])) throw new BrokenXML();
      this.#definition();
      yield { kind: "directive" };
    } else {
      this.#need("<");
      yield* this.#element(start);
    }
  }

  *#element(start) {
    const written = this.#name();
    const attributes = [];
    for (;;) {
      this.#space();
      if (this.#takes("/>") || this.#takes(">")) break;
      const name = this.#name();
      this.#space();
      this.#need("=");
      this.#space();
      const quote = this.bytes[this.#at++];
      if (quote !== '"' && quote !== "'") throw new BrokenXML();
      const from = this.#at;
      const value = this.#text(from, this.#until(quote));
      if (this.bytes.slice(from, this.#at).includes("<")) throw new BrokenXML();
      attributes.push({ ...cutName(name), value });
    }
    const spaces = new Map(this.open.at(-1)?.spaces);
    for (const { space, local, value } of attributes) {
      if (space === "xmlns") spaces.set(local, value);
      else if (space === "" && local === "xmlns") spaces.set("", value);
    }
    this.open.push({ written, spaces });
    const name = cutName(written);
    yield {
      kind: "start", size: this.#at - start,
      name: { ...name, space: spaceOf(name.space, spaces) },
      attributes: attributes.map((one) => ({ ...one, space: one.space === "" ? "" : spaceOf(one.space, spaces) })),
    };
    if (this.bytes[this.#at - 2] === "/") {
      this.open.pop();
      yield { kind: "end" };
    }
  }

  #instruction() {
    const target = this.#name();
    const from = this.#at;
    const content = this.bytes.slice(from, this.#until("?>"));
    const value = (name) => content.match(new RegExp(`${name}=(?:"([^"]*)"|'([^']*)')`))?.slice(1).join("") ?? "";
    if (target === "xml" && (!/^(?:1\.0)?$/.test(value("version")) || !/^(?:utf-8)?$/i.test(value("encoding")))) throw new BrokenXML();
    return { kind: "instruction", target };
  }

  /** Goes behind a definition such as <!DOCTYPE …>, which can contain others, comments, and quoted texts. */
  #definition() {
    this.#at++;
    for (let open = 1; open > 0; ) {
      const [found, sign] = this.bytes.slice(this.#at).match(/^[^"'<>]*(<!--|["'<>])/) ?? [];
      if (sign === undefined) throw new BrokenXML();
      this.#at += found.length;
      if (sign === "<!--") this.#until("-->");
      else if (sign === "<") open++;
      else if (sign === ">") open--;
      else this.#until(sign);
    }
  }

  #takes(expected) {
    const sees = this.bytes.startsWith(expected, this.#at);
    if (sees) this.#at += expected.length;
    return sees;
  }

  #need(expected) {
    if (!this.#takes(expected)) throw new BrokenXML();
  }

  #space() {
    while (/^[ \t\r\n]$/.test(this.bytes[this.#at])) this.#at++;
  }

  /** Goes behind the next place with this text, and returns where it begins. */
  #until(text) {
    const end = this.bytes.indexOf(text, this.#at);
    if (end < 0) throw new BrokenXML();
    this.#at = end + text.length;
    return end;
  }

  #name() {
    const from = this.#at;
    while (/^[A-Za-z0-9_:.\x80-\xff-]$/.test(this.bytes[this.#at])) this.#at++;
    const name = this.#decode(from, this.#at);
    if (!nameForm.test(name)) throw new BrokenXML();
    return name;
  }

  #decode(from, to) {
    let text;
    try {
      text = utf8.decode(this.content.subarray(from, to));
    } catch {
      throw new BrokenXML();
    }
    if (forbidden.test(text)) throw new BrokenXML();
    return text;
  }

  #text(from, to) {
    return this.#decode(from, to).replace(/\r\n?/g, "\n").replace(/&([^;&]*)(;?)/g, (_, name, end) => {
      if (end === "" || (!Object.hasOwn(entities, name) && !/^#(?:[0-9]+|x[0-9A-Fa-f]+)$/.test(name))) throw new BrokenXML();
      if (name[0] !== "#") return entities[name];
      const code = Number(name[1] === "x" ? `0${name.slice(1)}` : name.slice(1));
      if (code > 0x10ffff || forbidden.test(String.fromCodePoint(code))) throw new BrokenXML();
      return String.fromCodePoint(code).toWellFormed();
    });
  }
}

function cutName(name) {
  if (name.split(":").length > 2) throw new BrokenXML();
  const [, space, local] = name.match(/^([^:]+):([^:]+)$/) ?? [];
  return space === undefined ? { space: "", local: name } : { space, local };
}

const spaceOf = (prefix, spaces) => (prefix === "xmlns" ? prefix : prefix === "xml" ? xmlSpace : (spaces.get(prefix) ?? prefix));
