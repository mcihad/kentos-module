// Joins the modules of a folder to the file index.json of a catalog.
import { readdirSync } from "node:fs";
import { join as joinPath } from "node:path";
import { Checker, nameLimit } from "./checker.mjs";
import { byBytes, Report, trimSpace } from "./problem.mjs";
import { fileName, readModule } from "./read-module.mjs";

const indexVersion = 1;
const maxModules = 1000;
const maxIndexSize = 20_000_000;

/**
 * Files beside the folders of the modules, and folders whose name starts with a dot, are ignored.
 *
 * @returns {{index?: string, modules?: object[], invalid?: {name: string, problems: object[]}[]}} The index is only there if
 * every module is valid. A problem of the catalog itself has the name of the folder.
 */
export function buildIndex(folder, name) {
  const failed = (message, field = "") => ({ invalid: [{ name: folder, problems: [{ field, message }] }] });
  const report = new Report();
  if (trimSpace(name) === "") report.add("name", "Kataloğun bir adı olmalıdır.");
  new Checker(undefined, report).text("name", name, nameLimit);
  if (report.problems.length > 0) return failed(report.problems[0].message, "name");
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return failed("Klasör okunamadı. Yolunu ve izinlerini denetleyin.");
  }
  const modules = [];
  const invalid = [];
  const known = new Set();
  const folders = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name);
  for (const one of folders.sort(byBytes)) {
    const module = readModule(joinPath(folder, one));
    const problems = module.problems.length > 0 ? module.problems : catalogProblems(module.manifest, known);
    if (problems.length > 0) invalid.push({ name: one, problems });
    else modules.push(module);
  }
  if (invalid.length > 0) return { invalid };
  if (modules.length === 0) return failed(`Klasörde modül yok. Her modül, içinde ${fileName} dosyası olan kendi klasöründe durur.`);
  if (modules.length > maxModules) return failed(`Bir katalogda en fazla ${maxModules} modül olabilir.`);
  const index = writeIndex(name, modules);
  if (Buffer.byteLength(index) > maxIndexSize) return failed(`Katalog en fazla ${maxIndexSize / 1_000_000} MB olabilir.`);
  return { index, modules };
}

function catalogProblems({ build, id }, known) {
  if (build !== null) {
    return [{ field: "build", message: "Katalogdaki bir modülün hazır bir imajı olmalıdır. build yalnızca bir depodan kurulan modüller içindir." }];
  }
  if (known.has(id)) return [{ field: "id", message: "Bu katalogda aynı kimlikle bir modül daha var. Yalnızca ilki kullanılır." }];
  known.add(id);
  return [];
}

// Joins the file by hand, because JSON.stringify would change the spaces of the manifests. They are valid JSON, so the
// result is too.
function writeIndex(name, modules) {
  const quotedName = JSON.stringify(name).replace(/[<>&]/g, (character) => `\\u00${character.charCodeAt(0).toString(16)}`);
  const entries = modules.map(({ icon, text }) => `\n{"icon": "${icon}", "manifest": ${trimSpace(text)}}`);
  return `{\n"catalogVersion": ${indexVersion},\n"name": ${quotedName},\n"modules": [${entries.join(",")}\n]\n}\n`;
}
