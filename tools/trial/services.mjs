// The services that a module needs, as containers for a trial. An account has the rights that it has in KentOS, so what
// works here also works there.
import { compareVersions } from "../manifest/version.mjs";
import { thisComputer } from "./settings.mjs";

/** The official image of Alpine, for what stands around the module. Its "nc" is the relay. */
export const helperImage = "docker.io/library/alpine:3.25.1";

/** Returns the command of a relay, which starts a program of its own for each connection. */
export const relay = (port, host, target) => ["nc", "-lk", "-p", String(port), "-e", "nc", host, String(target)];

const account = "kentos_app";
// An application that puts an address together by itself breaks at one of these signs. An institution can have such a
// password too, so the trial should find that out.
const password = "trial/@:#?&%+;=";

const probe = (...command) => ({ test: ["CMD", ...command], interval: "2s", timeout: "5s", retries: 90 });

/**
 * Returns the containers for a requirement, and how the module reaches it.
 *
 * @param {string} name The name of the requirement, which is its host in the network of the module.
 * @param {string} [image] Another image than the usual one.
 * @returns {{services: object, configs?: object, volumes?: string[], connection: object, page?: {title: string, host: string,
 * port: number}}}
 */
export function serviceFor(name, requirement, image) {
  const { kind, minVersion, features } = requirement;
  switch (kind) {
    case "postgresql":
      return postgresql(name, image ?? postgresqlImage(minVersion, features), databaseOf(features));
    case "mysql":
      return mysql(name, features.includes("mariadb"), minVersion, image);
    case "redis":
      return redis(name, features, minVersion, image);
    case "memcached":
      return {
        services: { [name]: { image: image ?? `docker.io/library/memcached:${minVersion || "1.6.47"}` } },
        connection: { host: name, port: 11211 },
      };
    case "s3":
      return s3(name, image);
    case "smtp":
      return {
        services: { [name]: { image: image ?? "docker.io/axllent/mailpit:v1.35.1" } },
        connection: { host: name, port: 1025 },
        page: { title: `${name}, gönderilen e-postalar`, host: name, port: 8025 },
      };
    default:
      throw new Error(`no container for ${kind}`);
  }
}

/** Returns a relay to a server that is there already. In KentOS, a module reaches such a server in the same way. */
export function relayTo(name, { host, port, database, user, password, token, region }) {
  return {
    services: {
      [name]: {
        image: helperImage, init: true, command: relay(port, host, port),
        networks: ["module", "outside"], extra_hosts: [`${thisComputer}:host-gateway`],
      },
    },
    connection: { host: name, port, database, user, password: token ?? password, region },
  };
}

/** Returns a database with the shared data of another module. The tables come from the file of the developer. */
export function sharedData(name, { module, mode }) {
  const write = mode === "write";
  const rights = write ? "SELECT, INSERT, UPDATE, DELETE" : "SELECT";
  return postgresql(name, postgresqlImage("", []), `${create(module.replaceAll("-", "_"), "postgres")}
\\i /tables.sql
REVOKE EXECUTE ON FUNCTION lo_creat(integer), lo_create(oid), lo_from_bytea(oid, bytea) FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME" TO ${account};
SELECT format('GRANT USAGE ON SCHEMA %1$I TO ${account}; GRANT ${rights} ON ALL TABLES IN SCHEMA %1$I TO ${account};${
  write ? ` GRANT USAGE ON ALL SEQUENCES IN SCHEMA %1$I TO ${account};` : ""}', nspname)
  FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' \\gexec
`, module.replaceAll("-", "_"), `./${name}.sql`);
}

// The PostgreSQL of the catalog has only its own extensions. These two images are the usual ones of the others.
function postgresqlImage(minVersion, features) {
  const major = Math.max(13, Number.parseInt(minVersion || "19", 10));
  if (features.includes("vector")) return `docker.io/pgvector/pgvector:pg${major}`;
  if (features.includes("postgis")) return `docker.io/postgis/postgis:${major}-${{ 18: "3.6", 19: "3.7" }[major] ?? "3.5"}`;
  return `docker.io/library/postgres:${minVersion !== "" && compareVersions(minVersion, "13") >= 0 ? minVersion : major}`;
}

const role = `CREATE ROLE ${account} LOGIN NOCREATEDB NOCREATEROLE NOSUPERUSER NOREPLICATION NOBYPASSRLS PASSWORD '${password}';`;

const create = (database, owner) => `CREATE DATABASE ${database} OWNER ${owner} TEMPLATE template0 ENCODING 'UTF8';
REVOKE ALL ON DATABASE ${database} FROM PUBLIC;
\\connect ${database}`;

const databaseOf = (extensions) => `${create(account, account)}
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO ${account};
${extensions.map((name) => `CREATE EXTENSION IF NOT EXISTS "${name}" WITH SCHEMA public CASCADE;\n`).join("")}`;

function postgresql(name, image, script, database = account, tables) {
  const service = {
    image,
    environment: { POSTGRES_PASSWORD: "trial", PGDATA: "/var/lib/postgresql/trial" },
    configs: [{ source: `${name}-account`, target: "/docker-entrypoint-initdb.d/account.sql" }],
    volumes: [`${name}:/var/lib/postgresql`],
    healthcheck: probe("pg_isready", "--host=127.0.0.1", "--username=postgres"),
  };
  const configs = { [`${name}-account`]: { content: `${role}\n${script}` } };
  if (tables !== undefined) {
    service.configs.push({ source: `${name}-tables`, target: "/tables.sql" });
    configs[`${name}-tables`] = { file: tables };
  }
  return { services: { [name]: service }, configs, volumes: [name], connection: { host: name, port: 5432, database, user: account, password } };
}

function mysql(name, isMariaDB, minVersion, image) {
  const [product, oldest, usual, admin] = isMariaDB ? ["mariadb", "10.4", "12.3.4", "mariadb-admin"] : ["mysql", "8.0", "9.7.4", "mysqladmin"];
  const version = minVersion === "" ? usual : compareVersions(minVersion, oldest) < 0 ? oldest : minVersion;
  return {
    services: {
      [name]: {
        image: image ?? `docker.io/library/${product}:${version}`,
        // As in the catalog. With its journal, a server of MySQL refuses the triggers and functions of a module.
        command: isMariaDB ? undefined : ["mysqld", "--skip-log-bin"],
        environment: { MYSQL_DATABASE: account, MYSQL_USER: account, MYSQL_PASSWORD: password, MYSQL_RANDOM_ROOT_PASSWORD: "yes" },
        volumes: [`${name}:/var/lib/mysql`],
        healthcheck: probe(admin, "ping", "--host=127.0.0.1"),
      },
    },
    volumes: [name],
    connection: { host: name, port: 3306, database: account, user: account, password },
  };
}

function redis(name, features, minVersion, image) {
  const onlyRedis = features.some((feature) => ["redis", "rejson", "bf", "timeseries", "vectorset"].includes(feature));
  const isRedis = onlyRedis || (!features.includes("valkey") && minVersion !== "" && compareVersions(minVersion, "9") < 0);
  const wanted = minVersion || (isRedis ? "8.12.2" : "9.2.2");
  const version = compareVersions(wanted, "7.0") < 0 ? "7.0" : wanted;
  const number = "5";
  const rules = [
    "+@read", "+@write", "+@connection", "+@transaction", "+eval", "+evalsha", "+eval_ro", "+evalsha_ro", "+script|load", "+script|exists",
    "-@admin", "-@dangerous", "+info", "+keys", "+flushdb", "+sort", "+sort_ro", "+time", "-move", "-copy", "-function",
    "-client", "+client|id", "+client|info", "+client|getname", "+client|setname", "+client|reply",
    "+subscribe", "+unsubscribe", "+psubscribe", "+punsubscribe", "+publish", "+ssubscribe", "+sunsubscribe", "+spublish",
    ...(version === "7" || compareVersions(version, "7.2") >= 0 ? ["+client|setinfo"] : []),
    ...(!isRedis && (version === "9" || compareVersions(version, "9.1") >= 0) ? [`db=${number}`] : ["-select", `+select|${number}`]),
    ...(features.includes("pubsub") ? ["allchannels", "+pubsub"] : [`&${account}:*`, `&__keyspace@${number}__:*`, `&__keyevent@${number}__:*`]),
  ];
  const program = isRedis ? "redis-server" : "valkey-server";
  return {
    services: {
      [name]: {
        image: image ?? (isRedis ? `docker.io/library/redis:${version}` : `docker.io/valkey/valkey:${version}`),
        command: [program, "--databases 256", "--user default off", `--user ${account} on >${password} ~* resetchannels ${rules.join(" ")}`],
      },
    },
    connection: { host: name, port: 6379, database: number, user: account, password },
  };
}

function s3(name, image) {
  const bucket = "kentos-app";
  const [user, secret] = ["trial", "trial-secret"];
  return {
    services: {
      [name]: {
        image: image ?? "docker.io/pgsty/silo:RELEASE.2026-12-16T00-00-00Z-distroless",
        command: ["server", "/data"], user: "65532:65532",
        environment: { MINIO_ROOT_USER: user, MINIO_ROOT_PASSWORD: secret },
        volumes: [`${name}:/data`],
        depends_on: { [`bucket-${name}`]: { condition: "service_completed_successfully" } },
      },
      // A folder in a new store is a bucket.
      [`bucket-${name}`]: {
        image: helperImage, entrypoint: ["install", "-d", "-o", "65532", "-g", "65532", "/data", `/data/${bucket}`],
        network_mode: "none", volumes: [`${name}:/data`],
      },
    },
    volumes: [name],
    connection: { host: name, port: 9000, database: bucket, user, password: secret },
  };
}
