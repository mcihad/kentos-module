// Fills the fields of a manifest from JSON. It finds all mistakes, each with the path of its field, and not only the
// first one. A field that is missing or cannot be read gets the empty value of its type, so the rules can go on.
import { item, join } from "./problem.mjs";

export const text = { kind: "text", needs: "text", called: "tırnak içinde bir metin", empty: () => "" };
export const flag = { kind: "flag", called: "true ya da false", empty: () => false };
export const whole = { kind: "whole", needs: "number", called: "bir tam sayı", empty: () => 0 };
export const number = { kind: "number", needs: "number", called: "bir sayı", empty: () => 0 };
const anObject = { needs: "object", called: "{ } içinde bir nesne" };

export const list = (of) => ({ kind: "list", needs: "list", called: "[ ] içinde bir liste", of, empty: () => [] });

/** Entries whose names the author chooses. They keep the order of the file. */
export const map = (of) => ({ kind: "map", ...anObject, of, empty: () => new Map() });

/** Named fields. A name with "?" at the end may be missing. */
export function object(fields) {
  const described = Object.entries(fields).map(([written, type]) => ({ name: written.replace("?", ""), optional: written.endsWith("?"), type }));
  return {
    kind: "object",
    ...anObject,
    fields: described,
    empty: () => Object.fromEntries(described.map(({ name, type }) => [name, type.empty()])),
  };
}

/** A field whose absence means something else than its empty value. It is null then. */
export const absent = (type) => ({ kind: "absent", type, empty: () => null });

const found = { text: "bir metin", number: "bir sayı", object: "bir nesne", list: "bir liste" };

/** Returns the value of a type, and notes in the report what does not fit. */
export function fill(path, type, value, report) {
  if (type.kind === "absent") return fill(path, type.type, value, report);
  const fits = type.kind === "flag" ? value.kind === "true" || value.kind === "false" : value.kind === type.needs;
  if (!fits) {
    report.lose(path, `Bu alan ${type.called} olmalıdır, dosyada ise ${found[value.kind] ?? value.kind} var.`);
    return type.empty();
  }
  switch (type.kind) {
    case "text":
      return value.value;
    case "flag":
      return value.kind === "true";
    case "list":
      return value.items.map((entry, i) => fill(item(path, i), type.of, entry, report));
    case "map": {
      const entries = type.empty();
      eachEntry(path, value, report, (name, entry) => entries.set(name, fill(join(path, name), type.of, entry, report)));
      return entries;
    }
    case "object":
      return fillFields(path, type, value, report);
    default:
      return fillNumber(path, type, value.value, report);
  }
}

function fillNumber(path, type, value, report) {
  if (Math.abs(value) > 2 ** 53) report.lose(path, "Bu sayı çok büyük.");
  // A whole number may also be written as 8080.0. JSON Schema accepts that too.
  else if (type.kind === "whole" && !Number.isInteger(value)) report.lose(path, "Bu alan bir tam sayı olmalıdır.");
  else return value;
  return 0;
}

function eachEntry(path, value, report, use) {
  const known = new Set();
  for (const [name, entry] of value.entries) {
    if (known.has(name)) report.add(join(path, name), "Bu ad aynı yerde iki kez yazılmış. Birini silin.");
    else use(name, entry);
    known.add(name);
  }
}

// A text, a list, or an object that is given is never empty, so there is only one way to say that something is missing.
function fillFields(path, type, value, report) {
  const result = type.empty();
  const given = new Set();
  eachEntry(path, value, report, (name, entry) => {
    const field = type.fields.find((known) => known.name === name);
    if (field === undefined) {
      const names = type.fields.map((known) => known.name).join(", ");
      report.add(join(path, name), `Bu alan bilinmiyor. Burada kullanılabilen alanlar: ${names}.`);
      return;
    }
    given.add(name);
    result[name] = fill(join(path, name), field.type, entry, report);
  });
  if (!report.readable(path)) return result;
  for (const { name, optional, type: { kind } } of type.fields) {
    const field = join(path, name);
    if (!given.has(name)) {
      if (!optional) report.lose(field, "Bu alan zorunludur.");
    } else if (optional && isEmpty(kind, result[name])) {
      report.lose(field, "Bu alan boş ya da 0 olamaz. Gerekmiyorsa dosyadan çıkarın.");
    } else if (kind !== "whole" && isEmpty(kind, result[name])) {
      report.lose(field, "Bu alan boş olamaz.");
    }
  }
  return result;
}

// Limits decide about a required number, and false says as much as true.
function isEmpty(kind, value) {
  if (kind === "text" || kind === "list") return value.length === 0;
  return kind === "map" ? value.size === 0 : kind === "whole" && value === 0;
}
