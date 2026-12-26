#!/usr/bin/env node
// Checks and tries KentOS modules without KentOS. It needs only Node.js from version 20, starts no other program, and uses
// no network.
import { existsSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { buildIndex } from "./manifest/catalog.mjs";
import { show } from "./manifest/problem.mjs";
import { fileName, readModule } from "./manifest/read-module.mjs";
import { risksOf } from "./manifest/risk.mjs";
import { ownImage, thisComputer } from "./trial/settings.mjs";
import { trialName, writeTrial } from "./trial/write-trial.mjs";

const help = `Kullanım:
  node kentos-module.mjs validate <klasör ya da dosya>
      kentos.module.json dosyasını, simgesini ve Dockerfile yolunu KentOS'un kurallarıyla denetler.
  node kentos-module.mjs trial <klasör ya da dosya>
      Modülü bu bilgisayarda KentOS'un sınırlarıyla başlatan ${trialName} klasörünü yazar ve Docker komutlarını gösterir.
  node kentos-module.mjs catalog <klasör> [--name <ad>] [--output <dosya>]
      İçindeki her klasörü bir modül sayar ve hepsini tek bir index.json dosyasında toplar.`;

/** A mistake that the person at the keyboard can repair. */
class Failure extends Error {}

const commands = { validate, trial, catalog };

function validate([path]) {
  const { manifest, problems } = read(path);
  if (problems.length > 0) return showProblems(path, problems);
  console.log(`Geçerli: ${manifest.name} (${manifest.id}) ${manifest.version}`);
  showRisks(risksOf(manifest));
  return 0;
}

/** Reads a module from its folder, or from its file with any name. */
function read(path) {
  const isFolder = statSync(path, { throwIfNoEntry: false })?.isDirectory();
  if (isFolder === undefined) throw new Failure(`${path} bulunamadı.`);
  const [folder, name] = isFolder ? [path, fileName] : [dirname(path), basename(path)];
  return { folder, ...readModule(folder, name) };
}

function showProblems(name, problems) {
  console.log(`${name} geçerli değil:`);
  for (const problem of problems) console.log(`- ${show(problem)}`);
  return 1;
}

// Names what an administrator must accept before the installation, while the author can still avoid it.
function showRisks(risks) {
  if (risks.length === 0) {
    console.log("Sıkı yalıtım: Yöneticinin onaylaması gereken bir risk yok.");
    return;
  }
  console.log("Yönetici kurulumdan önce şu riskleri onaylar:");
  for (const { name, title, high } of risks) console.log(`- ${name}: ${title}${high ? " (yüksek risk)" : ""}`);
}

function trial([path]) {
  const { folder, manifest, problems } = read(path);
  if (problems.length > 0) return showProblems(path, problems);
  const target = join(folder, trialName);
  const written = writeTrial(manifest, target);
  for (const name of written.forgotten ?? []) console.log(`settings.json içinden çıkarıldı, çünkü modülde böyle bir ad yok: ${name}`);
  if (written.problems.length > 0) return showProblems(join(target, "settings.json"), written.problems);

  const compose = `docker compose --file ${quotedPath(join(target, "compose.yaml"))}`;
  const isBuilt = written.settings.image === ownImage(manifest) && [...manifest.processes.values()].some(({ image }) => image === "");
  const manual = [...manifest.tasks].filter(([, { when }]) => when === "manual");
  const outside = Object.entries(written.settings.servers);
  const part = (title, lines) => (lines.length > 0 ? ["", title, ...lines] : []);
  const lines = [
    `Deneme yazıldı: ${target}`,
    ...part("Önce şu sunucular çalışmalıdır:", outside.map(([name, { host, port }]) => `- ${manifest.requires.get(name).title}: ${host}:${port}${host === thisComputer ? " (bu bilgisayar)" : ""}`)),
    "", "Başlatma:",
    ...(isBuilt ? [`  ${buildCommand(folder, manifest)}`] : []),
    `  ${compose} up --detach`,
    `  ${compose} ps --all`,
    `  ${compose} logs`,
    ...part("Açılan adresler:", written.pages.map(({ title, address }) => `- ${title}: ${address}`)),
    ...part("Elle başlatılan görevler:", manual.map(([name, { title }]) => `  ${compose} run --rm task-${name}  # ${title}`)),
    "", "Yanıtları settings.json dosyasında değiştirip bu komutu yeniden çalıştırabilirsiniz.",
    "Denemeyi verileriyle birlikte silme:", `  ${compose} down --volumes`,
  ];
  console.log(lines.join("\n"));
  return 0;
}

// Returns the command that builds the image as the manifest says, or from the Dockerfile in the folder.
function buildCommand(folder, manifest) {
  const { context = "", dockerfile = "", target = "", arguments: values = new Map() } = manifest.build ?? {};
  const source = join(folder, context);
  const named = dockerfile || (manifest.build === null && existsSync(join(folder, "kentos.Dockerfile")) ? "kentos.Dockerfile" : "");
  return [
    "docker build", `--tag ${ownImage(manifest)}`,
    ...(named === "" ? [] : [`--file ${quotedPath(join(source, named))}`]),
    ...(target === "" ? [] : [`--target ${quoted(target)}`]),
    ...[...values].map(([name, value]) => `--build-arg ${quoted(`${name}=${value}`)}`),
    quotedPath(source),
  ].join(" ");
}

// Makes one word of a text for the shells of Linux, macOS, and Windows.
const quoted = (text) => (/^[\w./:=@%+-]+$/.test(text) ? text : `"${text.replace(/["$`\\]/g, "\\$&")}"`);

// In Bash on Windows, a backslash without quotes disappears. Every program there also knows "/".
const quotedPath = (path) => quoted(path.split(sep).join("/"));

function catalog([folder], { name, output = "index.json" }) {
  const { index, modules, invalid } = buildIndex(folder, name || basename(resolve(folder)));
  if (invalid !== undefined) {
    for (const module of invalid) showProblems(module.name, module.problems);
    console.log("Katalog yazılmadı. Önce bu sorunları düzeltin.");
    return 1;
  }
  // In one step, because a web server may offer the file at this moment.
  writeFileSync(`${output}.new`, index);
  renameSync(`${output}.new`, output);
  console.log(`Katalog yazıldı: ${output}, ${modules.length} modül`);
  return 0;
}

function main([command, ...rest]) {
  if (command === undefined || command === "help" || command === "--help") {
    console.log(help);
    return 0;
  }
  if (!Object.hasOwn(commands, command)) throw new Failure(`${command} adında bir komut yok.\n${help}`);
  const options = command === "catalog" ? { name: { type: "string" }, output: { type: "string" } } : {};
  let given;
  try {
    given = parseArgs({ args: rest, options, allowPositionals: true });
  } catch {
    throw new Failure(`Seçenekler anlaşılmadı.\n${help}`);
  }
  if (given.positionals.length !== 1) throw new Failure(`${command} tek bir yol ister.\n${help}`);
  return commands[command](given.positionals, given.values);
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof Failure) && error.code === undefined) throw error;
  console.error(error.message);
  process.exitCode = 2;
}
