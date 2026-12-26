// The rules about services, shared data, the internet, and privileges.
import { descriptionLimit, listLimit, tableLimit, titleLimit } from "./checker.mjs";
import { featureName, internetHost, moduleID, partName, serviceVersion, systemTable, tableName } from "./forms.mjs";
import { outputNames } from "./outputs.mjs";
import { containsSecret, find, isSecret, split } from "./placeholder.mjs";
import { characters, item, join, list } from "./problem.mjs";
import { knownPrivileges } from "./risk.mjs";

const kinds = ["postgresql", "mysql", "redis", "memcached", "s3", "smtp", "http", "tcp"];
// An administrator reads all hosts of the internet access together, in the text of the risk.
const hostsLimit = 700;

export function checkRequires(c) {
  c.partNames("requires", c.manifest.requires);
  for (const [name, requirement] of c.manifest.requires) {
    const field = join("requires", name);
    c.oneOf(join(field, "kind"), requirement.kind, kinds);
    c.text(join(field, "title"), requirement.title, titleLimit);
    c.text(join(field, "description"), requirement.description, descriptionLimit);
    checkMinVersion(c, join(field, "minVersion"), requirement);
    checkFeatures(c, join(field, "features"), requirement.features);
    if (c.form(join(field, "module"), requirement.module, moduleID) && requirement.module === c.manifest.id) {
      c.add(join(field, "module"), "Modül kendi hizmetine gereksinim duyamaz. Süreçler birbirine süreç adıyla ulaşır.");
    }
  }
}

// Rejects a version that nobody could compare, because the service does not say its own.
function checkMinVersion(c, field, { minVersion, kind, module }) {
  if (!c.form(field, minVersion, serviceVersion)) return;
  if (kind === "http" && module === "") {
    c.add(field, "Bir HTTP hizmetinin sürümü yalnızca onu sunan modülden bilinir. module alanını da yazın ya da bu alanı çıkarın.");
  } else if (["s3", "smtp", "tcp"].includes(kind)) {
    c.add(field, "Bu tür bir hizmet sürümünü bildirmez. Bu alanı çıkarın.");
  }
}

function checkFeatures(c, field, features) {
  c.count(field, features.length, listLimit);
  c.unique(field, features);
  features.forEach((feature, i) => c.form(item(field, i), feature, featureName));
}

export function checkProvides(c) {
  c.partNames("provides", c.manifest.provides);
  for (const [name, service] of c.manifest.provides) {
    const field = join("provides", name);
    if (service.kind === "smtp") c.add(join(field, "kind"), "E-posta sunucusu yalnızca dış hizmet olabilir; bir modül onu sunamaz.");
    c.oneOf(join(field, "kind"), service.kind, kinds);
    c.form(join(field, "version"), service.version, serviceVersion);
    if (service.version === "" && ["postgresql", "mysql", "redis", "memcached"].includes(service.kind)) {
      c.add(join(field, "version"), "Hizmetin sürümünü yazın; örneğin 19.0. Başka modüller en az bir sürüm isteyebilir.");
    }
    checkServicePort(c, field, service);
    checkFeatures(c, join(field, "features"), service.features);
    checkAdmin(c, join(field, "admin"), service);
    checkToken(c, join(field, "token"), service);
  }
}

function checkServicePort(c, field, service) {
  const protocol = c.port(field, service.process, service.port)?.protocol;
  const speaksHTTP = service.kind === "http" || service.kind === "s3";
  if (speaksHTTP && protocol === "tcp") c.add(join(field, "port"), "Bu tür bir hizmet için portun protocol alanı http olmalıdır.");
  else if (!speaksHTTP && protocol === "http") c.add(join(field, "port"), "Bu tür bir hizmet için portun protocol alanı tcp olmalıdır.");
}

// Checks the account with which the panel creates an account for each module.
function checkAdmin(c, field, service) {
  const { admin, kind } = service;
  if (admin === null) {
    if (["postgresql", "mysql", "redis", "s3"].includes(kind)) {
      c.add(field, "Bu tür bir hizmet için yönetici hesabını yazın. Panel onunla her modüle ayrı bir hesap açar.");
    }
  } else if (["memcached", "http", "tcp"].includes(kind)) {
    c.add(field, "Bu tür bir hizmette hesap açılmaz. Bu alanı çıkarın.");
  } else {
    c.placeholders(join(field, "user"), admin.user);
    checkAdminPassword(c, join(field, "password"), admin.password);
    checkInterface(c, join(field, "interface"), kind, admin);
  }
}

// Also rejects a password that somebody can leave empty, or that stands in the file as the default of a question. Every
// module that uses the service reaches it, so each one could sign in as the administrator and read the data of all others.
function checkAdminPassword(c, field, value) {
  if (checkSecretText(c, field, value) && !staysSecret(c, value, new Map())) {
    c.add(field, "Bu parola boş kalabilir ya da dosyada yazan varsayılan değer olabilir. Üretilen bir değişkeni ya da zorunlu ve varsayılanı olmayan bir soruyu kullanın; örneğin ${env.ADMIN_PASSWORD}.");
  }
}

// Says whether a text always contains a secret: a value that the panel generates, or the answer to a question that needs one
// and names no default. What another service gives can be empty.
function staysSecret(c, text, answers) {
  return split(text).parts.some((part) => {
    if (!part.placeholder) return false;
    const { source, name } = find(c.manifest, part.text);
    if (source !== "env") return false;
    if (answers.has(name)) return answers.get(name);
    answers.set(name, false); // Ends a circle, which has a problem of its own.
    const variable = c.manifest.env.get(name);
    let answer = false;
    if (variable === undefined || variable.generate !== null) answer = true; // An unknown one has a problem of its own too.
    else if (variable.ask !== null) answer = isSecret(c.manifest, name, c.secrets) && !variable.ask.optional && variable.ask.default === "";
    else if (variable.value !== null) answer = staysSecret(c, variable.value, answers);
    answers.set(name, answer);
    return answer;
  });
}

function checkInterface(c, field, kind, admin) {
  if (kind === "s3" && admin.interface === "") c.add(field, "S3 sunucusunda hesapların nasıl açılacağını yazın: minio.");
  else if (kind === "s3") c.oneOf(field, admin.interface, ["minio"]);
  else if (admin.interface !== "") c.add(field, "Bu alan yalnızca S3 sunucuları içindir. Bu alanı çıkarın.");
}

function checkToken(c, field, { token, kind }) {
  if (token === "") return;
  if (kind === "http") checkSecretText(c, field, token);
  else c.add(field, "Belirteç yalnızca http türündeki hizmetler içindir. Bu alanı çıkarın.");
}

// Rejects a password that everybody can read in the file, and says whether it can be used.
function checkSecretText(c, field, value) {
  if (value === "" || !c.placeholders(field, value)) return false;
  if (containsSecret(c.manifest, value, c.secrets)) return true;
  c.add(field, "Bu değer dosyada açık yazılamaz, çünkü dosyayı herkes okuyabilir. Üretilen bir değişkeni kullanın; örneğin ${env.ADMIN_PASSWORD}.");
  return false;
}

export function checkExposes(c) {
  c.partNames("exposes", c.manifest.exposes);
  for (const [name, { title, requirement, tables }] of c.manifest.exposes) {
    const field = join("exposes", name);
    c.text(join(field, "title"), title, titleLimit);
    checkSharedDatabase(c, join(field, "requirement"), requirement);
    const tablesField = join(field, "tables");
    c.count(tablesField, tables.length, tableLimit);
    c.unique(tablesField, tables);
    for (const [i, table] of tables.entries()) {
      if (c.form(item(tablesField, i), table, tableName) && systemTable.test(table)) {
        c.add(item(tablesField, i), "PostgreSQL'in kendi tabloları paylaşılamaz; içlerinde parolalar da vardır.");
      }
    }
  }
}

function checkSharedDatabase(c, field, name) {
  const { requires } = c.manifest;
  if (!c.refer(field, name, "requires", requires)) return;
  // An unknown kind has a problem of its own.
  const { kind } = requires.get(name);
  if (kind !== "postgresql" && outputNames(kind).length > 0) c.add(field, "Yalnızca postgresql türündeki bir gereksinimin verisi paylaşılabilir.");
}

export function checkAccess(c) {
  c.partNames("access", c.manifest.access);
  for (const [name, { module, data, mode, reason }] of c.manifest.access) {
    const field = join("access", name);
    if (c.form(join(field, "module"), module, moduleID) && module === c.manifest.id) {
      c.add(join(field, "module"), "Modül kendi verisine erişim istemez. Kendi veritabanını requires altında kullanır.");
    }
    c.form(join(field, "data"), data, partName);
    c.oneOf(join(field, "mode"), mode, ["read", "write"]);
    c.reason(join(field, "reason"), reason);
  }
}

export function checkInternet(c) {
  const { internet } = c.manifest;
  if (internet === null) return;
  c.reason("internet.reason", internet.reason);
  c.count("internet.hosts", internet.hosts.length, listLimit);
  c.unique("internet.hosts", internet.hosts);
  internet.hosts.forEach((host, i) => c.form(item("internet.hosts", i), host, internetHost));
  if (characters(internet.hosts.join(", ")) > hostsLimit) {
    c.add("internet.hosts", `Adresler birlikte en fazla ${hostsLimit} karakter olabilir, çünkü yönetici hepsini okur. Aynı alan adının altındakileri *.example.org:443 gibi tek bir adresle yazın.`);
  }
}

export function checkPrivileges(c) {
  const { privileges } = c.manifest;
  const known = knownPrivileges.map(({ name }) => name);
  for (const [name, reason] of privileges) {
    const field = join("privileges", name);
    if (!known.includes(name)) {
      c.add(field, `Böyle bir ayrıcalık yok; başka hiçbir yetki verilemez. Kullanılabilen adlar: ${list(known)}.`);
    } else if (name === name.toUpperCase() && !privileges.has("root-user")) {
      // The kernel gives a capability only to a process that starts as root.
      c.add(field, "Bu yetki yalnızca root olarak başlayan bir süreçte işe yarar. root-user ayrıcalığını da isteyin ya da bu yetkiyi çıkarın.");
    } else if (reason === "") {
      c.add(field, "Bu ayrıcalığın gerekçesini yazın.");
    } else {
      c.reason(field, reason);
    }
  }
}
