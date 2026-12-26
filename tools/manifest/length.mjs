// How long texts become when the panel replaces their placeholders. Linux starts no process with a variable of 128 KB.
import { generatedLength } from "./generate.mjs";
import { join } from "./problem.mjs";
import { find, split } from "./placeholder.mjs";
import { Resolver } from "./resolve.mjs";

// In bytes.
const replacedLimit = 100_000;
const togetherLimit = 500_000;

/** Notes each text that is too long after replacing, or one if only all of them together are too long. */
export function checkLengths(manifest, report) {
  const meter = new Meter(manifest);
  const problems = [];
  let together = 0;
  let longest = 0;
  let longestField = "";
  const add = (field, length, limit) => {
    if (length > limit) {
      problems.push([field, `Yer tutucuların yerine değerleri konunca bu metin ${limit / 1000} KB sınırını aşıyor. Metni kısaltın ya da daha az yer tutucu kullanın.`]);
    }
    together += length;
    if (length > longest) [longest, longestField] = [length, field];
  };
  for (const [name, { value }] of manifest.env) add(value === null ? join("env", name) : join("env", name, "value"), meter.variable(name), replacedLimit);
  for (const [path, { content }] of manifest.files) add(join("files", path, "content"), meter.text(content), togetherLimit);
  for (const [name, { token, admin }] of manifest.provides) {
    add(join("provides", name, "token"), meter.text(token), replacedLimit);
    if (admin === null) continue;
    add(join("provides", name, "admin", "user"), meter.text(admin.user), replacedLimit);
    add(join("provides", name, "admin", "password"), meter.text(admin.password), replacedLimit);
  }
  if (problems.length === 0 && together > togetherLimit) {
    problems.push([longestField, `Değişkenler, dosyalar ve hizmet hesapları, yer tutucuların yerine değerleri konunca birlikte ${togetherLimit / 1000} KB sınırını aşıyor. En uzunu bu metin. Onu kısaltın ya da daha az yer tutucu kullanın.`]);
  }
  for (const [field, message] of problems) report.add(field, message);
}

// Only adds numbers and builds no text, because three short variables that repeat each other can stand for more than the
// memory of a computer.
class Meter {
  #lengths = new Map();

  constructor(manifest) {
    this.manifest = manifest;
    this.resolver = new Resolver(manifest, {});
  }

  text(text) {
    let length = 0;
    for (const part of split(text).parts) {
      length = Math.min(length + (part.placeholder ? this.#placeholder(part.text) : Buffer.byteLength(part.text)), togetherLimit + 1);
    }
    return length;
  }

  // What is unknown counts as nothing. A wrong placeholder has a problem of its own.
  #placeholder(placeholder) {
    const found = find(this.manifest, placeholder);
    if (found.problem !== "" || found.source === "requires") return 0;
    return found.source === "env" ? this.variable(found.name) : Buffer.byteLength(this.resolver.outside(placeholder, found));
  }

  variable(name) {
    if (this.#lengths.has(name)) return this.#lengths.get(name);
    this.#lengths.set(name, 0); // Ends a circle, which has a problem of its own.
    const { value, ask, generate } = this.manifest.env.get(name);
    let length = 0;
    if (value !== null) length = this.text(value);
    else if (ask !== null) length = Buffer.byteLength(ask.default);
    else if (generate !== null) length = generatedLength(generate);
    this.#lengths.set(name, length);
    return length;
  }
}
