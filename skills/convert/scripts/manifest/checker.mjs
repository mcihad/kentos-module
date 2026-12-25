// What all rules about the content of a manifest use.
import {
  containerPath, control, dockerPath, imageName, invisible, kernelPath, latestTag, misplaced, partName, systemPath, tooLong,
} from "./forms.mjs";
import { characters, item, join, list, quoted, trimSpace } from "./problem.mjs";
import { find, split } from "./placeholder.mjs";
import { cut } from "./version.mjs";
import { isShell } from "./shell.mjs";

// The limits of texts for people, in characters.
export const nameLimit = 60;
export const titleLimit = 100;
export const reasonLimit = 300;
export const descriptionLimit = 500;
// Keeps out reasons such as "gerekli", with which an administrator cannot decide.
const shortestReason = 10;

// The limits of lists, and of texts for programs.
export const entryLimit = 20;
export const variableLimit = 200;
export const listLimit = 50;
export const tableLimit = 200;
const argumentLimit = 100;
const argumentLength = 4000;

/** Notes what breaks a rule. The decoder made sure before that each required field is there and that none is empty. */
export class Checker {
  /** Remembers which variables are secret. */
  secrets = new Map();

  constructor(manifest, report) {
    this.manifest = manifest;
    this.report = report;
  }

  add(field, message) {
    this.report.add(field, message);
  }

  /** Checks a text that must have a form. It says whether the text is there and right. */
  form(field, value, form) {
    if (value === "") return false;
    const problem = form.problem(value);
    if (problem !== "") this.add(field, problem);
    return problem === "";
  }

  /** Checks one line that a person reads. */
  text(field, value, limit) {
    if (value === "") return;
    if (trimSpace(value) === "") {
      this.add(field, "Bu alan boş olamaz.");
    } else if (characters(value) > limit) {
      this.add(field, tooLong(limit));
    } else if (invisible.test(value)) {
      this.add(field, "Bu metinde satır sonu ya da görünmeyen bir karakter var. Metni tek satırda, düz yazıyla yazın.");
    } else if (misplaced.test(value)) {
      this.add(field, "Bu metinde yer tutucu kullanılamaz. Yer tutucular yalnızca değişkenlerin değerinde, dosyaların içeriğinde ve sunulan hizmetin hesabında değiştirilir.");
    }
  }

  /** Checks why a module needs something. */
  reason(field, value) {
    if (value !== "" && characters(trimSpace(value)) < shortestReason) {
      this.add(field, `Gerekçeyi yöneticinin anlayacağı bir cümleyle yazın; en az ${shortestReason} karakter olmalıdır.`);
    } else {
      this.text(field, value, reasonLimit);
    }
  }

  /** Checks a text that a program gets as it is, and says whether it is right. */
  argument(field, value) {
    if (characters(value) > argumentLength) {
      this.add(field, tooLong(argumentLength));
    } else if (control.test(value)) {
      this.add(field, "Bu metinde bir denetim karakteri var. Onu silin.");
    } else if (misplaced.test(value)) {
      this.add(field, "Yer tutucular burada değiştirilmez. Değeri env altında bir değişkenle verin; program onu ortamdan okur.");
    } else {
      return true;
    }
    return false;
  }

  /** Checks a list of arguments. A shell needs an image with a shell, so it is said here and not only at the installation. */
  command(field, command) {
    this.count(field, command.length, argumentLimit);
    command.forEach((argument, i) => this.argument(item(field, i), argument));
    if (command.length === 0) return;
    if (trimSpace(command[0]) === "") {
      this.add(item(field, 0), "Önce programın adını yazın.");
    } else if (isShell(command[0]) && !this.manifest.privileges.has("shell")) {
      this.add(item(field, 0), `${quoted(command[0])} bir kabuktur ve imajda kabuk bulunmasını gerektirir. Programı doğrudan çalıştırın ya da shell ayrıcalığını gerekçesiyle isteyin.`);
    }
  }

  /** Explains what is wrong with the name of an image, because authors often copy a short one from elsewhere. */
  image(field, image) {
    if (image === "") return;
    const example = " Örneğin docker.io/library/redis:8.4.";
    const { version } = this.manifest;
    const lastPart = cut(image.slice(image.lastIndexOf("/") + 1), "@")[0];
    const tag = cut(lastPart, ":")[1];
    // The real tag is not built, because a long version could stand in it thousands of times.
    const versions = tag.split("${version}").length - 1;
    const length = Buffer.byteLength(tag) + versions * (Buffer.byteLength(version) - "${version}".length);
    if (image.replaceAll("${version}", "").includes("${")) {
      this.add(field, "İmaj adında yalnızca ${version} yer tutucusu kullanılabilir.");
    } else if (latestTag.test(image)) {
      this.add(field, `latest sürümü kullanılamaz, çünkü içeriği haber verilmeden değişir. Belirli bir sürüm yazın.${example}`);
    } else if (!image.includes("/") || !/[.:]/.test(cut(image, "/")[0])) {
      this.add(field, `Adın başına imaj deposunu da yazın.${example}`);
    } else if (!lastPart.includes(":")) {
      this.add(field, `İmajın sürümünü de yazın.${example}`);
    } else if (!/[0-9]/.test(tag) && !(versions > 0 && /[0-9]/.test(version))) {
      this.add(field, `İmajın sürümünde bir rakam bulunmalıdır; stable ya da alpine gibi adlar haber verilmeden başka bir imaja geçer.${example}`);
    } else if (length > 128) {
      this.add(field, "İmajın sürümü en fazla 128 karakter olabilir.");
    } else {
      this.form(field, image, imageName);
    }
  }

  /** Checks a path in a container over which a volume, a temporary folder, or a file is mounted. */
  path(field, path) {
    const problem = pathProblem(path);
    if (problem !== "") this.add(field, problem);
  }

  /** Checks a text in which placeholders are replaced, and says whether all of them exist. */
  placeholders(field, value) {
    const { parts, problem } = split(value);
    const broken = control.test(value) ? "Bu metinde bir denetim karakteri var. Onu silin." : problem;
    if (broken !== "") {
      this.add(field, broken);
      return false;
    }
    let valid = true;
    for (const part of parts) {
      if (!part.placeholder) continue;
      const found = find(this.manifest, part.text);
      if (found.problem === "") continue;
      valid = false;
      // The name may be right if its entry could not be read.
      if (this.report.readable(join(found.source, found.name))) this.add(field, found.problem);
    }
    return valid;
  }

  oneOf(field, value, allowed) {
    if (value !== "" && !allowed.includes(value)) {
      this.add(field, `${quoted(value)} burada kullanılamaz. Şunlardan birini yazın: ${list(allowed)}.`);
    }
  }

  /** Says whether a list or an object is small enough. */
  count(field, count, limit) {
    if (count > limit) this.add(field, `Burada en fazla ${limit} öğe olabilir, dosyada ${count} tane var.`);
    return count <= limit;
  }

  unique(field, values) {
    const seen = new Set();
    for (const [i, value] of values.entries()) {
      if (seen.has(value)) this.add(item(field, i), `${quoted(value)} listede iki kez var. Birini silin.`);
      seen.add(value);
    }
  }

  number(field, value, least, most) {
    if (value < least || value > most) this.add(field, `${least} ile ${most} arasında bir sayı yazın.`);
  }

  /** Checks a number from 1 whose field may be missing. */
  optionalNumber(field, value, most) {
    if (value !== 0) this.number(field, value, 1, most);
  }

  /** Checks how the entries are called. */
  partNames(field, entries) {
    for (const name of entries.keys()) {
      const problem = partName.problem(name);
      if (problem !== "") this.add(join(field, name), problem);
    }
  }

  /**
   * Checks a name that must exist somewhere else in the manifest, and says whether it does. A target that could not be
   * read has a problem of its own.
   */
  refer(field, name, target, known) {
    if (name === "" || known.has(name)) return name !== "";
    if (this.report.readable(target)) {
      this.add(field, `${target} altında ${quoted(name)} adı yok. Oradaki adlar: ${list([...known.keys()])}.`);
    }
    return false;
  }

  /** Finds the port that a service or an address names in its fields process and port. */
  port(field, processName, portName) {
    const { processes } = this.manifest;
    if (!this.refer(join(field, "process"), processName, "processes", processes)) return undefined;
    const { ports } = processes.get(processName);
    if (!this.refer(join(field, "port"), portName, join("processes", processName, "ports"), ports)) return undefined;
    return ports.get(portName);
  }
}

export function pathProblem(path) {
  if (path === "/dev/shm") return "Paylaşılan bellek için bu yolu değil, sürecin sharedMemoryMb alanını kullanın.";
  if (kernelPath.test(path)) return "/proc, /sys ve /dev çekirdeğe aittir; üzerlerine ya da içlerine bir şey konulamaz.";
  if (systemPath.test(path)) {
    return "Bu klasör imaja aittir; üzerine bir şey konulursa içindeki programlar görünmez olur. Daha derin bir yol yazın; örneğin /var/lib/app.";
  }
  if (dockerPath.test(path)) return "Bu dosyayı Docker yazar; hizmetlerin adları onunla bulunur. Başka bir yol kullanın.";
  return containerPath.problem(path);
}
