// The rules about variables and files.
import { descriptionLimit, listLimit, reasonLimit, titleLimit } from "./checker.mjs";
import { tooLong, variableName } from "./forms.mjs";
import { longestSecret, shortestSecret } from "./generate.mjs";
import { find, split } from "./placeholder.mjs";
import { characters, item, join, joined } from "./problem.mjs";
import { checkValue, valueLimit, wholeValue } from "./value.mjs";

export function checkVariables(c) {
  for (const [name, variable] of c.manifest.env) {
    const field = join("env", name);
    const problem = variableName.problem(name);
    if (problem !== "") c.add(field, problem);
    checkSource(c, field, variable);
    if (variable.value !== null) checkFixedValue(c, field, variable);
    if (variable.generate !== null) checkGenerate(c, join(field, "generate"), variable.generate);
    if (variable.ask !== null) checkAsk(c, join(field, "ask"), variable.ask);
  }
  checkCircles(c);
}

export function checkFiles(c) {
  for (const [path, { content }] of c.manifest.files) {
    const field = join("files", path);
    c.path(field, path);
    c.placeholders(join(field, "content"), content);
  }
}

// A variable gets its value from exactly one place.
function checkSource(c, field, variable) {
  const given = ["value", "generate", "ask"].filter((source) => variable[source] !== null);
  if (given.length === 0) {
    c.add(field, "Değişkenin değerinin nereden geleceğini yazın: value, generate ya da ask.");
  } else if (given.length > 1) {
    c.add(field, `Bir değişkenin tek kaynağı olabilir, dosyada ise ${given.join(" ve ")} var. Yalnızca birini bırakın.`);
  }
}

function checkFixedValue(c, field, { value, secret, immutable }) {
  if (characters(value) > valueLimit) c.add(join(field, "value"), tooLong(valueLimit));
  if (immutable) c.add(join(field, "immutable"), "Yalnızca üretilen ya da sorulan bir değer kilitlenebilir. Bu alanı çıkarın.");
  if (!c.placeholders(join(field, "value"), value) || !secret) return;
  if (!split(value).parts.some((part) => part.placeholder)) {
    c.add(join(field, "secret"), "Dosyada açık yazılan bir değer gizli kalamaz, çünkü dosyayı herkes okuyabilir. value yerine generate ya da ask kullanın.");
  }
}

function checkGenerate(c, field, { type, length, bytes }) {
  c.oneOf(join(field, "type"), type, ["password", "hex", "base64", "uuid"]);
  checkSize(c, join(field, "length"), length, type === "password", "Uzunluk yalnızca password türünde yazılır. Bu alanı çıkarın.");
  checkSize(c, join(field, "bytes"), bytes, type === "hex" || type === "base64", "Bayt sayısı yalnızca hex ve base64 türlerinde yazılır. Bu alanı çıkarın.");
}

function checkSize(c, field, size, needed, unwanted) {
  if (needed && size === 0) c.add(field, "Bu alan zorunludur. Önerilen değer 32'dir.");
  else if (needed) c.number(field, size, shortestSecret, longestSecret);
  else if (size !== 0) c.add(field, unwanted);
}

function checkAsk(c, field, ask) {
  c.text(join(field, "title"), ask.title, titleLimit);
  c.text(join(field, "description"), ask.description, descriptionLimit);
  c.oneOf(join(field, "type"), ask.type, ["text", "multiline", "number", "boolean", "choice", "url", "email", "host", "secret"]);
  checkChoices(c, join(field, "choices"), ask);
  if (!checkPattern(c, join(field, "pattern"), ask)) return;
  checkSample(c, join(field, "example"), ask, ask.example);
  if (ask.type === "secret" && ask.default !== "") {
    c.add(join(field, "default"), "Gizli bir değerin varsayılanı olamaz, çünkü dosyayı herkes okuyabilir.");
    return;
  }
  checkSample(c, join(field, "default"), ask, ask.default);
}

// Checks a value that the author suggests: a default or an example.
function checkSample(c, field, ask, value) {
  if (value === "" || !c.argument(field, value)) return;
  const problem = checkValue(ask, value);
  if (problem !== "") c.add(field, `Bu değer alanın kendi kuralına uymuyor. ${problem}`);
}

function checkChoices(c, field, { type, choices }) {
  if (type !== "choice" && choices.length > 0) {
    c.add(field, "Seçenekler yalnızca choice türünde yazılır. Bu alanı çıkarın.");
  } else if (type === "choice" && choices.length < 2) {
    c.add(field, "En az iki seçenek yazın.");
  }
  c.count(field, choices.length, listLimit);
  for (const [i, { value, title }] of choices.entries()) {
    c.text(join(item(field, i), "value"), value, reasonLimit);
    c.text(join(item(field, i), "title"), title, titleLimit);
  }
  c.unique(field, choices.map(({ value }) => value));
}

// Says whether values can be compared with the regular expression of a field.
function checkPattern(c, field, { type, pattern }) {
  if (pattern === "") return true;
  const unwanted = type === "boolean" || type === "choice";
  const problem = unwanted ? "Bu türde düzenli ifade kullanılmaz. Bu alanı çıkarın." : wholeValue(pattern).problem;
  if (problem !== "") c.add(field, problem);
  return problem === "";
}

// Finds variables whose values contain each other, such as A with ${env.B} and B with ${env.A}.
function checkCircles(c) {
  const { env } = c.manifest;
  const finished = new Set();
  const follow = (name, way) => {
    const start = way.indexOf(name);
    if (start >= 0) {
      const circle = joined([...way.slice(start), name], " → ");
      c.add(join("env", name, "value"), `Değişkenler birbirini içeriyor ve değerleri hiç bulunamaz: ${circle}.`);
      return;
    }
    const value = env.get(name)?.value ?? null;
    if (finished.has(name) || value === null) return;
    for (const part of split(value).parts) {
      if (!part.placeholder) continue;
      const found = find(c.manifest, part.text);
      if (found.source === "env") follow(found.name, [...way, name]);
    }
    finished.add(name);
  };
  for (const name of env.keys()) follow(name, []);
}
