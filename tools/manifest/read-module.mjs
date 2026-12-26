// Reads a module from its folder: the manifest, the icon beside it, and whether the Dockerfile of "build" exists.
import { closeSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { join as joinPath, posix, relative, sep } from "node:path";
import { maxIconSize, readIcon } from "./icon.mjs";
import { maxSize, parse } from "./parse.mjs";

/** The name of the manifest in the root of a module. */
export const fileName = "kentos.module.json";

/**
 * @returns {{manifest?: object, text?: string, icon?: string, problems: {field: string, message: string}[]}} The icon is a
 * data address, or empty. The module is only valid without problems.
 */
export function readModule(folder, name = fileName) {
  const { content, problem } = readStart(folder, name, maxSize);
  if (problem !== undefined) return { problems: [{ field: "", message: problem }] };
  const { manifest, problems } = parse(content);
  if (manifest === undefined) return { problems };
  const beside = posix.dirname(name);
  let icon = "";
  if (manifest.icon !== "") {
    const file = readStart(folder, posix.join(beside, manifest.icon), maxIconSize);
    const read = file.problem === undefined ? readIcon(manifest.icon, file.content) : file;
    if (read.problem) problems.push({ field: "icon", message: read.problem });
    else icon = read.address;
  }
  if (manifest.build !== null) problems.push(...buildProblems(folder, beside, manifest.build));
  return { manifest, text: content.toString(), icon, problems };
}

// A module can come from anybody, so no link in it leads out of its folder.
function insideOf(folder, name) {
  const root = realpathSync(folder);
  const path = realpathSync(joinPath(root, name));
  const way = relative(root, path);
  if (way === ".." || way.startsWith(`..${sep}`) || joinPath(root, way) !== path) throw new Error("outside of the folder");
  return path;
}

// Stops one byte after the limit, which is enough to see that the file is too large.
function readStart(folder, name, limit) {
  try {
    const path = insideOf(folder, name);
    if (!statSync(path).isFile()) throw new Error("no file");
    const file = openSync(path, "r");
    try {
      const content = Buffer.alloc(limit + 1);
      let length = 0;
      for (let read = 1; read > 0 && length < content.length; length += read) {
        read = readSync(file, content, length, content.length - length, null);
      }
      return { content: content.subarray(0, length) };
    } finally {
      closeSync(file);
    }
  } catch (error) {
    if (error.code === "ENOENT") return { problem: `Dosya bulunamadı: ${name}.` };
    return { problem: `Dosya okunamadı: ${name}. İzinlerini denetleyin. Klasörün dışını gösteren bir bağlantı da kullanılamaz.` };
  }
}

function buildProblems(folder, beside, build) {
  const context = posix.join(beside, build.context);
  if (!has(folder, context, "isDirectory")) return [{ field: "build.context", message: `Bu klasör yok: ${context}.` }];
  const dockerfile = posix.join(context, build.dockerfile || "Dockerfile");
  if (has(folder, dockerfile, "isFile")) return [];
  return [{ field: "build.dockerfile", message: `Dockerfile bulunamadı: ${dockerfile}. Yolu context klasöründen başlayarak yazın.` }];
}

function has(folder, name, kind) {
  try {
    return statSync(insideOf(folder, name))[kind]();
  } catch {
    return false;
  }
}
