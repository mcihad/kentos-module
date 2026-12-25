# The file `kentos.module.json`

- Start with the template of the language in `assets/<language>/kentos.module.json`. `assets/example/kentos.module.json` shows a larger module, and [the schema](../../../schemas/kentos.module.v1.json) has every field and limit.
- The file stands in the root of the repository. It is strict: an unknown field, an empty text, or a wrong name makes it invalid.
- Texts for people (`name`, `description`, `title`, `reason`) are Turkish and simple. An administrator reads them who knows neither the application nor Linux. They never name an institution, only "kurum".
- Names inside the file, such as `web` or `database`, start with a small letter and contain only `a-z` and digits. They are names of hosts and volumes and should never change later.
- Leave out a field that would be empty or that only repeats its default.

## The module itself

| Field | Meaning |
| --- | --- |
| `$schema` | `https://raw.githubusercontent.com/mcihad/kentos-module/main/schemas/kentos.module.v1.json`, so editors check the file |
| `manifestVersion` | Always `1` |
| `id` | Small letters, digits, and hyphens, at most 40 characters, such as `basvuru-takip`. **It can never change**, so ask the developer. |
| `name`, `description` | At most 60 and 500 characters |
| `category` | `application`, `worker`, `database`, `cache`, `storage`, `queue`, or `tool` |
| `icon` | An SVG, PNG, or WebP beside this file, at most 64 KB. A PNG or WebP has at most 1024 × 1024 pixels, and an SVG [only draws](#icons). |
| `version` | Three numbers, such as `2.4.1`, or `2.5.0-rc.1`. It is also the version of the image. If the application has a version already, take the next one, because you changed it: `2.4.1` becomes `2.5.0`. |
| `breakingVersions` | Versions that need the attention of an administrator. An automatic update never crosses one. |
| `publisher`, `homepage`, `repository`, `license` | Where the module comes from. The addresses start with `https://`. |
| `image` | `registry/name:${version}`, with the registry also for Docker Hub: `docker.io/...`. Never `latest`, and the version contains a digit. `ghcr.io/example/...` in the templates only holds the place of the real address: it passes the check, but nobody can install it. |
| `build` | Instead of `image`, see [publishing](publish.md#without-an-image). |
| `minPlatformVersion` | The oldest KentOS that can install the module. Leave it out, unless the file has a field that an older one does not know. |

### Icons

KentOS accepts an SVG by a list of what draws: forms, texts, gradients, patterns, masks, and filters, with their attributes. It refuses everything else, such as `<style>`, `<image>`, `<a>`, `<metadata>`, a script, an animation, a DOCTYPE, and the private attributes of a drawing program.

- Write the styles of a class into the elements: `<style>.a{fill:#fff}</style><path class="a" d="..."/>` becomes `<path fill="#fff" d="..."/>`. Illustrator does this with the option "Presentation Attributes", and Inkscape saves a "Plain SVG".
- An address leads only to a part of the same file, such as `fill="url(#a)"` or `<use href="#a"/>`.
- If this changes the picture, take a PNG with 256 × 256 pixels.

## Processes

```json
{
  "processes": {
    "web": {
      "title": "Web uygulaması",
      "command": ["serve"],
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/healthz" }, "startSeconds": 90 },
      "copies": { "default": 1, "max": 4 },
      "resources": { "memoryMb": 512, "cpus": 1 },
      "temporary": ["/tmp"],
      "stopSeconds": 60
    },
    "worker": {
      "title": "Arka plan işleri",
      "command": ["work"],
      "resources": { "memoryMb": 256, "cpus": 0.5 }
    }
  }
}
```

- One entry for each program that runs all the time: the web application, a worker, a scheduler. All use the same image. `image` in a process names another one, for example for a program that is written in another language.
- `command` keeps the entrypoint of the image and replaces its command. `entrypoint` replaces both. Each is a list, one argument for each entry, because no shell splits a text. Placeholders and variables are not replaced there; the program reads the environment itself.
- `user` is only needed if the image starts as root or names its user by name: two numbers, such as `65532:65532`.
- `health` has exactly one of `http` (port and path), `tcp` (`{ "port": "http" }`), and `command` (a program in the image that ends with 0). Prefer `http`, which needs no program in the image. `startSeconds` is the time that a new copy may need until the first good answer (60 without it), and `intervalSeconds` the time between two questions (10). See [health](container.md#health).
- `copies` is what an administrator may start. Without it there is exactly one. See [copies and updates](container.md#copies-and-updates).
- `resources` are required. Measure them during the [trial](trial.md#what-to-measure) and give about twice of what the application needs. The administrator can raise them.
- `temporary` are folders in memory. Name `/tmp` for everything that is written in Java, .NET, Python, or Node.js.
- `sharedMemoryMb` is the size of `/dev/shm` (64 without it), `resources.processes` the number of processes and threads (512), and `stopSeconds` the time for the end (30, at most 600).

## Tasks

```json
{
  "tasks": {
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["migrate"], "when": "beforeStart" },
    "reindex": { "title": "Arama dizinini yeniden oluştur", "process": "web", "command": ["reindex"], "when": "manual" }
  }
}
```

- `beforeStart` runs once for each new version before its processes start. `manual` waits for an administrator.
- A task is a container of its own with the image, user, variables, volumes, and limits of its process. It must end by itself, with 0 if it worked.
- **The first account:** nobody can type a command in a container. So let the task before the start add the first administrator of the application if there is none, with a name and a password from two questions (`ask`), the password with the type `secret`. Later runs change nothing, also not a password that was changed in the application. Say this in the `description` of the question.

## Volumes

```json
{
  "volumes": {
    "files": { "title": "Yüklenen dosyalar", "process": "web", "path": "/var/lib/app", "backup": "files" }
  }
}
```

- The content stays during updates, and belongs to the user of the process. `backup` is `files`, or `none` for what can be made again. `service` is only for a process that offers a database.
- A volume belongs to one process, which then has exactly one copy and never moves to another server. For files of users, prefer [S3](services.md#s3).
- A new volume is empty. Files that the image has at this path are hidden, so the application must create what it needs.
- The path is a folder of its own, such as `/var/lib/app`, never one of the image, such as `/etc` or `/app/config`. Volumes, `temporary`, and `files` never lie inside each other.

## Variables

```json
{
  "env": {
    "DATABASE_URL": { "value": "${requires.database.uri}" },
    "TZ": { "value": "Europe/Istanbul" },
    "SESSION_SECRET": { "generate": { "type": "hex", "bytes": 32 } },
    "ENCRYPTION_KEY": { "generate": { "type": "base64", "bytes": 32 }, "immutable": true },
    "MAIL_FROM": {
      "ask": { "title": "Gönderen adresi", "description": "Kullanıcılara giden e-postalar bu adresten gelir.", "type": "email", "example": "bilgi@example.org" }
    },
    "LOG_LEVEL": {
      "ask": {
        "title": "Kayıt ayrıntısı", "type": "choice", "default": "info",
        "choices": [{ "value": "info", "title": "Normal" }, { "value": "debug", "title": "Ayrıntılı" }]
      }
    }
  }
}
```

| Source | Use it for |
| --- | --- |
| `value` | Everything that the module knows: fixed settings, and [placeholders](#placeholders) |
| `generate` | Every secret that only the application uses: `password` with `length`, `hex` or `base64` with `bytes` (16 to 128), or `uuid`. Nobody must invent or type it, and an administrator cannot replace it by an old one. |
| `ask` | What only the institution knows. Each question makes the installation harder, so ask only for what has no good default. |

- The types of `ask` are `text`, `multiline`, `number`, `boolean`, `choice`, `url`, `email`, `host`, and `secret`. A question is required unless it says `optional: true`. `pattern` is a regular expression (RE2) for the whole value, with at most 200 characters; then give an `example` too. Settings such as `(?i)` are not allowed, so write `[Tt][Rr]`. A class such as `\p{L}` stands in it at most 5 times.
- Every variable exists, and one without a value is an empty text, see [settings](container.md#settings).
- A question cannot depend on another one. If it belongs to an optional service, such as the address of the sender, make it `optional` too, and say in its `description` when it must be filled in.
- `immutable: true` locks a value after the first start. Use it for a key that encrypts stored data.
- `secret: true` hides an asked or composed value. Generated values and everything with a password are hidden anyway. Never write a secret into this file: everybody can read it.

## Placeholders

They work only in `value`, in `content` of a file, and in `admin` and `token` of a service.

| Placeholder | Value |
| --- | --- |
| `${requires.<name>.<output>}` | An output of the connected [service](services.md) |
| `${access.<name>.<output>}` | An output of the connection to the data of another module |
| `${env.<NAME>}` | Another variable |
| `${addresses.<name>.url}`, `.host` | The [public address](container.md#public-address) |
| `${processes.<name>.host}` | The name of an own process in the network |
| `${module.id}`, `${module.version}` | From this file |
| `${installation.code}`, `${installation.name}` | How the administrator called this installation. It is not the name of the institution: ask for that one if the application shows it. |

- There are no functions and no conditions. Use the finished address of a service (`uri`, `jdbcUri`, `adoNet`) instead of joining its parts, because it encodes every special character of the password.
- The placeholder of an optional service that nobody connected is an empty text.
- `$${` writes `${` itself.
- After replacing, one text has at most 100 KB, and all variables and files together at most 500 KB. Larger texts belong into the image.

## Files

```json
{
  "env": {
    "API_URL": { "ask": { "title": "Hizmet adresi", "type": "url", "example": "https://api.example.org" } }
  },
  "files": {
    "/etc/app/config.json": { "content": "{ \"api\": \"${env.API_URL}\" }\n" }
  }
}
```

KentOS writes small configuration files, read-only and for every process. Use them for a program that does not read the environment. A value is inserted as it is, so a quote or a backslash in it can break the format of the file. Choose types that have none, such as `url`, `number`, `choice`, or a generated `hex`.

## Addresses

```json
{
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http", "defaultSubdomain": "basvuru" }
  }
}
```

One entry for each port that people open in the browser. Everything else stays closed.

## Requirements

```json
{
  "requires": {
    "database": { "kind": "postgresql", "minVersion": "16", "title": "Veritabanı", "features": ["pg_trgm"] },
    "mail": { "kind": "smtp", "title": "E-posta sunucusu", "description": "Kullanıcılara bildirim gönderir.", "optional": true }
  }
}
```

See [services](services.md) for the kinds and their outputs. `minVersion` is the oldest version with which the application was really tried, so the [trial](trial.md) starts exactly this one. A number that is higher than necessary shuts out institutions with an older server. `optional: true` is only right if the application works without the service.

## Data of other modules

```json
{
  "access": {
    "staff": { "module": "personnel", "data": "staff", "mode": "read", "reason": "Başvuruyu alan personelin adını göstermek için." }
  },
  "exposes": {
    "requests": { "title": "Başvurular", "requirement": "database", "tables": ["public.request"] }
  },
  "env": {
    "STAFF_DATABASE_URL": { "value": "${access.staff.uri}" }
  }
}
```

`access` uses tables that another module offers under `exposes`. It gives a connection of its own to the PostgreSQL database of that module, with rights only for these tables. An administrator can take it back at any time; the variable is then empty.

## Internet

```json
{
  "internet": { "reason": "Döviz kurlarını okur.", "hosts": ["api.example.org:443"] }
}
```

Only for public addresses. A server in the network of the institution is a [requirement](services.md#other-servers) instead. The reason tells an administrator what is sent and received. All hosts together have at most 700 characters; `*.example.org:443` stands for many of them.

## Offering a service

```json
{
  "env": {
    "API_TOKEN": { "generate": { "type": "hex", "bytes": 32 } }
  },
  "provides": {
    "api": { "kind": "http", "version": "1.0", "process": "web", "port": "http", "token": "${env.API_TOKEN}" }
  }
}
```

Other modules then connect to this port. A client sends the token as a bearer token, and the application must check it.

A module that offers a database, Redis, or S3 instead names in `admin` the account with which KentOS creates the ones for other modules: `"admin": { "user": "postgres", "password": "${env.POSTGRES_PASSWORD}" }`. Generate this password, or ask for it without `optional` and `default`: a password that somebody could leave empty is refused. For S3, `admin` also has `"interface": "minio"`, which is the only one today. This is work for the software itself, hardly ever for an application.

## Privileges

Each one is a risk that the administrator must accept, and that the panel shows first. `internet`, each entry of `access`, and some [extensions of PostgreSQL](services.md#extensions) are risks too. Before you ask for a privilege, use the way in the last column.

| Name | Allows | How to avoid it |
| --- | --- | --- |
| `shell` | The image contains a shell | Use a last stage without one. Start programs directly. Check the health with `http`. |
| `root-user` | The process starts as root | Set a numeric user in the image or in `user`. Use a port above 1024. |
| `writable-files` | The files of the image can be changed, and programs in temporary folders can be started | Name every folder that is written in `temporary` or as a volume. |
| `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETGID`, `SETUID` | This right of root, only together with `root-user` | They are for start scripts that prepare folders and then leave root. Start the program itself with `user`. |
| `NET_BIND_SERVICE` | Ports below 1024, only together with `root-user` | Use a port above 1024. |

```json
{
  "privileges": { "shell": "Belgeleri dönüştüren LibreOffice programı bir kabuk betiğiyle başlar." }
}
```

The reason says in Turkish why there is no other way. "Gerekli" is no reason.
