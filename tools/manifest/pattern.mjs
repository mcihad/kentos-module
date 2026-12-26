// Regular expressions as Go reads them (RE2). JavaScript knows others, such as (?=a) and \1, writes some differently, and
// can need minutes for a value that does not match. So this reads an expression itself, and follows all ways through it
// at the same time.

const anyOf = (tests) => (character) => tests.some((test) => test(character));
const not = (test) => (character) => !test(character);
const matching = (expression) => (character) => expression.test(character);

const groups = {
  alnum: /^[0-9A-Za-z]$/, alpha: /^[A-Za-z]$/, ascii: /^[\0-\x7f]$/, blank: /^[\t ]$/, cntrl: /^[\0-\x1f\x7f]$/, digit: /^[0-9]$/,
  graph: /^[!-~]$/, lower: /^[a-z]$/, print: /^[ -~]$/, punct: /^[!-/:-@[-`{-~]$/, space: /^[\t-\r ]$/, upper: /^[A-Z]$/,
  word: /^[0-9A-Za-z_]$/, xdigit: /^[0-9A-Fa-f]$/,
};
const shortGroups = { d: groups.digit, s: /^[\t\n\f\r ]$/, w: groups.word };
const controls = { a: "\x07", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };

// Nobody can match more often than this, also with repetitions inside each other.
const mostRepetitions = 1000;

const character = (test) => ({ kind: "character", test });
const place = (holds) => ({ kind: "place", holds });
const isWord = (text) => text !== undefined && groups.word.test(text);
const atStart = place((_, at) => at === 0);
const atEnd = place((text, at) => at === text.length);
const isBoundary = (text, at) => isWord(text[at - 1]) !== isWord(text[at]);

/** An expression that Go does not accept. */
export class PatternProblem extends Error {}

/** Reads an expression into a tree. */
export function parsePattern(pattern) {
  const reader = new Reader([...pattern]);
  const tree = reader.alternatives();
  if (!reader.ended) throw new PatternProblem("a bracket too many");
  return tree;
}

class Reader {
  #at = 0;

  constructor(text) {
    this.text = text;
  }

  get ended() {
    return this.#at === this.text.length;
  }

  #sees(expected) {
    return this.text.slice(this.#at, this.#at + expected.length).join("") === expected;
  }

  #takes(expected) {
    const sees = this.#sees(expected);
    if (sees) this.#at += expected.length;
    return sees;
  }

  #next() {
    if (this.ended) throw new PatternProblem("the end is missing");
    return this.text[this.#at++];
  }

  // Takes the part of the text that an expression describes, or nothing.
  #match(expression) {
    const found = this.text.slice(this.#at).join("").match(expression);
    if (found !== null) this.#at += [...found[0]].length;
    return found;
  }

  alternatives() {
    const parts = [];
    do {
      const part = this.#sequence();
      const before = parts.at(-1);
      // Go counts "a|b" like "[ab]", as one step.
      if (part.kind === "character" && before?.kind === "character") parts[parts.length - 1] = character(anyOf([before.test, part.test]));
      else parts.push(part);
    } while (this.#takes("|"));
    return parts.length === 1 ? parts[0] : { kind: "alternatives", parts };
  }

  #sequence() {
    const parts = [];
    let repeated = false;
    while (!this.ended && !this.#sees("|") && !this.#sees(")")) {
      const times = this.#repetition();
      if (times === undefined) {
        const read = this.#part();
        parts.push(...read);
        repeated = false;
        continue;
      }
      if (repeated || parts.length === 0) throw new PatternProblem("nothing to repeat");
      parts.push({ kind: "repeat", part: parts.pop(), ...times });
      repeated = true;
    }
    return parts.length === 1 ? parts[0] : { kind: "sequence", parts };
  }

  #repetition() {
    const [, sign, least, comma, most] = this.#match(/^(?:([*+?])|\{(0|[1-9][0-9]*)(?:(,)(0|[1-9][0-9]*)?)?\})\??/) ?? [];
    if (sign !== undefined) return { least: sign === "+" ? 1 : 0, most: sign === "?" ? 1 : Infinity, sign };
    if (least === undefined) return undefined; // Another "{" is a letter.
    const times = { least: Number(least), most: Number(most ?? (comma === undefined ? least : Infinity)) };
    if (times.least > mostRepetitions || (times.most > mostRepetitions && most !== undefined) || times.least > times.most) {
      throw new PatternProblem("too many repetitions");
    }
    return times;
  }

  // Returns a list, because a quoted text has several letters, and "(?)" means nothing.
  #part() {
    const next = this.#next();
    switch (next) {
      case "(":
        return this.#group();
      case "[":
        return [character(this.#set())];
      case ".":
        return [character((text) => text !== "\n")];
      case "^":
        return [atStart];
      case "$":
        return [atEnd];
      case "\\":
        return this.#escaped();
      default:
        return [character((text) => text === next)];
    }
  }

  #group() {
    const named = this.#match(/^\?P?<[0-9A-Za-z_]+>/) !== null;
    if (!named && this.#takes("?)")) return [];
    const captures = named || !this.#takes("?:");
    const part = this.alternatives();
    if (!this.#takes(")")) throw new PatternProblem("a bracket is missing");
    return [captures ? { kind: "group", part } : part];
  }

  #escaped() {
    if (this.#takes("Q")) {
      const quoted = this.#match(/^([\s\S]*?)\\E/);
      if (quoted === null) throw new PatternProblem("the end of a quoted text is missing");
      return [...quoted[1]].map((letter) => character((text) => text === letter));
    }
    if (this.#takes("A")) return [atStart];
    if (this.#takes("z")) return [atEnd];
    if (this.#takes("b")) return [place(isBoundary)];
    if (this.#takes("B")) return [place((text, at) => !isBoundary(text, at))];
    const set = this.#namedSet();
    if (set !== undefined) return [character(set)];
    const letter = this.#escapedLetter();
    return [character((text) => text === letter)];
  }

  // Reads what follows a backslash and means several characters, such as "d" or "p{L}".
  #namedSet() {
    const [, short] = this.#match(/^([dswDSW])/) ?? [];
    if (short !== undefined) {
      const test = matching(shortGroups[short.toLowerCase()]);
      return short === short.toLowerCase() ? test : not(test);
    }
    const [, sign, opposite, long, one] = this.#match(/^([pP])(?:\{(\^?)([^}]*)\}|([^{]))/u) ?? [];
    if (sign === undefined) return undefined;
    const test = unicodeSet(long ?? one);
    return (sign === "P") !== (opposite === "^") ? not(test) : test;
  }

  #escapedLetter() {
    const [, octal] = this.#match(/^(0[0-7]{0,2}|[1-7][0-7]{1,2})/) ?? [];
    if (octal !== undefined) return String.fromCodePoint(Number.parseInt(octal, 8));
    const [, hex, longHex] = this.#match(/^x(?:([0-9A-Fa-f]{2})|\{([0-9A-Fa-f]+)\})/) ?? [];
    if (hex !== undefined || longHex !== undefined) {
      const code = Number.parseInt(hex ?? longHex, 16);
      if (code > 0x10ffff) throw new PatternProblem("no such character");
      return String.fromCodePoint(code);
    }
    const letter = this.#next();
    if (letter in controls) return controls[letter];
    if (/^[\0-\x7f]$/.test(letter) && !groups.alnum.test(letter)) return letter;
    throw new PatternProblem("an unknown letter after a backslash");
  }

  // Reads the rest of "[a-z]".
  #set() {
    const opposite = this.#takes("^");
    const tests = [];
    do tests.push(this.#setPart());
    while (!this.#takes("]"));
    return opposite ? not(anyOf(tests)) : anyOf(tests);
  }

  #setPart() {
    const [, opposite, name] = this.#match(/^\[:(\^?)([\s\S]*?):\]/) ?? [];
    if (name !== undefined) {
      if (!Object.hasOwn(groups, name)) throw new PatternProblem("an unknown class");
      return opposite === "^" ? not(matching(groups[name])) : matching(groups[name]);
    }
    if (this.#takes("\\")) {
      const set = this.#namedSet();
      if (set !== undefined) return set;
      this.#at--;
    }
    const first = this.#setLetter();
    if (!this.#sees("-") || this.#sees("-]") || this.#at + 1 === this.text.length) return (text) => text === first;
    this.#next();
    const [from, to] = [first, this.#setLetter()].map((letter) => letter.codePointAt(0));
    if (to < from) throw new PatternProblem("a range from the end to the start");
    return (text) => text.codePointAt(0) >= from && text.codePointAt(0) <= to;
  }

  #setLetter() {
    return this.#takes("\\") ? this.#escapedLetter() : this.#next();
  }
}

// Finds a category such as "L" or "Letter", or a script such as "Greek".
function unicodeSet(name) {
  const written = name.replace(/[ -]/g, "_").toLowerCase().replace(/(?:^|_)[a-z]/g, (letter) => letter.toUpperCase());
  if (written === "Any") return () => true;
  if (written === "Ascii") return matching(groups.ascii);
  if (written === "Assigned") return matching(/^\P{Cn}$/u);
  // Go does not know the short names of scripts, such as "Grek". They have four letters, as "Thai" does.
  if (written.length === 4 && written !== "Thai") throw new PatternProblem("an unknown class");
  for (const kind of ["General_Category", "Script"]) {
    for (const spelling of [written, name.toUpperCase()]) {
      try {
        return matching(new RegExp(`^\\p{${kind}=${spelling}}$`, "u"));
      } catch {
        // JavaScript does not know this name.
      }
    }
  }
  throw new PatternProblem("an unknown class");
}

/**
 * Returns how many steps an expression has after its repetitions were written out. Go joins alternatives that begin with
 * the same letters, so this can be more, but never less.
 */
export function stepsOf({ kind, part, parts, least, most, sign }) {
  switch (kind) {
    case "sequence":
      return parts.length === 0 ? 1 : sum(parts);
    case "alternatives":
      return sum(parts) + parts.length - 1;
    case "group":
      return stepsOf(part) + 2;
    case "repeat":
      if (sign !== undefined) return stepsOf(part) + (sign === "*" ? 2 : 1);
      if (most === Infinity) return stepsOf(part) * Math.max(1, least) + 2;
      return stepsOf(part) * Math.max(1, most) + most - least;
    default:
      return 1;
  }
}

const sum = (parts) => parts.reduce((steps, part) => steps + stepsOf(part), 0);

/** Says whether an expression describes the whole text. */
export function matchesWhole(tree, text) {
  const characters = [...text];
  const end = {};
  const enter = (states, first, at) => {
    const open = [first];
    while (open.length > 0) {
      const state = open.pop();
      if (states.has(state)) continue;
      states.add(state);
      if (state.ways !== undefined) open.push(...state.ways);
      else if (state.holds?.(characters, at)) open.push(state.next);
    }
    return states;
  };
  let states = enter(new Set(), build(tree, end), 0);
  for (const [i, next] of characters.entries()) {
    const after = new Set();
    for (const state of states) if (state.test?.(next)) enter(after, state.next, i + 1);
    states = after;
    if (states.size === 0) return false;
  }
  return states.has(end);
}

// Returns the state in which a part begins that leads to the next one.
function build({ kind, part, parts, least, most, test, holds }, next) {
  switch (kind) {
    case "character":
      return { test, next };
    case "place":
      return { holds, next };
    case "group":
      return build(part, next);
    case "sequence":
      return parts.reduceRight((after, one) => build(one, after), next);
    case "alternatives":
      return { ways: parts.map((one) => build(one, next)) };
    default: {
      let first = next;
      if (most === Infinity) {
        first = { ways: [next] };
        first.ways.push(build(part, first));
      }
      for (let i = least; i < most && most !== Infinity; i++) first = { ways: [next, build(part, first)] };
      for (let i = 0; i < least; i++) first = build(part, first);
      return first;
    }
  }
}
