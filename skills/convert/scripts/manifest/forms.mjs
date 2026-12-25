// How texts must look, how long they may be, and what a person reads when they look different.
import { characters } from "./problem.mjs";

export const tooLong = (limit) => `En fazla ${limit} karakter olabilir.`;

class Form {
  constructor(pattern, limit, message) {
    this.pattern = pattern;
    this.limit = limit;
    this.message = message;
  }

  /** Returns the problem of a text, or an empty one. */
  problem(text) {
    if (!this.pattern.test(text)) return this.message;
    return characters(text) > this.limit ? tooLong(this.limit) : "";
  }
}

// The forms of names. A name inside a manifest has no hyphen: containers, relays, and volumes are called
// kentos-<code>-<name>, so with a hyphen a module could choose a name that belongs to another installation.
export const partName = new Form(/^[a-z][a-z0-9]*$/, 40,
  "Bu ad küçük harfle başlar ve yalnızca a-z harfleriyle rakam içerir; örneğin web ya da worker2.");
export const moduleID = new Form(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, 40,
  "Modül kimliği küçük harfle başlar ve yalnızca a-z harfleri, rakam ve tire içerir; örneğin basvuru-takip.");
export const variableName = new Form(/^[A-Za-z_][A-Za-z0-9_]*$/, 100,
  "Değişken adı harfle ya da alt çizgiyle başlar ve yalnızca A-Z, a-z, rakam ve alt çizgi içerir; örneğin MAIL_FROM.");
export const featureName = new Form(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 63,
  "Özellik adı yalnızca harf, rakam, nokta, alt çizgi ve tire içerir; örneğin pg_trgm.");
export const buildName = new Form(/^[A-Za-z_][A-Za-z0-9_.-]*$/, 100,
  "Dockerfile'daki adı yazın; harf, rakam, nokta, alt çizgi ve tire içerebilir.");
export const subdomain = new Form(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, 63,
  "Alt alan adı yalnızca a-z harfleri, rakam ve tire içerir; örneğin basvuru.");
export const tableName = new Form(/^[A-Za-z_][A-Za-z0-9_$]{0,62}\.(?:[A-Za-z_][A-Za-z0-9_$]{0,62}|\*)$/, 127,
  "Tabloyu şemasıyla yazın; örneğin public.staff. Bir şemanın bütün tabloları için hr.* yazın.");

// The forms of versions. A version of a module has no "+…", which a tag of an image cannot contain.
export const moduleVersion = new Form(
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?$/,
  64, "Sürüm üç sayıdan oluşur; örneğin 2.4.1 ya da 2.5.0-rc.1.");
export const serviceVersion = new Form(/^[0-9]+(?:\.[0-9]+){0,3}$/, 40,
  "Hizmetin sürümü noktayla ayrılmış sayılardan oluşur; örneğin 16 ya da 19.0.");

// registry/name:version, with a digest if wanted. The registry has a dot or a port, so nobody has to guess which one a
// short name means. The version contains a digit, because names such as "stable" move to another image without notice.
export const imageName = new Form(
  new RegExp(
    "^(?:[a-z0-9]+(?:-+[a-z0-9]+)*(?:\\.[a-z0-9]+(?:-+[a-z0-9]+)*)+(?::[0-9]{1,5})?|[a-z0-9]+(?:-+[a-z0-9]+)*:[0-9]{1,5})" +
      "(?:/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)+" +
      ":(?:[0-9]|\\$\\{version\\}|[A-Za-z_][A-Za-z0-9_.-]*(?:[0-9]|\\$\\{version\\}))(?:[A-Za-z0-9_.-]|\\$\\{version\\})*" +
      "(?:@sha256:[a-f0-9]{64})?$",
  ),
  400,
  "İmajı depo/ad:sürüm ya da depo/ad:sürüm@sha256:… biçiminde yazın; örneğin docker.io/library/redis:8.4. Özet 64 karakterdir.");

// The forms of paths and addresses.
export const containerPath = new Form(/^(?:\/\.?[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/, 255,
  "Konteynerdeki tam yolu yazın; örneğin /var/lib/app. Yol / ile başlar, / ile bitmez, .. içermez ve yalnızca a-z, A-Z, rakam, nokta, alt çizgi ve tire kullanır.");
export const buildPath = new Form(/^\.?[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/\.?[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/, 255,
  "Depo içindeki yolu / ile başlamadan yazın; örneğin docker/Dockerfile. Yol .. içeremez. Deponun kökü için alanı dosyadan çıkarın.");
export const iconFile = new Form(/^[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:svg|png|webp)$/, 100,
  "Simge, bu dosyanın yanındaki bir SVG, PNG ya da WebP dosyasıdır; örneğin icon.svg. Klasör yazılmaz.");
// A link that the panel shows. Only https, so it can never be a script.
export const webAddress = new Form(/^https:\/\/[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?::[0-9]{1,5})?(?:[/?#][A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]*)?$/, 300,
  "https:// ile başlayan bir web adresi yazın; örneğin https://github.com/kurum/modul.");
// A port is a number from 1 to 65535.
export const internetHost = new Form(
  /^(?:\*\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+:(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$/, 260,
  "Adresi portuyla yazın; örneğin adres.example.gov.tr:443. Bir alan adının bütün alt adları için *.example.gov.tr:443 yazın. Port 1 ile 65535 arasındadır.");
export const healthPath = new Form(/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*$/, 200,
  "Yol / ile başlar ve boşluk ya da Türkçe karakter içermez; örneğin /healthz.");
// A user and a group. A name could belong to root in the image.
export const numericUser = new Form(/^(?:0|[1-9][0-9]{0,8}):(?:0|[1-9][0-9]{0,8})$/, 19,
  "Kullanıcıyı ve grubu sayıyla yazın; örneğin 10001:10001.");

// These patterns find what a text must not contain.

// Characters that break lines, have no width, or turn the direction of a text around.
export const invisible = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;
// All control characters except line breaks and tabs.
export const control = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
// A placeholder of a manifest where nothing replaces it. Another "${…}" is allowed there, such as a variable of a shell.
export const misplaced = /\$\{(?:(?:requires|access|env|addresses|processes|module|installation)\.|version\})/;
export const latestTag = /:(?:[A-Za-z0-9_.-]|\$\{version\})*latest/;
// A folder of the kernel.
export const kernelPath = /^\/(?:proc|sys|dev)(?:\/|$)/;
// A folder that belongs to the image. A volume over it would hide the programs.
export const systemPath = /^\/(?:bin|boot|etc|lib|lib64|sbin|usr|usr\/bin|usr\/lib|usr\/lib64|usr\/local|usr\/local\/bin|usr\/local\/lib|usr\/sbin|var)$/;
// A file that Docker writes, so that the names of services are found.
export const dockerPath = /^\/etc\/(?:hosts|hostname|resolv\.conf)$/;
// A name that changes how the program works that builds an image.
export const buildKitArgument = /^BUILDKIT_/;
// A setting such as (?i) in a regular expression.
export const patternSetting = /\(\?[imsU-]/;
// The sixth class such as \p{L} in a regular expression.
export const manyClasses = /(?:\\[pP][\s\S]*){6}/;
// A table in which PostgreSQL keeps its own data, such as the passwords.
export const systemTable = /^(?:pg_|information_schema\.)/;
export const rootUser = /^0:/;
