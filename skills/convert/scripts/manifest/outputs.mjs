// What a module gets of a connected service, by the names that a placeholder may use.

/**
 * A connection is { host, port, database, user, password, region, encryption }, and everything that is missing is empty.
 * The database is the name of a database, the number of a Redis database, or a bucket. The user is also the access key of
 * S3, and the password its secret key or the token of an HTTP service. The encryption is "", "none", "required", or
 * "verified".
 *
 * @returns {Map<string, string>} It is empty for an unknown kind.
 */
export function outputs(kind, given = {}) {
  const c = { host: "", port: 0, database: "", user: "", password: "", region: "", encryption: "", ...given };
  switch (kind) {
    case "postgresql":
      return postgresql(c);
    case "mysql":
      return mysql(c);
    case "redis":
      return redis(c);
    case "s3":
      return new Map(Object.entries({
        endpoint: webAddress(c), region: c.region || "us-east-1", bucket: c.database, accessKey: c.user, secretKey: c.password,
      }));
    case "smtp":
      return smtp(c);
    case "http":
      return new Map(Object.entries({ url: webAddress(c), token: c.password }));
    case "memcached":
    case "tcp":
      return new Map(Object.entries({ host: c.host, port: String(c.port) }));
    default:
      return new Map();
  }
}

/** Returns the names of the outputs in a fixed order. */
export const outputNames = (kind) => [...outputs(kind).keys()].sort();

/** Says whether an output contains the password. */
export const isSecretOutput = (output) => ["password", "uri", "jdbcUri", "adoNet", "secretKey", "token"].includes(output);

function postgresql(c) {
  const [mode, dotNet] = {
    // Npgsql 6 and 7 refuse Require without this confirmation.
    required: ["require", ["SSL Mode", "Require", "Trust Server Certificate", "true"]],
    verified: ["verify-full", ["SSL Mode", "VerifyFull"]],
  }[c.encryption] ?? ["disable", ["SSL Mode", "Disable"]];
  return parts(c, {
    uri: `${address(c, "postgresql", c.database)}?sslmode=${mode}`,
    jdbcUri: `${jdbc(c, "postgresql")}&sslmode=${mode}`,
    adoNet: adoNet("Host", c.host, "Port", String(c.port), "Database", c.database, "Username", c.user, "Password", c.password, ...dotNet),
  });
}

function mysql(c) {
  const [option, java, dotNet] = {
    required: ["?ssl-mode=REQUIRED", "sslMode=REQUIRED", ["SslMode", "Required"]],
    verified: ["?ssl-mode=VERIFY_IDENTITY", "sslMode=VERIFY_IDENTITY", ["SslMode", "VerifyFull"]],
    // Without encryption, the drivers for Java and .NET sign in only if they may ask the server for the key with which
    // they encrypt the password.
  }[c.encryption] ?? ["", "sslMode=DISABLED&allowPublicKeyRetrieval=true", ["SslMode", "Disabled", "AllowPublicKeyRetrieval", "true"]];
  return parts(c, {
    uri: address(c, "mysql", c.database) + option,
    jdbcUri: `${jdbc(c, "mysql")}&${java}`,
    adoNet: adoNet("Server", c.host, "Port", String(c.port), "Database", c.database, "User ID", c.user, "Password", c.password, ...dotNet),
  });
}

function redis(c) {
  const numbered = { ...c, database: c.database || "0" };
  return parts(numbered, { uri: address(numbered, isEncrypted(c) ? "rediss" : "redis", numbered.database) });
}

// On port 465, a mail server encrypts from the first byte, and on every other port after the command STARTTLS.
function smtp(c) {
  const [scheme, encryption] = !isEncrypted(c) ? ["smtp", "none"] : c.port === 465 ? ["smtps", "tls"] : ["smtp", "starttls"];
  const { host, port, user, password } = c;
  return new Map(Object.entries({ host, port: String(port), user, password, encryption, uri: address(c, scheme, "") }));
}

const isEncrypted = (c) => c.encryption === "required" || c.encryption === "verified";

const parts = ({ host, port, database, user, password }, finished) =>
  new Map(Object.entries({ host, port: String(port), database, user, password, ...finished }));

const hostPort = ({ host, port }) => `${/[:%]/.test(host) ? `[${host}]` : host}:${port}`;

// Returns an address with the account, such as "postgresql://user:password@host:5432/database".
function address(c, scheme, database) {
  const password = c.password === "" ? "" : `:${escape(c.password)}`;
  const account = c.user === "" && c.password === "" ? "" : `${escape(c.user)}${password}@`;
  return `${scheme}://${account}${hostPort(c)}${database === "" ? "" : `/${escape(database)}`}`;
}

// Java takes the account only as parameters.
const jdbc = (c, scheme) =>
  `jdbc:${scheme}://${hostPort(c)}/${escape(c.database)}?user=${escape(c.user)}&password=${escape(c.password)}`;

// Leaves out the usual port, because some servers compare the name with which they were called.
function webAddress(c) {
  const [scheme, usual] = isEncrypted(c) ? ["https", 443] : ["http", 80];
  const full = `${scheme}://${hostPort(c)}`;
  return c.port === usual ? full.slice(0, -`:${usual}`.length) : full;
}

/** Encodes everything except letters, digits, and "-._~", so every program reads the same text. */
export function escape(text) {
  let escaped = "";
  for (const byte of Buffer.from(text)) {
    const character = String.fromCharCode(byte);
    escaped += /[A-Za-z0-9._~-]/.test(character) ? character : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return escaped;
}

// Joins names and values to a connection string for .NET. A value with a special character stands in double quotes, and a
// double quote inside it is written twice, so ";", "=", and quotes never end it.
function adoNet(...namesAndValues) {
  const pairs = [];
  for (let i = 0; i < namesAndValues.length; i += 2) {
    const value = namesAndValues[i + 1];
    if (value === "") continue;
    pairs.push(`${namesAndValues[i]}=${escape(value) === value ? value : `"${value.replaceAll('"', '""')}"`}`);
  }
  return pairs.join(";");
}
