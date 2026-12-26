// The rules about the content of a manifest. They are the ones of the panel, with the same messages.
import { Checker, descriptionLimit, entryLimit, listLimit, nameLimit, reasonLimit, tableLimit, titleLimit, variableLimit } from "./checker.mjs";
import { checkAddresses, checkProcesses, checkSharedNames, checkTasks, checkVolumes } from "./check-processes.mjs";
import { checkAccess, checkExposes, checkInternet, checkPrivileges, checkProvides, checkRequires } from "./check-services.mjs";
import { checkFiles, checkVariables } from "./check-variables.mjs";
import { buildKitArgument, buildName, buildPath, iconFile, moduleID, moduleVersion, webAddress } from "./forms.mjs";
import { checkLengths } from "./length.mjs";
import { byBytes, item, join } from "./problem.mjs";
import { compareVersions, isVersion } from "./version.mjs";

/** Notes everything that breaks a rule. */
export function check(manifest, report) {
  const c = new Checker(manifest, report);
  checkModule(c);
  if (!checkSizes(c)) return;
  checkImages(c);
  checkRequires(c);
  checkProvides(c);
  checkExposes(c);
  checkAccess(c);
  checkInternet(c);
  checkPrivileges(c);
  checkVariables(c);
  checkFiles(c);
  checkProcesses(c);
  checkTasks(c);
  checkVolumes(c);
  checkAddresses(c);
  checkSharedNames(c);
  checkLengths(manifest, report);
}

function checkModule(c) {
  const { manifest } = c;
  c.text("$schema", manifest.$schema, reasonLimit);
  c.form("minPlatformVersion", manifest.minPlatformVersion, moduleVersion);
  c.form("id", manifest.id, moduleID);
  c.text("name", manifest.name, nameLimit);
  c.text("description", manifest.description, descriptionLimit);
  c.oneOf("category", manifest.category, ["application", "worker", "database", "cache", "storage", "queue", "tool"]);
  c.form("icon", manifest.icon, iconFile);
  c.form("version", manifest.version, moduleVersion);
  checkBreakingVersions(c);
  c.text("publisher", manifest.publisher, titleLimit);
  c.form("homepage", manifest.homepage, webAddress);
  c.form("repository", manifest.repository, webAddress);
  c.text("license", manifest.license, titleLimit);
}

function checkBreakingVersions(c) {
  const { breakingVersions, version } = c.manifest;
  c.count("breakingVersions", breakingVersions.length, tableLimit);
  c.unique("breakingVersions", breakingVersions);
  const comparable = isVersion(version);
  for (const [i, breaking] of breakingVersions.entries()) {
    const field = item("breakingVersions", i);
    if (c.form(field, breaking, moduleVersion) && comparable && compareVersions(breaking, version) > 0) {
      c.add(field, `Bu sürüm, modülün kendi sürümünden (${version}) yeni olamaz.`);
    }
  }
}

// The other rules compare entries with each other, which would take minutes for a hostile file with thousands of them.
function checkSizes(c) {
  const sizes = [
    ["requires", entryLimit], ["provides", entryLimit], ["exposes", entryLimit], ["access", entryLimit], ["env", variableLimit],
    ["files", entryLimit], ["processes", entryLimit], ["tasks", entryLimit], ["volumes", entryLimit], ["addresses", entryLimit],
  ].map(([field, limit]) => [field, c.manifest[field].size, limit]);
  for (const [name, { ports, temporary }] of c.manifest.processes) {
    sizes.push([join("processes", name, "ports"), ports.size, entryLimit], [join("processes", name, "temporary"), temporary.length, entryLimit]);
  }
  return sizes.map(([field, size, limit]) => c.count(field, size, limit)).every(Boolean);
}

// Checks where the module gets its image from.
function checkImages(c) {
  const { image, build } = c.manifest;
  if (image === "" && build === null) {
    c.add("image", "Modülün imajını yazın. İmajı depodaki bir Dockerfile üretiyorsa bunun yerine build alanını kullanın.");
  } else if (image !== "" && build !== null) {
    c.add("build", "image ve build birlikte kullanılamaz. Birini dosyadan çıkarın.");
  }
  c.image("image", image);
  if (build === null) return;
  c.form("build.context", build.context, buildPath);
  c.form("build.dockerfile", build.dockerfile, buildPath);
  c.form("build.target", build.target, buildName);
  c.count("build.arguments", build.arguments.size, listLimit);
  for (const name of [...build.arguments.keys()].sort(byBytes)) {
    const field = join("build.arguments", name);
    const problem = buildName.problem(name);
    if (problem !== "") {
      c.add(field, problem);
    } else if (buildKitArgument.test(name)) {
      c.add(field, "BUILDKIT_ ile başlayan adlar, imajı üreten programın kendi ayarlarıdır ve burada kullanılamaz. Başka bir ad seçin.");
    }
    c.argument(field, build.arguments.get(name));
  }
}
