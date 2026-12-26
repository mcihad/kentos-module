// The placeholders of a manifest, such as ${requires.database.uri}.
import { list, quoted } from "./problem.mjs";
import { isSecretOutput, outputNames } from "./outputs.mjs";

/**
 * Splits a text at its placeholders. "$${" writes "${" itself.
 *
 * @returns {{parts: {text: string, placeholder?: boolean}[], problem: string}}
 */
export function split(text) {
  const parts = [];
  while (text !== "") {
    const start = text.indexOf("${");
    if (start < 0) {
      parts.push({ text });
      break;
    }
    const before = text.slice(0, start);
    const rest = text.slice(start + 2);
    if (before.endsWith("$")) {
      parts.push({ text: before.slice(0, -1) }, { text: "${" });
      text = rest;
      continue;
    }
    const end = rest.indexOf("}");
    if (end < 0) {
      return { parts: [], problem: '"${" ile başlayan bir yer tutucu "}" ile kapanmamış. Yer tutucu değilse "$${" yazın.' };
    }
    parts.push({ text: before }, { text: rest.slice(0, end), placeholder: true });
    text = rest.slice(end + 1);
  }
  return { parts, problem: "" };
}

/**
 * Returns what a placeholder points to, and why it points to nothing. The source is its first word. The name is the entry
 * of the manifest, or for module and installation the value.
 */
export function find(manifest, placeholder) {
  const words = placeholder.split(".");
  const [source, name = "", output = ""] = words;
  const problem = (known, names, values) => problemOf(placeholder, words, known, names, values);
  const found = (text) => ({ source, name, output, problem: text });
  switch (source) {
    case "requires": {
      const requirement = manifest.requires.get(name);
      const values = outputNames(requirement?.kind);
      // The kind is unknown, and this is its only problem.
      if (requirement !== undefined && values.length === 0) return found("");
      return found(problem(requirement !== undefined, [...manifest.requires.keys()], values));
    }
    case "access":
      return found(problem(manifest.access.has(name), [...manifest.access.keys()], outputNames("postgresql")));
    case "addresses":
      return found(problem(manifest.addresses.has(name), [...manifest.addresses.keys()], ["host", "url"]));
    case "processes":
      return found(problem(manifest.processes.has(name), [...manifest.processes.keys()], ["host"]));
    case "env":
      return found(problem(manifest.env.has(name), [...manifest.env.keys()]));
    case "module":
      return found(problem(name === "id" || name === "version", ["id", "version"]));
    case "installation":
      return found(problem(name === "code" || name === "name", ["code", "name"]));
    default:
      return found(`${quoted(placeholder)} adında bir yer tutucu yok. Yer tutucular requires, access, env, addresses, processes, module ya da installation ile başlar. Yer tutucu değilse "$\${" yazın.`);
  }
}

// A source without values has only two words.
function problemOf(placeholder, words, known, names, values) {
  const wanted = values === undefined ? 2 : 3;
  if (!known) return `${quoted(placeholder)} yer tutucusundaki ad yok. ${words[0]} için kullanılabilen adlar: ${list(names)}.`;
  if (wanted === 3 && !values.includes(words[2])) {
    return `${quoted(placeholder)} yer tutucusundaki değer yok. Kullanılabilen değerler: ${list(values)}.`;
  }
  return words.length > wanted ? `${quoted(placeholder)} yer tutucusunda fazladan bir nokta var.` : "";
}

/**
 * Says whether the value of a variable must be hidden: because the manifest says so, because it is generated or asked for
 * as a secret, or because it contains another secret. An unknown variable counts as secret. The answers are remembered, so
 * the same variable is not followed twice.
 */
export function isSecret(manifest, name, answers = new Map()) {
  if (answers.has(name)) return answers.get(name);
  answers.set(name, false); // Ends a circle, which has a problem of its own.
  const variable = manifest.env.get(name);
  let answer = false;
  if (variable === undefined || variable.secret || variable.generate !== null) answer = true;
  else if (variable.ask !== null) answer = variable.ask.type === "secret";
  else if (variable.value !== null) answer = containsSecret(manifest, variable.value, answers);
  answers.set(name, answer);
  return answer;
}

/** Says whether a text of the manifest has a placeholder with a secret value. */
export function containsSecret(manifest, text, answers = new Map()) {
  return split(text).parts.some((part) => {
    if (!part.placeholder) return false;
    const { source, name, output } = find(manifest, part.text);
    if (source === "requires" || source === "access") return isSecretOutput(output);
    return source === "env" && isSecret(manifest, name, answers);
  });
}
