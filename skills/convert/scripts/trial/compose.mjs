// Builds the file for Docker Compose that starts a module with the limits of KentOS.
import { createHash } from "node:crypto";
import { availableParallelism } from "node:os";
import { outputs } from "../manifest/outputs.mjs";
import { resolve } from "../manifest/resolve.mjs";
import { helperImage, relayTo, serviceFor, sharedData } from "./services.mjs";
import { here, ownImage } from "./settings.mjs";

const finished = { condition: "service_completed_successfully" };
const healthy = { condition: "service_healthy" };
const started = { condition: "service_started" };

/**
 * @param {object} settings The complete settings of the trial.
 * @returns {{compose: object, files: Map<string, string>, tables: string[], pages: {title: string, address: string}[]}}
 * The files lie beside the file of Compose, by their names there. The tables are files that the developer writes, and the
 * pages open on this computer.
 */
export function buildCompose(manifest, settings) {
  const trial = new Trial(manifest, settings);
  trial.addServices();
  trial.addModule();
  trial.openPages();
  const { services, configs, volumes, files, pages } = trial;
  const compose = {
    name: `kentos-trial-${manifest.id}`,
    services,
    configs: Object.keys(configs).length > 0 ? configs : undefined,
    // The first network leads nowhere else.
    networks: { module: { internal: true }, outside: {} },
    volumes: volumes.length > 0 ? Object.fromEntries(volumes.map((name) => [name, {}])) : undefined,
  };
  return { compose, files, tables: [...manifest.access.keys()].map((name) => `${name}.sql`), pages };
}

class Trial {
  services = {};
  configs = {};
  volumes = [];
  files = new Map();
  pages = [];
  #requires = new Map();
  #access = new Map();
  // Pages of the services. They get their ports last, so the ones of the module do not move.
  #later = [];
  #ports = new Map();
  // What must be ready before the next part starts.
  #before = {};

  constructor(manifest, settings) {
    this.manifest = manifest;
    this.settings = settings;
  }

  addServices() {
    const { manifest, settings } = this;
    for (const [name, requirement] of manifest.requires) {
      if (settings.without.includes(name)) continue;
      const server = settings.servers[name];
      const service = server === undefined ? serviceFor(name, requirement, settings.images[name]) : relayTo(name, server);
      this.#requires.set(name, outputs(requirement.kind, service.connection));
      this.#add(service);
    }
    for (const [name, access] of manifest.access) {
      const service = sharedData(name, access);
      this.#access.set(name, outputs("postgresql", service.connection));
      this.#add(service);
    }
  }

  #add({ services, configs = {}, volumes = [], page }) {
    for (const [name, service] of Object.entries(services)) {
      const isHelper = service.network_mode !== undefined;
      this.services[name] = isHelper ? service : { networks: ["module"], ...service };
      if (!isHelper) this.#before[name] = service.healthcheck === undefined ? started : healthy;
    }
    Object.assign(this.configs, configs);
    this.volumes.push(...volumes);
    if (page !== undefined) this.#later.push(page);
  }

  addModule() {
    const { manifest, settings } = this;
    const { env, files } = resolve(manifest, {
      code: "deneme", name: manifest.name, env: new Map(Object.entries(settings.env)),
      requires: this.#requires, access: this.#access, addresses: this.#openAddresses(),
    });
    this.environment = Object.fromEntries([...env].map(([name, { value }]) => [name, value]));
    this.mounts = [...files].map(([target, { content }], i) => {
      const name = `file-${i + 1}`;
      this.files.set(name, content);
      // Compose does not notice another content, only another name.
      const source = `${name}-${createHash("sha256").update(content).digest("hex").slice(0, 8)}`;
      this.configs[source] = { file: `./${name}` };
      return { source, target };
    });
    for (const [name, volume] of manifest.volumes) this.#addOwner(name, volume);
    for (const [name, task] of manifest.tasks) this.#addTask(name, task);
    for (const [name, process] of manifest.processes) {
      const { copies, health, command, stopSeconds } = process;
      this.services[name] = {
        ...this.#container(name, process, command),
        stop_grace_period: `${stopSeconds || 30}s`,
        healthcheck: health?.command.length > 0 ? inside(health) : { disable: true },
        // An administrator can start another copy at any time, so the trial shows whether two of them get along.
        scale: copies !== null && copies.max > 1 ? Math.max(2, copies.default) : undefined,
      };
    }
  }

  #openAddresses() {
    const { manifest, settings } = this;
    return new Map([...manifest.addresses].map(([name, { title, process, port }]) => {
      const opened = `http://${this.#open(process, manifest.processes.get(process).ports.get(port).port)}`;
      this.pages.push({ title, address: opened });
      return [name, settings.addresses[name] === here ? opened : settings.addresses[name]];
    }));
  }

  // A new volume belongs to root, and KentOS gives it to the user of the process. Without a number in the manifest, only
  // the image knows this user, so everybody may write.
  #addOwner(name, { process }) {
    const { user } = this.manifest.processes.get(process);
    this.services[`owner-${name}`] = {
      image: helperImage, entrypoint: [...(user === "" ? ["chmod", "777"] : ["chown", user]), "/volume"],
      network_mode: "none", volumes: [`volume-${name}:/volume`],
    };
    this.#before[`owner-${name}`] = finished;
    this.volumes.push(`volume-${name}`);
  }

  #addTask(name, { process, command, when }) {
    const isManual = when === "manual";
    this.services[`task-${name}`] = {
      ...this.#container(process, this.manifest.processes.get(process), command),
      healthcheck: { disable: true },
      profiles: isManual ? ["manual"] : undefined,
    };
    // One after the other, in the order of the file. Whatever waits for this one also waits for the others.
    if (!isManual) this.#before = { [`task-${name}`]: finished };
  }

  // Returns what a process and its tasks have in common. Nothing here is weaker or stronger than on a server.
  #container(name, { image, entrypoint, user, resources, temporary, sharedMemoryMb }, command) {
    const { manifest, settings } = this;
    const { privileges, internet } = manifest;
    const isWritable = privileges.has("writable-files");
    const capabilities = [...privileges.keys()].filter((privilege) => /^[A-Z_]+$/.test(privilege));
    const memory = resources.memoryMb;
    // Nothing in a temporary folder can be started, and each one holds at most half of the memory.
    const options = `rw,nosuid,nodev,${isWritable ? "" : "noexec,"}mode=1777,size=${(memory * 1024 * 1024) / 2}`;
    const volumes = [...manifest.volumes].filter(([, volume]) => volume.process === name);
    const reference = image.replaceAll("${version}", manifest.version) || settings.image;
    return {
      image: reference,
      pull_policy: reference === ownImage(manifest) ? "never" : undefined,
      entrypoint: entrypoint.length > 0 ? entrypoint : undefined,
      command: command.length > 0 ? command : undefined,
      user: user || undefined,
      environment: this.environment,
      networks: internet === null ? ["module"] : ["module", "outside"],
      read_only: !isWritable,
      cap_drop: ["ALL"],
      cap_add: capabilities.length > 0 ? capabilities : undefined,
      security_opt: ["no-new-privileges:true"],
      // Both numbers are the same, so there is no swap.
      mem_limit: `${memory}m`,
      memswap_limit: `${memory}m`,
      cpus: Math.min(resources.cpus, availableParallelism()),
      pids_limit: resources.processes || 512,
      shm_size: sharedMemoryMb > 0 ? `${sharedMemoryMb}m` : undefined,
      tmpfs: temporary.length > 0 ? temporary.map((folder) => `${folder}:${options}`) : undefined,
      volumes: volumes.length > 0
        ? volumes.map(([volume, { path }]) => ({ type: "volume", source: `volume-${volume}`, target: path, volume: { nocopy: true } }))
        : undefined,
      configs: this.mounts.length > 0 ? this.mounts : undefined,
      depends_on: Object.keys(this.#before).length > 0 ? { ...this.#before } : undefined,
    };
  }

  openPages() {
    const { processes, provides } = this.manifest;
    for (const [name, { health, ports }] of processes) {
      if (!health?.http) continue;
      this.pages.push({ title: `${name}, sağlık`, address: `http://${this.#open(name, ports.get(health.http.port).port)}${health.http.path}` });
    }
    for (const [name, { process, port }] of provides) {
      const { port: number, protocol } = processes.get(process).ports.get(port);
      this.pages.push({ title: `${name}, sunulan hizmet`, address: `${protocol === "http" ? "http://" : ""}${this.#open(process, number)}` });
    }
    for (const { title, host, port } of this.#later) this.pages.push({ title, address: `http://${this.#open(host, port)}` });
  }

  // Leads to one port, like the relay that KentOS puts before an address. It is only open for this computer.
  #open(host, port) {
    const target = `${host}:${port}`;
    if (!this.#ports.has(target)) {
      const own = this.settings.port + this.#ports.size;
      this.#ports.set(target, own);
      this.services[`door-${host}-${port}`] = {
        image: helperImage, command: [`TCP-LISTEN:${port},fork,reuseaddr`, `TCP:${target}`],
        networks: ["module", "outside"], ports: [`127.0.0.1:${own}:${port}`],
      };
    }
    return `localhost:${this.#ports.get(target)}`;
  }
}

// The only kind of check that runs in the container itself.
const inside = ({ command, startSeconds, intervalSeconds }) => ({
  test: ["CMD", ...command], interval: `${intervalSeconds || 10}s`, timeout: "10s", start_period: `${startSeconds || 60}s`,
});
