# The schema of `kentos.module.json`

It has every field, form, and limit. The rules between two fields are in [the check by hand](../check.md).

## `kentos.module.v1.json`

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://raw.githubusercontent.com/mcihad/kentos-module/main/schemas/kentos.module.v1.json",
  "title": "KentOS modülü",
  "description": "kentos.module.json: Bir modülün ne olduğunu, nelere ihtiyaç duyduğunu, yöneticiye ne sorduğunu ve nasıl çalıştığını anlatır.",
  "type": "object",
  "additionalProperties": false,
  "required": ["manifestVersion", "id", "name", "description", "category", "version", "processes"],
  "oneOf": [{ "required": ["image"] }, { "required": ["build"] }],
  "properties": {
    "$schema": { "allOf": [{ "$ref": "#/definitions/line" }], "maxLength": 300, "description": "Bu şemanın adresi. Düzenleyiciler dosyayı yazarken onunla yardım eder." },
    "manifestVersion": { "type": "integer", "const": 1, "description": "Bu dosyanın biçiminin sürümü: 1." },
    "minPlatformVersion": { "$ref": "#/definitions/moduleVersion", "description": "Modülü kurabilen en eski KentOS sürümü; örneğin 1.0.0." },
    "id": { "$ref": "#/definitions/moduleID", "description": "Modülün hiç değişmeyen kimliği: küçük harfli, İngilizce, tireli; örneğin task-tracker." },
    "name": { "$ref": "#/definitions/nameText", "description": "Katalogda görünen Türkçe ad." },
    "description": { "$ref": "#/definitions/descriptionText", "description": "Modülün ne yaptığını anlatan bir iki Türkçe cümle." },
    "category": {
      "enum": ["application", "worker", "database", "cache", "storage", "queue", "tool"],
      "description": "Modülün türü: application (uygulama), worker (arka plan işçisi), database (veritabanı), cache (önbellek), storage (dosya deposu), queue (kuyruk) ya da tool (araç)."
    },
    "icon": { "$ref": "#/definitions/iconFile", "description": "Bu dosyanın yanındaki SVG, PNG ya da WebP simge; en fazla 64 KB. Örneğin icon.svg." },
    "version": { "$ref": "#/definitions/moduleVersion", "description": "Modülün sürümü; örneğin 2.4.1. https://semver.org kurallarına uyar." },
    "breakingVersions": {
      "type": "array", "minItems": 1, "maxItems": 200, "uniqueItems": true, "items": { "$ref": "#/definitions/moduleVersion" },
      "description": "Otomatik güncellemenin geçmediği sürümler. Yönetici önce bir hazırlık yapmalıdır."
    },
    "publisher": { "$ref": "#/definitions/titleText", "description": "Modülü yazan kişi ya da kuruluş." },
    "homepage": { "$ref": "#/definitions/webAddress", "description": "Modülün tanıtım sayfası; https:// ile başlar." },
    "repository": { "$ref": "#/definitions/webAddress", "description": "Kaynak kodun adresi; örneğin GitHub sayfası." },
    "license": { "$ref": "#/definitions/titleText", "description": "Lisansın kısa adı; örneğin Apache-2.0." },
    "image": { "$ref": "#/definitions/image", "description": "Bütün süreçlerin imajı: depo/ad:sürüm ve mümkünse @sha256:… özeti. ${version} modülün sürümüdür. latest kullanılamaz." },
    "build": { "$ref": "#/definitions/build", "description": "image yerine: imajı deponun içindeki bir Dockerfile üretir. Yalnızca bir depodan kurulan modüller içindir." },
    "requires": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/hostName" },
      "additionalProperties": { "$ref": "#/definitions/requirement" },
      "description": "Modülün ihtiyaç duyduğu hizmetler, kendi seçtiğiniz adlarla. Süreçler hizmete bu adla ulaşır; örneğin database."
    },
    "provides": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/partName" },
      "additionalProperties": { "$ref": "#/definitions/service" },
      "description": "Modülün diğer modüllere sunduğu hizmetler."
    },
    "exposes": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/partName" },
      "additionalProperties": { "$ref": "#/definitions/data" },
      "description": "Diğer modüllerin okuyabileceği ya da değiştirebileceği veriler."
    },
    "access": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/hostName" },
      "additionalProperties": { "$ref": "#/definitions/access" },
      "description": "Bu modülün kullandığı, başka modüllere ait veriler. Yönetici her birini ayrı ayrı onaylar."
    },
    "internet": { "$ref": "#/definitions/internet", "description": "Modül internete bağlanıyorsa gerekçesi. Bu alan yoksa internete çıkamaz." },
    "privileges": { "$ref": "#/definitions/privileges", "description": "Sıkı yalıtımdan istenen ayrıcalıklar, her biri Türkçe gerekçesiyle. Yönetici her birini onaylar." },
    "env": {
      "type": "object", "minProperties": 1, "maxProperties": 200, "propertyNames": { "$ref": "#/definitions/variableName" },
      "additionalProperties": { "$ref": "#/definitions/variable" },
      "description": "Bütün süreçlerin ortam değişkenleri. Her birinin tek kaynağı vardır: value, generate ya da ask."
    },
    "files": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/path" },
      "additionalProperties": { "$ref": "#/definitions/file" },
      "description": "Panelin yazdığı küçük yapılandırma dosyaları, konteynerdeki tam yollarıyla. Süreçler onları yalnızca okur."
    },
    "processes": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/hostName" },
      "additionalProperties": { "$ref": "#/definitions/process" },
      "description": "Çalışan programlar; örneğin web ve worker. Her biri kendi konteynerlerinde çalışır ve diğerlerine adıyla ulaşır."
    },
    "tasks": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/partName" },
      "additionalProperties": { "$ref": "#/definitions/task" },
      "description": "Bir kez çalışan komutlar; örneğin veritabanını hazırlamak."
    },
    "volumes": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/partName" },
      "additionalProperties": { "$ref": "#/definitions/volume" },
      "description": "İçeriği kalıcı olan klasörler. Diğer her şey konteyner yenilenince kaybolur."
    },
    "addresses": {
      "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/hostName" },
      "additionalProperties": { "$ref": "#/definitions/address" },
      "description": "İnsanların tarayıcıda açtığı adresler."
    }
  },
  "definitions": {
    "partName": { "type": "string", "pattern": "^[a-z][a-z0-9]*$", "maxLength": 40, "description": "Dosya içinde kullanılan ad: küçük harfle başlar, yalnızca a-z ve rakam içerir." },
    "hostName": { "allOf": [{ "$ref": "#/definitions/partName" }], "not": { "const": "localhost" } },
    "moduleID": { "type": "string", "pattern": "^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$", "maxLength": 40 },
    "variableName": { "type": "string", "pattern": "^[A-Za-z_][A-Za-z0-9_]*$", "maxLength": 100 },
    "featureName": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9._-]*$", "maxLength": 63 },
    "buildName": { "type": "string", "pattern": "^[A-Za-z_][A-Za-z0-9_.-]*$", "maxLength": 100 },
    "argumentName": { "allOf": [{ "$ref": "#/definitions/buildName" }], "not": { "pattern": "^BUILDKIT_" } },
    "subdomain": { "type": "string", "pattern": "^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$", "maxLength": 63 },
    "tableName": { "type": "string", "pattern": "^[A-Za-z_][A-Za-z0-9_$]{0,62}\\.(?:[A-Za-z_][A-Za-z0-9_$]{0,62}|\\*)$", "maxLength": 127, "not": { "pattern": "^(?:pg_|information_schema\\.)" } },
    "moduleVersion": { "type": "string", "pattern": "^(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?$", "maxLength": 64 },
    "serviceVersion": { "type": "string", "pattern": "^[0-9]+(?:\\.[0-9]+){0,3}$", "maxLength": 40 },
    "imageName": { "type": "string", "pattern": "^(?:[a-z0-9]+(?:-+[a-z0-9]+)*(?:\\.[a-z0-9]+(?:-+[a-z0-9]+)*)+(?::[0-9]{1,5})?|[a-z0-9]+(?:-+[a-z0-9]+)*:[0-9]{1,5})(?:/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)+:(?:[0-9]|\\$\\{version\\}|[A-Za-z_][A-Za-z0-9_.-]*(?:[0-9]|\\$\\{version\\}))(?:[A-Za-z0-9_.-]|\\$\\{version\\})*(?:@sha256:[a-f0-9]{64})?$", "maxLength": 400 },
    "image": { "allOf": [{ "$ref": "#/definitions/imageName" }], "not": { "pattern": ":(?:[A-Za-z0-9_.-]|\\$\\{version\\})*latest" } },
    "containerPath": { "type": "string", "pattern": "^(?:/\\.?[A-Za-z0-9_-][A-Za-z0-9._-]*)+$", "maxLength": 255 },
    "path": {
      "allOf": [{ "$ref": "#/definitions/containerPath" }],
      "not": { "anyOf": [{ "pattern": "^/(?:proc|sys|dev)(?:/|$)" }, { "pattern": "^/(?:bin|boot|etc|lib|lib64|sbin|usr|usr/bin|usr/lib|usr/lib64|usr/local|usr/local/bin|usr/local/lib|usr/sbin|var)$" }, { "pattern": "^/etc/(?:hosts|hostname|resolv\\.conf)$" }] }
    },
    "buildPath": { "type": "string", "pattern": "^\\.?[A-Za-z0-9_-][A-Za-z0-9._-]*(?:/\\.?[A-Za-z0-9_-][A-Za-z0-9._-]*)*$", "maxLength": 255 },
    "iconFile": { "type": "string", "pattern": "^[A-Za-z0-9_-][A-Za-z0-9._-]*\\.(?:svg|png|webp)$", "maxLength": 100 },
    "webAddress": { "type": "string", "pattern": "^https://[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+(?::[0-9]{1,5})?(?:[/?#][A-Za-z0-9._~:/?#\\[\\]@!$&'()*+,;=%-]*)?$", "maxLength": 300 },
    "internetHost": { "type": "string", "pattern": "^(?:\\*\\.)?[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+:(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$", "maxLength": 260 },
    "healthPath": { "type": "string", "pattern": "^/[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*$", "maxLength": 200 },
    "numericUser": { "type": "string", "pattern": "^(?:0|[1-9][0-9]{0,8}):(?:0|[1-9][0-9]{0,8})$", "maxLength": 19 },

    "line": {
      "type": "string", "minLength": 1, "pattern": "\\S",
      "not": { "anyOf": [{ "pattern": "[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]" }, { "pattern": "\\$\\{(?:(?:requires|access|env|addresses|processes|module|installation)\\.|version\\})" }] }
    },
    "nameText": { "allOf": [{ "$ref": "#/definitions/line" }], "maxLength": 60 },
    "titleText": { "allOf": [{ "$ref": "#/definitions/line" }], "maxLength": 100 },
    "descriptionText": { "allOf": [{ "$ref": "#/definitions/line" }], "maxLength": 500 },
    "reasonText": { "allOf": [{ "$ref": "#/definitions/line" }], "minLength": 10, "maxLength": 300 },

    "expression": {
      "type": "string", "minLength": 1, "maxLength": 200, "format": "regex",
      "not": { "anyOf": [{ "pattern": "\\(\\?[imsU-]" }, { "pattern": "(?:\\\\[pP][\\s\\S]*){6}" }] }
    },
    "argument": {
      "type": "string", "maxLength": 4000,
      "not": { "anyOf": [{ "pattern": "[\u0000-\b\u000b\f\u000e-\u001f\u007f]" }, { "pattern": "\\$\\{(?:(?:requires|access|env|addresses|processes|module|installation)\\.|version\\})" }] }
    },
    "command": {
      "type": "array", "minItems": 1, "maxItems": 100,
      "items": [{ "allOf": [{ "$ref": "#/definitions/argument" }], "pattern": "\\S" }],
      "additionalItems": { "$ref": "#/definitions/argument" }
    },
    "template": {
      "type": "string", "maxLength": 200000,
      "pattern": "^(?:[^$]|\\$+[^${]|\\$\\$+\\{|\\$\\{(?:requires\\.[a-z][a-z0-9]*\\.(?:host|port|database|user|password|uri|jdbcUri|adoNet|endpoint|region|bucket|accessKey|secretKey|encryption|url|token)|access\\.[a-z][a-z0-9]*\\.(?:host|port|database|user|password|uri|jdbcUri|adoNet)|env\\.[A-Za-z_][A-Za-z0-9_]*|addresses\\.[a-z][a-z0-9]*\\.(?:url|host)|processes\\.[a-z][a-z0-9]*\\.host|module\\.(?:id|version)|installation\\.(?:code|name))\\})*\\$*$",
      "not": { "pattern": "[\u0000-\b\u000b\f\u000e-\u001f\u007f]" }
    },
    "secretTemplate": { "allOf": [{ "$ref": "#/definitions/template" }], "pattern": "\\$\\{" },

    "build": {
      "type": "object", "additionalProperties": false,
      "properties": {
        "context": { "$ref": "#/definitions/buildPath", "description": "Depodaki klasör. Yazılmazsa deponun köküdür." },
        "dockerfile": { "$ref": "#/definitions/buildPath", "description": "context klasörünün içindeki dosya. Yazılmazsa Dockerfile." },
        "target": { "$ref": "#/definitions/buildName", "description": "Dockerfile'daki son aşamanın adı, AS ile verilen." },
        "arguments": {
          "type": "object", "minProperties": 1, "maxProperties": 50, "propertyNames": { "$ref": "#/definitions/argumentName" },
          "additionalProperties": { "$ref": "#/definitions/argument" },
          "description": "Dockerfile'daki ARG değerleri. Parola yazmayın; imajın içinde görünürler. BUILDKIT_ ile başlayan adlar kullanılamaz."
        }
      }
    },

    "kind": {
      "enum": ["postgresql", "mysql", "redis", "memcached", "s3", "smtp", "http", "tcp"],
      "description": "Hizmetin türü. mysql MariaDB için, redis Valkey için de kullanılır."
    },
    "features": {
      "type": "array", "minItems": 1, "maxItems": 50, "uniqueItems": true, "items": { "$ref": "#/definitions/featureName" }
    },

    "requirement": {
      "type": "object", "additionalProperties": false, "required": ["kind", "title"],
      "properties": {
        "kind": { "$ref": "#/definitions/kind", "description": "Hizmetin türü. mysql MariaDB için, redis Valkey için de kullanılır." },
        "minVersion": { "$ref": "#/definitions/serviceVersion", "description": "Hizmetin en az sürümü; örneğin 16. Üst sınır yoktur." },
        "title": { "$ref": "#/definitions/titleText", "description": "Hizmetin modül için ne olduğu; örneğin Veritabanı." },
        "description": { "$ref": "#/definitions/descriptionText", "description": "Modülün bu hizmeti ne için kullandığı." },
        "features": { "$ref": "#/definitions/features", "description": "Hizmette bulunması gerekenler; örneğin PostgreSQL eklentisi pg_trgm." },
        "optional": { "type": "boolean", "description": "true: Modül bu hizmet olmadan da çalışır. Yazılmazsa hizmet zorunludur." },
        "module": { "$ref": "#/definitions/moduleID", "description": "Hizmeti yalnızca bu modül sunabilir. Genellikle http türünde yazılır." }
      },
      "allOf": [
        { "if": { "properties": { "kind": { "enum": ["s3", "smtp", "tcp"] } } }, "then": { "properties": { "minVersion": false } } },
        { "if": { "properties": { "kind": { "const": "http" } }, "required": ["minVersion"] }, "then": { "required": ["module"] } }
      ]
    },

    "service": {
      "type": "object", "additionalProperties": false, "required": ["kind", "process", "port"],
      "properties": {
        "kind": { "allOf": [{ "$ref": "#/definitions/kind" }], "not": { "const": "smtp" }, "description": "Sunulan hizmetin türü. E-posta sunucusu yalnızca dış hizmet olabilir." },
        "version": { "$ref": "#/definitions/serviceVersion", "description": "Hizmetin sürümü, modülün değil; örneğin 19.0." },
        "process": { "$ref": "#/definitions/partName", "description": "Hizmeti veren sürecin adı." },
        "port": { "$ref": "#/definitions/partName", "description": "O süreçteki portun adı." },
        "features": { "$ref": "#/definitions/features", "description": "Hizmetin sundukları; örneğin PostgreSQL eklentileri." },
        "admin": { "$ref": "#/definitions/admin", "description": "Panelin her modüle ayrı bir hesap açarken kullandığı yönetici hesabı." },
        "token": { "$ref": "#/definitions/secretTemplate", "description": "HTTP hizmetinin istemcilerinin gönderdiği belirteç; örneğin ${env.CLIENT_CODE}. Boş kalırsa hizmete ulaşan herkes onu kullanabilir." }
      },
      "allOf": [
        { "if": { "properties": { "kind": { "enum": ["postgresql", "mysql", "redis", "memcached"] } } }, "then": { "required": ["version"] } },
        { "if": { "properties": { "kind": { "enum": ["postgresql", "mysql", "redis", "s3"] } } }, "then": { "required": ["admin"] } },
        { "if": { "properties": { "kind": { "enum": ["memcached", "http", "tcp"] } } }, "then": { "properties": { "admin": false } } },
        {
          "if": { "properties": { "kind": { "const": "s3" } } },
          "then": { "properties": { "admin": { "required": ["interface"] } } },
          "else": { "properties": { "admin": { "properties": { "interface": false } } } }
        },
        { "if": { "properties": { "kind": { "not": { "const": "http" } } } }, "then": { "properties": { "token": false } } }
      ]
    },
    "admin": {
      "type": "object", "additionalProperties": false, "required": ["user", "password"],
      "properties": {
        "user": { "allOf": [{ "$ref": "#/definitions/template" }], "minLength": 1, "description": "Yöneticinin kullanıcı adı. Yer tutucu içerebilir." },
        "password": { "$ref": "#/definitions/secretTemplate", "description": "Yöneticinin parolası, hiç boş kalmayan gizli bir değişkenden: üretilen ya da cevabı zorunlu ve varsayılanı olmayan; örneğin ${env.ADMIN_CODE}." },
        "interface": { "enum": ["minio"], "description": "S3 sunucusunda hesapların nasıl açıldığı. Şimdilik yalnızca minio; Silo da bunu kullanır." }
      }
    },

    "data": {
      "type": "object", "additionalProperties": false, "required": ["title", "requirement", "tables"],
      "properties": {
        "title": { "$ref": "#/definitions/titleText", "description": "Yöneticinin gördüğü ad; örneğin Personel listesi." },
        "requirement": { "$ref": "#/definitions/partName", "description": "Verinin bulunduğu veritabanı: requires altındaki ad. Yalnızca postgresql." },
        "tables": {
          "type": "array", "minItems": 1, "maxItems": 200, "uniqueItems": true, "items": { "$ref": "#/definitions/tableName" },
          "description": "Tablolar şemalarıyla; örneğin public.staff ya da bir şemanın tamamı için hr.*."
        }
      }
    },
    "access": {
      "type": "object", "additionalProperties": false, "required": ["module", "data", "mode", "reason"],
      "properties": {
        "module": { "$ref": "#/definitions/moduleID", "description": "Verinin sahibi olan modülün kimliği." },
        "data": { "$ref": "#/definitions/partName", "description": "O modülün exposes altında verdiği ad." },
        "mode": { "enum": ["read", "write"], "description": "read yalnızca okur, write değiştirir de." },
        "reason": { "$ref": "#/definitions/reasonText", "description": "Yöneticinin onaylarken okuduğu Türkçe gerekçe." }
      }
    },
    "internet": {
      "type": "object", "additionalProperties": false, "required": ["reason"],
      "properties": {
        "reason": { "$ref": "#/definitions/reasonText", "description": "Yöneticinin onaylarken okuduğu Türkçe gerekçe." },
        "hosts": {
          "type": "array", "minItems": 1, "maxItems": 50, "uniqueItems": true, "items": { "$ref": "#/definitions/internetHost" },
          "description": "Modülün bağlandığı adresler, portlarıyla; örneğin adres.example.gov.tr:443. Yöneticiye gösterilir; birlikte en fazla 700 karakter olabilirler."
        }
      }
    },
    "privileges": {
      "type": "object", "additionalProperties": false, "minProperties": 1,
      "properties": {
        "shell": { "$ref": "#/definitions/reasonText", "description": "İmajda kabuk (sh, bash) bulunur." },
        "root-user": { "$ref": "#/definitions/reasonText", "description": "Süreç konteynerinde root olarak başlar." },
        "writable-files": { "$ref": "#/definitions/reasonText", "description": "İmajın dosyaları konteyner çalışırken değiştirilebilir." },
        "CHOWN": { "$ref": "#/definitions/reasonText", "description": "Dosyaların sahibini değiştirme yetkisi. root-user de gerekir." },
        "DAC_OVERRIDE": { "$ref": "#/definitions/reasonText", "description": "Dosya izinlerini aşma yetkisi. root-user de gerekir." },
        "FOWNER": { "$ref": "#/definitions/reasonText", "description": "Başka kullanıcıların dosyalarının izinlerini değiştirme yetkisi. root-user de gerekir." },
        "SETGID": { "$ref": "#/definitions/reasonText", "description": "Başka bir gruba geçme yetkisi. root-user de gerekir." },
        "SETUID": { "$ref": "#/definitions/reasonText", "description": "Başka bir kullanıcıya geçme yetkisi. root-user de gerekir." },
        "NET_BIND_SERVICE": { "$ref": "#/definitions/reasonText", "description": "1024'ten küçük portları dinleme yetkisi. root-user de gerekir." }
      },
      "dependencies": {
        "CHOWN": ["root-user"], "DAC_OVERRIDE": ["root-user"], "FOWNER": ["root-user"], "SETGID": ["root-user"], "SETUID": ["root-user"],
        "NET_BIND_SERVICE": ["root-user"]
      }
    },

    "variable": {
      "type": "object", "additionalProperties": false,
      "oneOf": [{ "required": ["value"] }, { "required": ["generate"] }, { "required": ["ask"] }],
      "properties": {
        "value": {
          "allOf": [{ "$ref": "#/definitions/template" }], "maxLength": 20000,
          "description": "Sabit metin. Yer tutucu içerebilir: ${requires.database.uri}, ${access.staff.uri}, ${env.NAME}, ${addresses.main.url}, ${processes.web.host}, ${module.version}, ${installation.code}. $${ yazılırsa ${ kalır."
        },
        "generate": { "$ref": "#/definitions/generate", "description": "Panelin ilk kurulumda ürettiği gizli değer." },
        "ask": { "$ref": "#/definitions/ask", "description": "Kurulum sihirbazında yöneticiye sorulan değer." },
        "secret": { "type": "boolean", "description": "true: Değer ekranda gizlenir. Üretilen değerler ve parola içeren adresler zaten gizlidir." },
        "immutable": { "type": "boolean", "description": "true: Değer ilk başlatmadan sonra değiştirilemez; örneğin saklanan veriyi şifreleyen anahtar." }
      },
      "if": { "required": ["value"] },
      "then": {
        "properties": { "immutable": { "const": false } },
        "if": { "properties": { "secret": { "const": true } }, "required": ["secret"] },
        "then": { "properties": { "value": { "pattern": "\\$\\{" } } }
      }
    },
    "generate": {
      "type": "object", "additionalProperties": false, "required": ["type"],
      "properties": {
        "type": { "enum": ["password", "hex", "base64", "uuid"], "description": "password harf ve rakamlardan oluşur. hex ve base64 rastgele baytlardır." },
        "length": { "type": "integer", "minimum": 16, "maximum": 128, "description": "Parolanın uzunluğu; önerilen 32. Yalnızca password için." },
        "bytes": { "type": "integer", "minimum": 16, "maximum": 128, "description": "Rastgele bayt sayısı; önerilen 32. Yalnızca hex ve base64 için." }
      },
      "allOf": [
        { "if": { "properties": { "type": { "const": "password" } } }, "then": { "required": ["length"] }, "else": { "properties": { "length": false } } },
        { "if": { "properties": { "type": { "enum": ["hex", "base64"] } } }, "then": { "required": ["bytes"] }, "else": { "properties": { "bytes": false } } }
      ]
    },
    "ask": {
      "type": "object", "additionalProperties": false, "required": ["title", "type"],
      "properties": {
        "title": { "$ref": "#/definitions/titleText", "description": "Alanın Türkçe başlığı." },
        "description": { "$ref": "#/definitions/descriptionText", "description": "Alanın altında görünen Türkçe açıklama." },
        "type": { "enum": ["text", "multiline", "number", "boolean", "choice", "url", "email", "host", "secret"], "description": "Alanın türü. secret ekranda gizlenir ve hiç geri gösterilmez." },
        "default": { "allOf": [{ "$ref": "#/definitions/argument" }], "minLength": 1, "description": "Alanda hazır gelen değer, her türde tırnak içinde; örneğin \"15\" ya da \"true\"." },
        "example": { "allOf": [{ "$ref": "#/definitions/argument" }], "minLength": 1, "description": "Alanda soluk görünen örnek." },
        "optional": { "type": "boolean", "description": "true: Alan boş bırakılabilir. Yazılmazsa değer zorunludur." },
        "choices": {
          "type": "array", "minItems": 2, "maxItems": 50, "uniqueItems": true, "items": { "$ref": "#/definitions/choice" },
          "description": "choice türünün seçenekleri."
        },
        "pattern": { "$ref": "#/definitions/expression", "description": "Değerin tamamının uyması gereken düzenli ifade (RE2). (?i) gibi ayarlar kullanılamaz, \\p{L} gibi sınıflar ise en fazla 5 kez." }
      },
      "allOf": [
        { "if": { "properties": { "type": { "const": "choice" } } }, "then": { "required": ["choices"] }, "else": { "properties": { "choices": false } } },
        { "if": { "properties": { "type": { "const": "secret" } } }, "then": { "properties": { "default": false } } },
        { "if": { "properties": { "type": { "enum": ["boolean", "choice"] } } }, "then": { "properties": { "pattern": false } } },
        {
          "if": { "properties": { "type": { "const": "number" } } },
          "then": { "properties": { "default": { "pattern": "^-?[0-9]+$" }, "example": { "pattern": "^-?[0-9]+$" } } }
        },
        {
          "if": { "properties": { "type": { "const": "boolean" } } },
          "then": { "properties": { "default": { "enum": ["true", "false"] }, "example": { "enum": ["true", "false"] } } }
        },
        {
          "if": { "properties": { "type": { "const": "url" } } },
          "then": { "properties": { "default": { "pattern": "^[Hh][Tt][Tt][Pp][Ss]?://" }, "example": { "pattern": "^[Hh][Tt][Tt][Pp][Ss]?://" } } }
        },
        {
          "if": { "properties": { "type": { "const": "email" } } },
          "then": { "properties": { "default": { "pattern": "^[^@]+@[^@]+$" }, "example": { "pattern": "^[^@]+@[^@]+$" } } }
        }
      ]
    },
    "choice": {
      "type": "object", "additionalProperties": false, "required": ["value", "title"],
      "properties": {
        "value": { "allOf": [{ "$ref": "#/definitions/line" }], "maxLength": 300, "description": "Değişkene yazılan değer." },
        "title": { "$ref": "#/definitions/titleText", "description": "Yöneticinin gördüğü Türkçe ad." }
      }
    },
    "file": {
      "type": "object", "additionalProperties": false, "required": ["content"],
      "properties": {
        "content": { "allOf": [{ "$ref": "#/definitions/template" }], "minLength": 1, "description": "Dosyanın içeriği. value gibi yer tutucu içerebilir." }
      }
    },

    "process": {
      "type": "object", "additionalProperties": false, "required": ["title", "resources"],
      "properties": {
        "title": { "$ref": "#/definitions/titleText", "description": "Yöneticinin gördüğü Türkçe ad; örneğin Arka plan işleri." },
        "image": { "$ref": "#/definitions/image", "description": "Yalnızca bu süreç için başka bir imaj." },
        "entrypoint": { "$ref": "#/definitions/command", "description": "İmajdaki ENTRYPOINT yerine: program ve değişkenleri ayrı ayrı." },
        "command": { "$ref": "#/definitions/command", "description": "İmajdaki CMD yerine: her parça ayrı bir öğe; örneğin [\"/app/requests\", \"serve\"]. Kabuk yoktur." },
        "user": { "$ref": "#/definitions/numericUser", "description": "Kullanıcı ve grup, sayıyla; örneğin 10001:10001. Yazılmazsa imajın kullanıcısı." },
        "ports": {
          "type": "object", "minProperties": 1, "maxProperties": 20, "propertyNames": { "$ref": "#/definitions/partName" },
          "additionalProperties": { "$ref": "#/definitions/port" },
          "description": "Sürecin dinlediği portlar, kendi seçtiğiniz adlarla. Sunucuda port açmaz."
        },
        "health": { "$ref": "#/definitions/health", "description": "Sürecin çalıştığının nasıl anlaşıldığı. Portu olan süreçte zorunludur." },
        "copies": { "$ref": "#/definitions/copies", "description": "Aynı anda kaç konteyner çalışır. Yazılmazsa bir. Birimi olan süreçte en fazla bir." },
        "resources": { "$ref": "#/definitions/resources", "description": "Bir konteynerin sınırları. Yönetici sonradan değiştirebilir." },
        "temporary": {
          "type": "array", "minItems": 1, "maxItems": 20, "uniqueItems": true, "items": { "$ref": "#/definitions/path" },
          "description": "Yazılabilen geçici klasörler; örneğin /tmp. İmajın diğer dosyaları yalnızca okunur."
        },
        "sharedMemoryMb": { "type": "integer", "minimum": 1, "maximum": 1048576, "description": "/dev/shm büyüklüğü, MB. Yazılmazsa 64. Bellek sınırına dahildir." },
        "stopSeconds": { "type": "integer", "minimum": 1, "maximum": 600, "description": "Durdurulurken tanınan süre, saniye. Yazılmazsa 30." }
      },
      "if": { "required": ["ports"] },
      "then": { "required": ["health"] }
    },
    "port": {
      "type": "object", "additionalProperties": false, "required": ["port", "protocol"],
      "properties": {
        "port": { "type": "integer", "minimum": 1, "maximum": 65535, "description": "Programın konteynerde dinlediği port." },
        "protocol": { "enum": ["http", "tcp"], "description": "http: tarayıcıların ve HTTP istemcilerinin konuştuğu port. Diğer her şey tcp." }
      }
    },
    "health": {
      "type": "object", "additionalProperties": false,
      "oneOf": [{ "required": ["http"] }, { "required": ["tcp"] }, { "required": ["command"] }],
      "properties": {
        "http": {
          "type": "object", "additionalProperties": false, "required": ["port", "path"],
          "properties": {
            "port": { "$ref": "#/definitions/partName", "description": "Sürecin http portunun adı." },
            "path": { "$ref": "#/definitions/healthPath", "description": "200-399 arası bir durumla yanıt vermesi gereken yol; örneğin /healthz." }
          },
          "description": "Bir HTTP adresi yanıt verir."
        },
        "tcp": {
          "type": "object", "additionalProperties": false, "required": ["port"],
          "properties": { "port": { "$ref": "#/definitions/partName", "description": "Sürecin portunun adı." } },
          "description": "Bir port bağlantı kabul eder."
        },
        "command": {
          "allOf": [{ "$ref": "#/definitions/command" }, { "items": [{ "not": { "enum": ["CMD", "CMD-SHELL", "NONE"] } }] }],
          "description": "Konteynerde çalışan bir komut 0 ile biter. Doğrudan programla başlar; örneğin [\"pg_isready\"]."
        },
        "startSeconds": { "type": "integer", "minimum": 1, "maximum": 3600, "description": "Yeni bir konteynerin hazır olması için tanınan süre, saniye. Yazılmazsa 60." },
        "intervalSeconds": { "type": "integer", "minimum": 1, "maximum": 300, "description": "İki denetim arasındaki süre, saniye. Yazılmazsa 10." }
      }
    },
    "copies": {
      "type": "object", "additionalProperties": false, "required": ["default", "max"],
      "properties": {
        "default": { "type": "integer", "minimum": 1, "maximum": 100, "description": "İlk kurulumdaki kopya sayısı." },
        "max": { "type": "integer", "minimum": 1, "maximum": 100, "description": "Yöneticinin seçebileceği en fazla kopya sayısı." }
      }
    },
    "resources": {
      "type": "object", "additionalProperties": false, "required": ["memoryMb", "cpus"],
      "properties": {
        "memoryMb": { "type": "integer", "minimum": 16, "maximum": 1048576, "description": "Bellek sınırı, MB. Aşan süreç durdurulup yeniden başlatılır." },
        "cpus": { "type": "number", "minimum": 0.05, "maximum": 256, "description": "İşlemci sınırı; 0.5 yarım çekirdektir." },
        "processes": { "type": "integer", "minimum": 1, "maximum": 100000, "description": "En fazla süreç ve iş parçacığı sayısı. Yazılmazsa 512." }
      }
    },

    "task": {
      "type": "object", "additionalProperties": false, "required": ["title", "process", "command", "when"],
      "properties": {
        "title": { "$ref": "#/definitions/titleText", "description": "Yöneticinin gördüğü Türkçe ad; örneğin Veritabanını hazırla." },
        "process": { "$ref": "#/definitions/partName", "description": "İmajı, kullanıcısı ve birimleri kullanılan süreç." },
        "command": { "$ref": "#/definitions/command", "description": "Çalışan komut: her parça ayrı bir öğe." },
        "when": { "enum": ["beforeStart", "manual"], "description": "beforeStart: her yeni sürümde, süreçler başlamadan önce bir kez. manual: yönetici başlatınca." }
      }
    },
    "volume": {
      "type": "object", "additionalProperties": false, "required": ["title", "process", "path", "backup"],
      "properties": {
        "title": { "$ref": "#/definitions/titleText", "description": "Yöneticinin gördüğü Türkçe ad; örneğin Yüklenen dosyalar." },
        "process": { "$ref": "#/definitions/partName", "description": "Klasörü kullanan tek süreç." },
        "path": { "$ref": "#/definitions/path", "description": "Konteynerdeki tam yol; örneğin /var/lib/app." },
        "backup": { "enum": ["files", "service", "none"], "description": "files: dosyalar kopyalanır. service: sunulan hizmetten alınır (veritabanı dökümü). none: yeniden üretilebilir, yedeklenmez." }
      }
    },
    "address": {
      "type": "object", "additionalProperties": false, "required": ["title", "process", "port"],
      "properties": {
        "title": { "$ref": "#/definitions/titleText", "description": "Yöneticinin gördüğü Türkçe ad; örneğin Uygulama adresi." },
        "process": { "$ref": "#/definitions/partName", "description": "Adresin açtığı süreç." },
        "port": { "$ref": "#/definitions/partName", "description": "O sürecin http portunun adı." },
        "defaultSubdomain": { "$ref": "#/definitions/subdomain", "description": "Kurulumda önerilen alt alan adı; örneğin basvuru." }
      }
    }
  }
}
```
