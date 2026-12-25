// The values that a module gets, with all placeholders replaced.
import { containsSecret, find, isSecret, split } from "./placeholder.mjs";

/**
 * Replaces the placeholders in the variables, the files, and the accounts of the services, each one exactly once: a value
 * that looks like a placeholder stays as it is.
 *
 * @param {{code?: string, name?: string, env?: Map, requires?: Map, access?: Map, addresses?: Map}} values The env has the
 * entered and the generated values, requires and access have the outputs of the connections, and addresses the public
 * addresses. What nobody connected or opened is missing.
 * @returns {{env: Map, files: Map, services: Map}} The env has { value, secret }, and the files have { content, secret }.
 */
export function resolve(manifest, values = {}) {
  const resolver = new Resolver(manifest, values);
  const secrets = new Map();
  const env = new Map();
  for (const name of manifest.env.keys()) env.set(name, { value: resolver.variable(name), secret: isSecret(manifest, name, secrets) });
  const files = new Map();
  for (const [path, { content }] of manifest.files) {
    files.set(path, { content: resolver.text(content), secret: containsSecret(manifest, content, secrets) });
  }
  const services = new Map();
  for (const [name, { admin, token }] of manifest.provides) {
    services.set(name, {
      user: resolver.text(admin?.user ?? ""), password: resolver.text(admin?.password ?? ""), interface: admin?.interface ?? "",
      token: resolver.text(token),
    });
  }
  return { env, files, services };
}

export class Resolver {
  #finished = new Map();
  #open = new Set();

  constructor(manifest, { code = "", name = "", env = new Map(), requires = new Map(), access = new Map(), addresses = new Map() }) {
    this.manifest = manifest;
    this.values = { code, name, env, requires, access, addresses };
  }

  text(text) {
    return split(text).parts.map((part) => (part.placeholder ? this.#placeholder(part.text) : part.text)).join("");
  }

  #placeholder(placeholder) {
    const found = find(this.manifest, placeholder);
    if (found.problem !== "") throw new Error(`unknown placeholder ${placeholder}`);
    return found.source === "env" ? this.variable(found.name) : this.outside(placeholder, found);
  }

  /** Returns the value of a placeholder that is no variable. */
  outside(placeholder, { source, name, output }) {
    const { manifest, values } = this;
    switch (source) {
      case "requires":
        if (!values.requires.has(name) && !manifest.requires.get(name).optional) throw new Error(`requirement ${name} is not connected`);
        return values.requires.get(name)?.get(output) ?? "";
      case "access":
        return values.access.get(name)?.get(output) ?? "";
      case "addresses": {
        const address = values.addresses.get(name) ?? "";
        return output === "url" || address === "" ? address : new URL(address).hostname.replace(/^\[|\]$/g, "");
      }
      case "processes":
        return name; // The name of a process is its name in the network of the installation.
      default:
        return {
          "module.id": manifest.id, "module.version": manifest.version, "installation.code": values.code, "installation.name": values.name,
        }[placeholder];
    }
  }

  /** Returns the value of a variable, and builds it first if necessary. */
  variable(name) {
    if (this.#finished.has(name)) return this.#finished.get(name);
    if (this.#open.has(name)) throw new Error(`variable ${name} contains itself`);
    this.#open.add(name);
    const variable = this.manifest.env.get(name);
    let value = this.values.env.get(name) ?? "";
    if (variable.value !== null) {
      value = this.text(variable.value);
    } else if (variable.ask !== null) {
      if (!this.values.env.has(name)) value = variable.ask.default;
      if (value === "" && !variable.ask.optional) throw new Error(`variable ${name} has no value`);
    } else if (value === "") {
      throw new Error(`variable ${name} has no generated value`);
    }
    this.#finished.set(name, value);
    return value;
  }
}
