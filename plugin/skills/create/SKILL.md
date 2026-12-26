---
name: create
description: >-
  Builds a new application as a KentOS module from an idea: asks how people work, plans it, writes it from a tested
  starter with sign-in, roles, lists, an audit, and tests, shows it in the browser, and then makes the image, checks it,
  and tries it under the limits of KentOS. Use when somebody wants an application or a worker for KentOS that does not
  exist yet ("KentOS için izin takip modülü yaz", "yeni bir modül oluştur", "envanter uygulaması lazım", "şu işi yapan bir
  modül yapalım"), also if they only describe their work and never mention code. For an application that exists already,
  use the skill convert.
---

# Create a KentOS module

KentOS is a control panel with which an institution installs and updates applications on its own servers. It installs only modules. A **module** is an image with a fixed version and the file `kentos.module.json`, which says what the application needs, what the administrator must enter, and how it runs.

This skill leads from an idea to a module that runs. Whoever asks for one often knows the work of the institution and not software. So ask about the work, decide the technology yourself, and show something that runs as early as possible.

The files below `references/` lie in the folder of this skill.

## Rules

1. Ask once, everything together, and each question with your recommendation. Ask about people, records, and rules. Do not ask about frameworks, ports, or databases.
2. Build the smallest version that somebody can really use from the first step to the last one. Write down what comes later instead of building half of it.
3. Never build your own sign-in, sessions, or password storage from scratch. The [starter](#3-write-the-starter) has them, and its tests show that they work.
4. Every rule about who may see or change something stands in the query or in the server, and has a test in which the wrong person tries it.
5. Write no name, address, or logo of an institution into the code. Another institution will install the same module. What differs is a question of `kentos.module.json`.
6. Use invented names and data in tests and examples. Never copy real data of people into the repository.
7. Nothing leaves the computer without a yes: no push, no image in a registry, no release. And nothing new is installed on it. Name the images that Docker will load for the database and for the build together with the [plan](#2-plan), and load them only after a yes.
8. Speak the language of the person. The texts of the application and of `kentos.module.json` are Turkish, say "siz", and need no knowledge of computers.
9. Say what you did not try. Never report a step as done because it should work.

## 1. Understand the work

First look at the folder. If it contains an application, use the skill `convert`. If it contains something else, suggest a new folder. If the person wants a known product, such as a database, look with them into the list of KentOS ("Modüller") before you build anything.

Then find out what the request does not say yet:

| Ask | Because it decides |
| --- | --- |
| Who uses it, and who may see, decide, or change what? | Roles, and which records a person sees |
| What happens to one record, from its beginning to its end? | States, and who may move it on |
| What must be known about it? Which part of that is personal? | Fields. Leave out what no step needs, see [personal data](references/application.md#personal-data). |
| What comes in or goes out: files, mails, lists for Excel, papers, other programs? | Services, and a second process |
| What takes long or happens at night? | A worker |
| What should it be called? | `name`, and the `id`, which can never change, such as `izin-takip` |

If you have a tool that shows questions with choices, use it, with your recommendation as the first choice. Do not ask what you can recommend. "Bir kişi yalnız kendi kayıtlarını, amir kendi biriminin kayıtlarını görsün mü? Önerim: evet" is better than an open question.

## 2. Plan

Show a plan that the person can check without knowing software, and wait for their answer. If nobody answers, go on with your recommendation and say so in the report:

- the pages, and what each role does there,
- the records with their fields and states,
- what the administrator of KentOS must have and enter during the installation,
- what the first version leaves out.

Decide the parts yourself. Nearly every module is **one process and one PostgreSQL database**. Add something only if the work needs it:

| Need | Part |
| --- | --- |
| Pages and forms | The process `web` |
| Something that takes longer than a few seconds, or happens at a fixed time | A second process `worker` from the same image, see [jobs](references/application.md#jobs) |
| Files of the users | A requirement `s3`, see [files](references/application.md#files) |
| Mails | An optional requirement `smtp`, see [mails](references/application.md#mails) |
| Data that another module has | `access`. The administrator approves it, and nobody copies data. |
| Other modules read the data of this one | `exposes` for tables, or `provides` for an interface |
| A queue, a cache, a search server, a second database | Nothing. PostgreSQL does all of this for some thousand users. |

**The language:** take Go, unless the person or their team wants another one. The starter is in Go, its image has 26 MB, and it needs 2 MB of memory while nobody uses it. For Rust, Node.js, Python, .NET, or Java, read [references/languages.md](references/languages.md). Advise against PHP, because its image contains a shell.

## 3. Write the starter

The starter is a small, complete application: sign-in with roles, users, a list with search and pages, a form, an audit, tests, a `Dockerfile`, and a `kentos.module.json`. Its files stand as blocks of code in these pages. Write them into the empty folder, page by page:

| Page | Contains |
| --- | --- |
| [database.md](references/starter/database.md) | Migrations, passwords, users, sessions, one kind of record, and their tests |
| [web.md](references/starter/web.md) | The web server with its addresses, forms, and tests |
| [pages.md](references/starter/pages.md) | The templates and the styles |
| [program.md](references/starter/program.md) | The commands, `go.mod`, the image, and the manifest |
| [jobs.md](references/starter/jobs.md), [mail.md](references/starter/mail.md), [files.md](references/starter/files.md) | Only if the plan needs them |

**Write the code as it stands there,** also what looks too careful: it was tried, and most of it answers a mistake that others made. Change only these texts, already while you write:

| In the starter | Becomes |
| --- | --- |
| `github.com/example/talep-takip` | The address of the new repository |
| `talep-takip` | The `id` of the module |
| `Talep Takip` | Its name |
| `icon.svg` and `internal/web/static/icon.svg` | One simple symbol, the same in both files. It contains only elements that draw, such as `path`: no `style` element, script, picture, or link. |

Then run `go mod tidy`, write a short `README.md` for the next developer, and [start it once](references/application.md#start-it) before you change more. If something fails now, it is not because of your changes. If Go is missing, build and test in a container with the image of the `Dockerfile`.

For a module without pages, write only the command `migrate`, the migrations, `internal/jobs`, and their tests, and let `work` take the place of `serve`, see [jobs](references/application.md#jobs). Its process is a worker: without a port, a health check, an address, and users.

## 4. Write the application

Read [references/application.md](references/application.md) for each part that you build, and [references/turkish.md](references/turkish.md) before the first page or query. Then go this way, one kind of record after the other:

1. **The table.** Before the first release, change `0001_start.sql`. After it, every change is a new file, because installations already ran the old one.
2. **The operations** in `internal/store`, with the rule who may see and change a record in every query.
3. **The tests of these rules:** another user with a guessed number, a normal user at a page for administrators, a step in the wrong state, two people at the same time.
4. **The pages.** Keep the parts of the starter that already work, such as errors, notices, pages, and the version of a record.
5. Remove the record "talep" when yours takes its place, and then search all files for `talep`. Nothing of the example stays.

Run the tests after each step. Then start the application, and use it yourself in a browser if you have one: as each role, on the width of a phone, with a long text, with an empty list, and with a mistake in each form. Show it to the person before you go on, and change what they find.

Before you leave this step, go once through the [list at the end](references/application.md#before-the-first-release) of the reference.

## 5. Make it a module

Load the skill `convert` of this plugin, `/kentos-module:convert`, and go on there. The starter already fulfils its steps 1 to 4, so begin with step 5, `kentos.module.json`. Its steps check the file, try the image under the limits of KentOS, prepare the publishing, and end with the report.

Compare the file with what you built:

- every variable that the code reads stands in `env`, and nothing else,
- the texts of `requires` and `ask` say what the service and the value are for in this application,
- `description` says in one or two sentences what people do with it.

Use the running trial once more from the first sign-in to the end of a record, because there the files are read-only and the database has a password with every special character.

## 6. Report

Add to the report of `convert`:

1. What a person of each role can do now, in a few lines.
2. How the first sign-in works: the administrator of KentOS enters a name and a password during the installation, and the application asks for a new one.
3. Which personal data it stores, and what the institution must decide about them.
4. What you left out, in the order in which you would build it.
