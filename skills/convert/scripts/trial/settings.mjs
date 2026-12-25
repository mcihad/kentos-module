// The answers for a trial, which an administrator would give in KentOS. They stay in a file between two trials, so a
// developer can change them, and a secret that encrypts stored data stays the same.
import { generated } from "../manifest/generate.mjs";
import { checkValue } from "../manifest/value.mjs";

/** This text stands for the address that the trial itself opens. */
export const here = "localhost";

/** In a container, this name leads to the computer of the developer. */
export const thisComputer = "host.docker.internal";

/** The name of the image that the developer builds for the trial. No registry has it. */
export const ownImage = ({ id }) => `kentos-trial-${id}`;

// These kinds are always servers of the institution, for which no container can stand in.
const onlyOutside = new Set(["http", "tcp"]);

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === "string";

/**
 * Completes the settings of a former trial, or makes new ones.
 *
 * @param {object} given The settings of the former trial, or an empty object.
 * @returns {{settings?: object, forgotten: string[], problems: {field: string, message: string}[]}} What the manifest does not
 * know any more is forgotten. Without settings, the given ones have another form.
 */
export function completeSettings(manifest, given) {
  const problems = [];
  const forgotten = [];
  const wrong = (field, message) => problems.push({ field, message });
  for (const field of ["env", "addresses", "servers", "images"]) {
    const values = given[field] ?? {};
    if (!isObject(values)) wrong(field, "{ } ile yazılmış bir nesne olmalıdır.");
    else if (field !== "servers") Object.keys(values).filter((name) => !isText(values[name])).forEach((name) => wrong(`${field}.${name}`, "Tırnak içinde bir metin olmalıdır."));
  }
  if (given.without !== undefined && !(Array.isArray(given.without) && given.without.every(isText))) wrong("without", '["mail"] gibi bir liste olmalıdır.');
  if (problems.length > 0) return { forgotten, problems };

  const { image = ownImage(manifest), port = 8080 } = given;
  if (!isText(image) || image === "") wrong("image", "Bir imajın adı olmalıdır.");
  if (!Number.isInteger(port) || port < 1024 || port > 65000) wrong("port", "1024 ile 65000 arasında bir sayı olmalıdır.");

  // Returns the former values of names that the manifest still has.
  const kept = (field, known) => {
    const values = Object.entries(given[field] ?? {});
    forgotten.push(...values.filter(([name]) => !known.has(name)).map(([name]) => `${field}.${name}`));
    return new Map(values.filter(([name]) => known.has(name)));
  };

  const env = {};
  const answers = kept("env", new Map([...manifest.env].filter(([, { value }]) => value === null)));
  for (const [name, { ask, generate }] of manifest.env) {
    if (generate !== null) env[name] = answers.get(name) || generated(generate);
    if (ask === null) continue;
    env[name] = answers.get(name) ?? proposedAnswer(ask);
    const problem = checkValue(ask, env[name]);
    if (problem !== "") wrong(`env.${name}`, `${ask.title}: ${problem}`);
  }

  const addresses = {};
  const opened = kept("addresses", manifest.addresses);
  for (const name of manifest.addresses.keys()) {
    addresses[name] = opened.get(name) ?? here;
    if (addresses[name] !== here && addresses[name] !== "" && !/^https?:\/\/[^/]+$/.test(addresses[name])) {
      wrong(`addresses.${name}`, `"${here}", boş bir metin ya da https://ornek.example.org gibi bir adres olmalıdır.`);
    }
  }

  const isOutside = ([, { kind }]) => onlyOutside.has(kind);
  const optional = [...manifest.requires].filter(([, requirement]) => requirement.optional);
  const without = (given.without ?? optional.filter(isOutside).map(([name]) => name)).filter((name) => {
    if (manifest.requires.has(name)) return true;
    forgotten.push(`without.${name}`);
    return false;
  });
  for (const name of without) {
    if (!manifest.requires.get(name).optional) wrong(`without.${name}`, "Modül bu gereksinim olmadan kurulamaz.");
  }

  const connected = new Map([...manifest.requires].filter(([name]) => !without.includes(name)));
  const images = Object.fromEntries(kept("images", manifest.requires));
  const servers = Object.fromEntries(kept("servers", connected));
  for (const [i, [name, { kind }]] of [...connected].filter(isOutside).entries()) {
    // A program on this computer can play the server.
    servers[name] ??= { host: thisComputer, port: port + 100 + i, ...(kind === "http" ? { token: "" } : {}) };
  }
  for (const [name, server] of Object.entries(servers)) {
    if (/^[A-Za-z0-9.-]+$/.test(server?.host ?? "") && Number.isInteger(server.port)) continue;
    wrong(`servers.${name}`, "host bir sunucunun adı ya da IP adresi, port bir sayı olmalıdır.");
  }
  const settings = { image, port, env, addresses, without, servers, images };
  forgotten.push(...Object.keys(given).filter((name) => !Object.hasOwn(settings, name)));
  return { settings, forgotten, problems };
}

// The first trial also answers what is optional, so every function can be tried. Only an invented address, key, or certificate
// would break something.
const staysOpen = new Set(["secret", "multiline", "url", "host"]);

function proposedAnswer(ask) {
  if (ask.default !== "" || (ask.optional && staysOpen.has(ask.type))) return ask.default;
  const usual = {
    choice: ask.choices[0]?.value, boolean: "true", number: "1", url: "https://ornek.example.org", email: "bilgi@example.org",
    host: "ornek.example.org", secret: generated({ type: "password", length: 20 }),
  };
  const answers = ask.optional && ask.type !== "email" ? [ask.example] : [ask.example, usual[ask.type] ?? "Deneme"];
  return answers.find((answer) => answer !== "" && checkValue(ask, answer) === "") ?? "";
}
