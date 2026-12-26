// Writes the folder of a trial beside the manifest. It contains the answers of the trial, so it never gets into Git.
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildCompose } from "./compose.mjs";
import { completeSettings } from "./settings.mjs";
import { toYAML } from "./yaml.mjs";

/** The name of the folder. The templates of ".dockerignore" keep it out of the image. */
export const trialName = "kentos.trial";

const onlyOwner = 0o600;
const everybody = 0o644;

/**
 * @param {string} folder The folder of the trial.
 * @returns {{settings?: object, pages?: object[], forgotten?: string[], problems: {field: string, message: string}[]}} With
 * problems, at most the settings are written, so the developer can correct them.
 */
export function writeTrial(manifest, folder) {
  mkdirSync(folder, { recursive: true });
  // A module can come from anybody, so no link in it leads this script to another folder.
  if (!lstatSync(folder).isDirectory()) return { problems: [{ field: "", message: `${folder} bir klasör değil.` }] };
  chmodSync(folder, 0o700);
  replace(join(folder, ".gitignore"), "*\n", onlyOwner);

  const path = join(folder, "settings.json");
  const given = readSettings(path);
  if (given === undefined) return { problems: [{ field: "", message: `${path} okunamadı. İçinde { } ile yazılmış geçerli bir JSON nesnesi olmalıdır.` }] };
  const { settings, forgotten, problems } = completeSettings(manifest, given);
  if (settings !== undefined) replace(path, `${JSON.stringify(settings, null, 2)}\n`, onlyOwner);
  if (problems.length > 0) return { forgotten, problems };

  const { compose, files, tables, pages } = buildCompose(manifest, settings);
  // The process reads them with another user. The folder itself keeps other people of this computer out.
  for (const [name, content] of files) replace(join(folder, name), content, everybody);
  for (const name of tables) {
    const file = join(folder, name);
    if (!existsSync(file)) replace(file, "-- Bu modülün eriştiği tabloları ve birkaç örnek kaydı buraya SQL olarak yazın.\n", everybody);
  }
  replace(join(folder, "compose.yaml"), `# Written by "trial". Change settings.json, and run the command again.\n${toYAML(compose)}`, onlyOwner);
  return { settings, pages, forgotten, problems };
}

function readSettings(path) {
  if (!existsSync(path)) return {};
  try {
    const read = JSON.parse(readFileSync(path, "utf8"));
    return typeof read === "object" && read !== null && !Array.isArray(read) ? read : undefined;
  } catch {
    return undefined;
  }
}

// Puts a new file in the place of the old one. If the old one is a link, its target stays as it is.
function replace(path, content, mode) {
  const next = `${path}.new`;
  rmSync(next, { force: true });
  writeFileSync(next, content, { flag: "wx" });
  // The rights at the creation also depend on the settings of the shell.
  chmodSync(next, mode);
  renameSync(next, path);
}
