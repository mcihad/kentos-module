// The rules about processes, tasks, volumes, addresses, and the names that they share.
import { pathProblem, titleLimit } from "./checker.mjs";
import { healthPath, numericUser, rootUser, subdomain } from "./forms.mjs";
import { item, join } from "./problem.mjs";

// The limits of numbers. The panel has the same ones for what an administrator enters.
const mostPort = 65_535;
const mostCopies = 100;
const leastMemory = 16;
const mostMemory = 1 << 20;
const leastCPUs = 0.05;
const mostCPUs = 256;
const mostThreads = 100_000;
const mostStopSeconds = 600;
const mostStartSeconds = 3600;
const mostCheckInterval = 300;

export function checkProcesses(c) {
  c.partNames("processes", c.manifest.processes);
  for (const [name, process] of c.manifest.processes) {
    const field = join("processes", name);
    c.text(join(field, "title"), process.title, titleLimit);
    c.image(join(field, "image"), process.image);
    c.command(join(field, "entrypoint"), process.entrypoint);
    c.command(join(field, "command"), process.command);
    if (c.form(join(field, "user"), process.user, numericUser) && rootUser.test(process.user) && !c.manifest.privileges.has("root-user")) {
      c.add(join(field, "user"), "Süreç root olarak başlayamaz. Başka bir kullanıcı yazın ya da root-user ayrıcalığını gerekçesiyle isteyin.");
    }
    checkPorts(c, join(field, "ports"), process.ports);
    checkHealth(c, field, process);
    checkCopies(c, join(field, "copies"), name, process.copies);
    checkResources(c, field, process);
    c.optionalNumber(join(field, "stopSeconds"), process.stopSeconds, mostStopSeconds);
    process.temporary.forEach((folder, i) => c.path(item(join(field, "temporary"), i), folder));
    checkOverlaps(c, name, process);
  }
}

function checkPorts(c, field, ports) {
  c.partNames(field, ports);
  const used = new Map();
  for (const [name, { port, protocol }] of ports) {
    c.number(join(field, name, "port"), port, 1, mostPort);
    c.oneOf(join(field, name, "protocol"), protocol, ["http", "tcp"]);
    if (used.has(port)) c.add(join(field, name, "port"), `Bu port ${used.get(port)} adıyla da yazılmış. Birini silin.`);
    used.set(port, name);
  }
}

function checkHealth(c, processField, { health, ports }) {
  const field = join(processField, "health");
  const portsField = join(processField, "ports");
  if (health === null) {
    if (ports.size > 0) c.add(field, "Portu olan bir sürecin çalıştığı denetlenir. http, tcp ya da command ile nasıl denetleneceğini yazın.");
    return;
  }
  const { http, tcp, command } = health;
  const given = [http !== null, tcp !== null, command.length > 0].filter(Boolean).length;
  if (given !== 1) c.add(field, "http, tcp ve command alanlarından tam olarak birini yazın.");
  if (http !== null) {
    const portField = join(field, "http", "port");
    c.form(join(field, "http", "path"), http.path, healthPath);
    if (c.refer(portField, http.port, portsField, ports) && ports.get(http.port).protocol === "tcp") {
      c.add(portField, "Bu portun protocol alanı http değil. Onu http yapın ya da süreci tcp ile denetleyin.");
    }
  }
  if (tcp !== null) c.refer(join(field, "tcp", "port"), tcp.port, portsField, ports);
  c.command(join(field, "command"), command);
  if (["CMD", "CMD-SHELL", "NONE"].includes(command[0])) {
    c.add(item(join(field, "command"), 0), `Docker'ın ${command[0]} sözcüğü burada yazılmaz. Doğrudan programla başlayın; örneğin ["pg_isready", "--username=postgres"].`);
  }
  c.optionalNumber(join(field, "startSeconds"), health.startSeconds, mostStartSeconds);
  c.optionalNumber(join(field, "intervalSeconds"), health.intervalSeconds, mostCheckInterval);
}

function checkCopies(c, field, processName, copies) {
  if (copies === null) return;
  c.number(join(field, "default"), copies.default, 1, mostCopies);
  c.number(join(field, "max"), copies.max, 1, mostCopies);
  if (copies.default > copies.max && copies.max > 0) {
    c.add(join(field, "default"), "Başlangıçtaki kopya sayısı, en fazla kopya sayısından büyük olamaz.");
  }
  for (const [name, volume] of c.manifest.volumes) {
    if (volume.process === processName && copies.max > 1) {
      c.add(join(field, "max"), `Bu sürecin ${name} adında bir birimi var ve iki konteyner aynı dosyalara yazmamalıdır. Bu yüzden en fazla 1 kopya çalışabilir.`);
    }
  }
}

function checkResources(c, processField, { resources, sharedMemoryMb }) {
  const field = join(processField, "resources");
  c.number(join(field, "memoryMb"), resources.memoryMb, leastMemory, mostMemory);
  if (resources.cpus < leastCPUs || resources.cpus > mostCPUs) {
    c.add(join(field, "cpus"), `${leastCPUs} ile ${mostCPUs} arasında bir sayı yazın; örneğin 0.5.`);
  }
  c.optionalNumber(join(field, "processes"), resources.processes, mostThreads);
  const shared = join(processField, "sharedMemoryMb");
  c.optionalNumber(shared, sharedMemoryMb, mostMemory);
  if (sharedMemoryMb > resources.memoryMb && resources.memoryMb > 0) {
    c.add(shared, "Paylaşılan bellek sürecin bellek sınırına dahildir ve ondan büyük olamaz.");
  }
}

// Rejects paths of one process that lie inside each other. A file inside a volume would leave an empty file in it, and
// which one of two folders wins would depend on their order.
function checkOverlaps(c, name, process) {
  const { volumes, files } = c.manifest;
  const mounts = [
    ...[...volumes].filter(([, volume]) => volume.process === name).map(([volume, { path }]) => [join("volumes", volume, "path"), path]),
    ...process.temporary.map((folder, i) => [item(join("processes", name, "temporary"), i), folder]),
    ...[...files.keys()].map((path) => [join("files", path), path]),
  ].filter(([, path]) => pathProblem(path) === ""); // A wrong path has a problem of its own.
  for (const [i, [laterField, later]] of mounts.entries()) {
    for (const [earlierField, earlier] of mounts.slice(0, i)) {
      if (isInside(later, earlier) || isInside(earlier, later)) {
        c.add(laterField, `Bu yol ile ${earlierField} aynı ya da iç içe. Birimler, geçici klasörler ve dosyalar ayrı yollarda olmalıdır.`);
      }
    }
  }
}

const isInside = (path, folder) => path === folder || path.startsWith(`${folder}/`);

export function checkTasks(c) {
  c.partNames("tasks", c.manifest.tasks);
  for (const [name, task] of c.manifest.tasks) {
    const field = join("tasks", name);
    c.text(join(field, "title"), task.title, titleLimit);
    c.refer(join(field, "process"), task.process, "processes", c.manifest.processes);
    c.command(join(field, "command"), task.command);
    c.oneOf(join(field, "when"), task.when, ["beforeStart", "manual"]);
  }
}

export function checkVolumes(c) {
  c.partNames("volumes", c.manifest.volumes);
  for (const [name, volume] of c.manifest.volumes) {
    const field = join("volumes", name);
    c.text(join(field, "title"), volume.title, titleLimit);
    c.refer(join(field, "process"), volume.process, "processes", c.manifest.processes);
    c.path(join(field, "path"), volume.path);
    c.oneOf(join(field, "backup"), volume.backup, ["files", "service", "none"]);
    if (volume.backup === "service" && !savesItself(c.manifest, volume.process)) {
      c.add(join(field, "backup"), "service yalnızca postgresql, mysql, redis ya da s3 hizmeti sunan bir sürecin biriminde kullanılabilir. files ya da none yazın.");
    }
  }
}

// Says whether a process offers a service that hands out its data for a backup.
const savesItself = ({ provides }, name) =>
  [...provides.values()].some(({ process, kind }) => process === name && ["postgresql", "mysql", "redis", "s3"].includes(kind));

export function checkAddresses(c) {
  c.partNames("addresses", c.manifest.addresses);
  const used = new Map();
  for (const [name, address] of c.manifest.addresses) {
    const field = join("addresses", name);
    c.text(join(field, "title"), address.title, titleLimit);
    if (c.port(field, address.process, address.port)?.protocol === "tcp") {
      c.add(join(field, "port"), "Tarayıcı yalnızca http portlarını açar. Portun protocol alanını http yapın.");
    }
    const { defaultSubdomain } = address;
    if (!c.form(join(field, "defaultSubdomain"), defaultSubdomain, subdomain)) continue;
    if (used.has(defaultSubdomain)) {
      c.add(join(field, "defaultSubdomain"), `Bu alt alan adı ${used.get(defaultSubdomain)} adresinde de var. Başka bir ad yazın.`);
    }
    used.set(defaultSubdomain, name);
  }
}

// Rejects one name for two things. In the network of an installation, a process, a requirement, and an access are hosts
// with their names. A requirement, an access, and an address each get a relay with their name.
export function checkSharedNames(c) {
  const { processes, requires, access, addresses } = c.manifest;
  const hosts = new Map();
  const relays = new Map();
  const take = (owners, section, name) => {
    const field = join(section, name);
    if (name === "localhost") c.add(field, "localhost her konteynerin kendisidir ve ad olarak kullanılamaz.");
    else if (owners.has(name)) c.add(field, `Bu ad ${owners.get(name)} altında da var. Modülün ağında karışmamaları için başka bir ad seçin.`);
    else owners.set(name, section);
  };
  for (const name of processes.keys()) take(hosts, "processes", name);
  for (const [section, entries] of [["requires", requires], ["access", access]]) {
    for (const name of entries.keys()) {
      take(hosts, section, name);
      relays.set(name, section);
    }
  }
  for (const name of addresses.keys()) take(relays, "addresses", name);
}
