// What an administrator must accept before a module is installed.

/** Every exception from the strict default that exists. High marks what could do harm outside the module. */
export const knownPrivileges = [
  { name: "shell", title: "İçinde komut satırı var", high: false },
  { name: "root-user", title: "En yetkili kullanıcıyla çalışır", high: true },
  { name: "writable-files", title: "Kendi program dosyalarını değiştirebilir", high: false },
  { name: "CHOWN", title: "Dosyaların sahibini değiştirebilir", high: false },
  { name: "DAC_OVERRIDE", title: "Dosya izinlerini aşabilir", high: false },
  { name: "FOWNER", title: "Başka kullanıcıların dosya izinlerini değiştirebilir", high: false },
  { name: "SETGID", title: "Kullanıcı grubunu değiştirebilir", high: false },
  { name: "SETUID", title: "Başka bir kullanıcıya geçebilir", high: false },
  { name: "NET_BIND_SERVICE", title: "Sistem portlarını kullanabilir", high: false },
];

// The extensions of PostgreSQL that stay inside the database of a module: the ones that PostgreSQL 19 marks as trusted,
// and two that only bring types, functions, and indexes.
const harmlessExtensions = new Set([
  "bool_plperl", "btree_gin", "btree_gist", "citext", "cube", "dict_int", "fuzzystrmatch", "hstore", "intarray", "isn",
  "jsonb_plperl", "lo", "ltree", "pg_trgm", "pgcrypto", "plperl", "plpgsql", "pltcl", "seg", "tablefunc", "tcn",
  "tsm_system_rows", "tsm_system_time", "unaccent", "uuid-ossp",
  "postgis", "vector",
]);

/** Returns the risks of a module, always in the same order. A module without any runs strictly isolated. */
export function risksOf({ privileges, internet, requires, access }) {
  const risks = knownPrivileges.filter(({ name }) => privileges.has(name));
  if (internet !== null) risks.push({ name: "internet", title: "İnternete bağlanabilir", high: true });
  const extensions = [...requires.values()].filter(({ kind }) => kind === "postgresql").flatMap(({ features }) => features);
  for (const name of new Set(extensions)) {
    if (!harmlessExtensions.has(name)) risks.push({ name: `extension-${name}`, title: `Veritabanına ${name} eklentisini kurar`, high: true });
  }
  for (const [name, { module, mode }] of access) {
    const writes = mode === "write";
    risks.push({ name: `access.${name}`, title: `${module} modülünün verisini ${writes ? "değiştirir" : "okur"}`, high: writes });
  }
  return risks;
}
