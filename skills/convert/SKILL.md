---
name: convert
description: >-
  Turns an application into a KentOS module, in whatever language it is written: studies it, makes it fit, writes a
  Dockerfile with an image without a shell and the file kentos.module.json, checks it, tries it under the limits of
  KentOS, and prepares its publishing. Use when a developer wants to run an application on KentOS ("bu uygulamayı KentOS
  modülüne çevir", "KentOS için paketle", "kentos.module.json yaz", "modül hazırla"), when a module gets a new version
  ("modülün yeni sürümünü çıkar"), or when it does not install, does not start, or does not pass its check. For an idea
  without an application, use the skill create.
---

# Turn an application into a KentOS module

KentOS is a control panel with which an institution installs and updates applications on its own servers. It installs only modules. A **module** is an image with a fixed version and the file `kentos.module.json`, which says what the application needs, what the administrator must enter, and how it runs.

KentOS trusts no module. Each one runs without root, with read-only files, without a shell, and in a network that leads only to what its file names. Everything beyond that is a risk, which an administrator reads and accepts before the installation. So a good module asks for nothing that it does not need.

The files below `references/`, `assets/`, and `scripts/` lie in the folder of this skill, `${CLAUDE_SKILL_DIR}`. Read a reference when its step names it, and only the one for the language of the application.

If an existing module fails, begin with [references/problems.md](references/problems.md), and then go on with step 6. If a module that somebody already uses gets a new version, begin with [this list](references/publish.md#a-new-version). If there is no application yet, only an idea, use the skill `create` of this plugin.

## Rules

1. Read the code before you ask. Ask only what it does not answer, everything at once, and each question with your recommendation.
2. Change the application only where KentOS needs it. It must still start on the computer of a developer as before. So a value that moves into the environment stays as the default if it is neutral, such as a port. An address or an account of one institution moves into a file for development, see [settings](references/container.md#settings).
3. Find the cause of an error. Never add a privilege, `internet`, or a higher limit only to make it disappear.
4. Write no password, key, or token into a file, an image, or a log. If the code contains a real one, take it out and say so: it stays in the history of Git, so the developer must replace it.
5. Nothing leaves the computer without a yes of the developer: no push, no tag, no image in a registry, no release.
6. Speak the language of the developer. The texts in `kentos.module.json` are Turkish, short, and clear for an administrator who knows neither the application nor its technology. They say "kurum" and never name an institution.
7. Say what you did not try. Never report a step as done because it should work.

## 1. Study the application

Answer each question from the code, the settings, and files such as `Dockerfile`, `docker-compose.yml`, `Procfile`, or scripts for a server:

| Question | Look for |
| --- | --- |
| How is it built? | Language and version, package manager, lock file, several projects in one repository, private packages |
| What runs all the time? | The web server, workers, schedulers |
| What runs once? | Migrations, first data, and how the first administrator is created, because nobody can type a command in a container. See [tasks](references/manifest.md#tasks). |
| Which services does it use? | Database, Redis, S3, mail, LDAP, APIs, and how it connects to each one |
| What does it reach on the internet? | Addresses in the code, SDKs, checks of a license |
| What does it write? | Uploads, caches, logs, sessions, SQLite, temporary files |
| What does it start or load? | Other programs, shell commands, libraries with native code, fonts |
| How is it configured? | Every variable and setting: which are secret, and which differ between two institutions |
| What is tied to one place? | Name, logo, and addresses of an institution, `localhost`, fixed ports, paths of Windows |
| Can two copies run at once? | State in memory, files, schedulers |
| Is it already in use somewhere? | Its data and files, and keys on which stored data depend. See [an application in use](references/publish.md#an-application-that-is-already-in-use). |
| Can it stand open to others? | Pages without a sign-in, SQL and HTML put together from input, packages with known weaknesses (`npm audit` and similar tools) |

## 2. Plan, and ask once

Show a short plan: processes, tasks, services, volumes, the changes in the code, and the risks that would stay. Ask what is still open together with it. Usually these are:

- **The `id` of the module.** It can never change, so suggest one and let the developer decide.
- **Where the image is published,** if the repository has no address on GitHub.
- **Uploads** in S3 or on a volume. A volume is simpler, but then only one copy can run.
- **What a setting means,** if neither its name nor the code says so.
- **A part that needs a shell** or a language without a template: whether to replace it, to leave it out, or to accept the risk.

If nobody answers, take your recommendation and name it in the report.

## 3. Make it fit

Read [references/container.md](references/container.md) and go through its checklist with the code. For the connections, read [references/services.md](references/services.md). For the language, read the reference in the table of step 4. Nearly every application needs this:

- Addresses, passwords, and keys come from the environment.
- It writes only to `/tmp` or a volume, and its log to the standard output.
- An address for the health check answers without a sign-in and without the database.
- It listens on `0.0.0.0` and on a port above 1024.
- It ends in time on SIGTERM.
- Migrations are a command of their own, which can run twice and does not break the former version.
- Links, redirects, and secure cookies follow the public address.

Then run the tests of the application.

## 4. Write the Dockerfile

| Language | Template | Reference |
| --- | --- | --- |
| Go | `assets/go/` | [go.md](references/go.md) |
| Rust | `assets/rust/` | [rust.md](references/rust.md) |
| Node.js, TypeScript | `assets/nodejs/` | [nodejs.md](references/nodejs.md) |
| Next.js | `assets/nextjs/` | [nodejs.md](references/nodejs.md#nextjs) |
| Python | `assets/python/` | [python.md](references/python.md) |
| .NET | `assets/dotnet/` | [dotnet.md](references/dotnet.md) |
| Java, Spring | `assets/java/` | [java.md](references/java.md) |
| Only pages: Vite, Angular, static export | `assets/static/` | [other.md](references/other.md#pages-without-a-server) |
| PHP, a finished image, other languages | | [other.md](references/other.md) |

- Copy all files of the template, also `.dockerignore`, into the root of the repository, and adapt every place with "Adapt". Take the version of the language that the application uses.
- `.dockerignore` also names every folder with data of this computer, such as uploads, logs, and databases in a file. Otherwise, real files of people get into the build. `.gitignore` names most of these folders.
- If others still use an existing `Dockerfile`, leave it alone. Name the new files `kentos.Dockerfile` and `kentos.Dockerfile.dockerignore`, and build with `--file kentos.Dockerfile`.
- Fonts, libraries of the system, programs, locales, and certificates of an institution: [references/additions.md](references/additions.md).
- The last stage contains no shell, no compiler, and no secret, starts as a user with a number, and names no `latest`. Name its image with the [digest](references/publish.md#the-digest-of-an-image), so the trial and the release use the same one.

## 5. Write `kentos.module.json`

Read [references/manifest.md](references/manifest.md). The template has a file that fits its Dockerfile. If the application has no icon as SVG, PNG, or WebP up to 64 KB, copy [the one of this skill](assets/icon.svg). An SVG often needs a [small change](references/manifest.md#icons).

Then compare the file with your answers from step 1. Each program is a process, each command that runs once a task, each service a requirement, each public address on the internet a host in `internet`, each folder that is written a volume or in `temporary`, and each setting a variable. Ask the administrator only for what no default can know, and let KentOS generate every secret that only the application uses.

## 6. Check the file

```bash
node "${CLAUDE_SKILL_DIR}/scripts/kentos-module.mjs" validate .
```

The script belongs to this plugin and has the same rules as the panel. It starts no other program, uses no network, and changes nothing. It checks the file with its icon and its Dockerfile, and then names the risks that an administrator must accept. Repair every message. For each risk, look for a way without it: the table of [privileges](references/manifest.md#privileges) names one, and so does the part about [extensions of PostgreSQL](references/services.md#extensions).

The script needs Node.js 20 or newer. If it is missing, start this and the next command with Docker, here for `validate`:

```bash
docker run --rm --network none --user "$(id -u):$(id -g)" --volume "${CLAUDE_SKILL_DIR}/scripts:/kentos:ro" --volume "$PWD:$PWD" --workdir "$PWD" docker.io/library/node:24-alpine node /kentos/kentos-module.mjs validate .
```

Without both, look yourself for what the script would find, with [references/manifest.md](references/manifest.md) and the schema `${CLAUDE_PLUGIN_ROOT}/schemas/kentos.module.v1.json`, and **say in the report that the file was not checked.**

## 7. Try it

```bash
node "${CLAUDE_SKILL_DIR}/scripts/kentos-module.mjs" trial .
```

It writes the folder `kentos.trial`, with which Docker starts the module and everything that it needs under the limits of KentOS, and it shows the commands for this. Read [references/trial.md](references/trial.md) before you use them: it says how to look into the image, which values to change, and what to measure. Always do this if Docker is there. For every error, look into [references/problems.md](references/problems.md) first.

After each change of the application, the Dockerfile, or the manifest, check and try again. At the end, write about twice of the measured memory into `resources`, and remove the trial with its data. The folder can stay on this computer: Git ignores it, because it contains the answers of the trial.

## 8. Prepare the publishing

Read [references/publish.md](references/publish.md). Write the workflow, explain the first release, and stop before anything becomes public.

## 9. Report

Tell the developer, in this order and in a few lines each:

1. What now exists, and what you changed in the application and why.
2. What the trial showed: the size of the image, the memory, the time of the start and of the end, and which functions you used.
3. **The risks that an administrator will see,** as the check names them. For each one: what it means, why the module needs it, and how it could be avoided later. If there is none, the module gets the mark "Sıkı yalıtım".
4. **Weaknesses of the application itself** that you saw, such as pages without a sign-in. KentOS protects the server and the other modules from this application, but not the application from its visitors, and "Sıkı yalıtım" says nothing about that. Repair them only if the developer asks for it.
5. What you did not try or check, and what you assumed.
6. The next steps: what the developer must decide, publish, and test in a real KentOS, and how the data of an application in use get there.
