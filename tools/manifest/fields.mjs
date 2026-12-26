// The fields of kentos.module.json. Their meaning stands in the reference "manifest.md" of the skill "convert".
import { absent, flag, list, map, number, object, text, whole } from "./decode.mjs";

const build = object({ "context?": text, "dockerfile?": text, "target?": text, "arguments?": map(text) });

const requirement = object({
  kind: text, "minVersion?": text, title: text, "description?": text, "features?": list(text), "optional?": flag, "module?": text,
});

const service = object({
  kind: text, "version?": text, process: text, port: text, "features?": list(text),
  "admin?": absent(object({ user: text, password: text, "interface?": text })), "token?": text,
});

const ask = object({
  title: text, "description?": text, type: text, "default?": text, "example?": text, "optional?": flag,
  "choices?": list(object({ value: text, title: text })), "pattern?": text,
});

const variable = object({
  "value?": absent(text), "generate?": absent(object({ type: text, "length?": whole, "bytes?": whole })), "ask?": absent(ask),
  "secret?": flag, "immutable?": flag,
});

const health = object({
  "http?": absent(object({ port: text, path: text })), "tcp?": absent(object({ port: text })), "command?": list(text),
  "startSeconds?": whole, "intervalSeconds?": whole,
});

const process = object({
  title: text, "image?": text, "entrypoint?": list(text), "command?": list(text), "user?": text,
  "ports?": map(object({ port: whole, protocol: text })), "health?": absent(health),
  "copies?": absent(object({ default: whole, max: whole })),
  resources: object({ memoryMb: whole, cpus: number, "processes?": whole }),
  "temporary?": list(text), "sharedMemoryMb?": whole, "stopSeconds?": whole,
});

export const manifestFields = object({
  "$schema?": text, manifestVersion: whole, "minPlatformVersion?": text, id: text, name: text, description: text, category: text,
  "icon?": text, version: text, "breakingVersions?": list(text), "publisher?": text, "homepage?": text, "repository?": text,
  "license?": text, "image?": text, "build?": absent(build),
  "requires?": map(requirement),
  "provides?": map(service),
  "exposes?": map(object({ title: text, requirement: text, tables: list(text) })),
  "access?": map(object({ module: text, data: text, mode: text, reason: text })),
  "internet?": absent(object({ reason: text, "hosts?": list(text) })),
  "privileges?": map(text),
  "env?": map(variable),
  "files?": map(object({ content: text })),
  processes: map(process),
  "tasks?": map(object({ title: text, process: text, command: list(text), when: text })),
  "volumes?": map(object({ title: text, process: text, path: text, backup: text })),
  "addresses?": map(object({ title: text, process: text, port: text, "defaultSubdomain?": text })),
});
