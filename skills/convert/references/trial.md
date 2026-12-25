# Trying the module on this computer

The trial starts the finished image with the limits of KentOS and with the services that it needs. It finds almost everything that would fail later in the panel. It needs Docker with Compose, which Docker Desktop contains.

The command `trial` of [step 7](../SKILL.md#7-try-it) reads `kentos.module.json` and writes the folder `kentos.trial`. Run it again after each change of the file. Nobody edits `compose.yaml` there: if something does not work, repair the application or the manifest, never a limit.

## Build and look into the image

The command shows how to build the image, here for a module with the `id` "basvuru-takip":

```bash
docker build --tag kentos-trial-basvuru-takip .
docker image inspect kentos-trial-basvuru-takip --format 'user {{.Config.User}}, {{.Architecture}}, {{.Size}} bytes, volumes {{json .Config.Volumes}}'
container=$(docker create kentos-trial-basvuru-takip)
docker export "$container" | tar --list | grep -E '(bin|busybox)/(sh|bash|ash|dash|zsh|ksh|mksh|csh|tcsh|fish|pwsh|busybox|toybox)$'
docker rm "$container"
docker history --no-trunc --format '{{.CreatedBy}}' kentos-trial-basvuru-takip
```

- The user is not empty and not `0` or `root`.
- The search for a shell finds nothing. KentOS searches too, and stops the installation if the file does not name the privilege `shell`.
- `Volumes` is `null`. A `VOLUME` that is not in `volumes` of the manifest becomes an empty read-only folder.
- The history shows no password and no key.

## Run it

```bash
docker compose --file kentos.trial/compose.yaml up --detach
curl --fail --retry 30 --retry-delay 2 --retry-all-errors http://localhost:8080/healthz
docker compose --file kentos.trial/compose.yaml ps --all
docker compose --file kentos.trial/compose.yaml logs
```

The command `trial` also names every address that opens: the module, its health check, and a page with all mails that it sent. The answers of the administrator, such as the first password, stand in `kentos.trial/settings.json`.

Then use the application, because a page that opens says little. Do everything that writes files, starts programs, or reaches another server: sign in, upload a file, make a PDF or a picture, export a table, send a mail, let a job run. Look into the log after each one. Search for `read-only file system`, `EROFS`, `permission denied`, and `no such file`, and compare with [problems](problems.md).

If `copies` allows more than one, two copies of the process run here, and the browser reaches now one and now the other. So a session, a file, or a cache that only one of them has gets lost at once.

## Change the values

At first, everything is connected and answered, as far as the trial can invent it. Not every institution does that. Change `kentos.trial/settings.json`, run `trial` and `up --detach` again, and see whether the application still works. Try at least the first three:

| Change | What must be true |
| --- | --- |
| `"addresses": {"main": ""}` | No address was opened yet. The module starts and is healthy. |
| `"addresses": {"main": "https://basvuru.example.org"}` | The first page does not lead to `https`, and a sign-in still sends `Set-Cookie`, with `Secure`. |
| `"without": ["mail"]` | An optional service is not connected, and all of its variables are empty. Only this one function is missing. |
| `"env": {"MAIL_FROM": ""}` | The administrator forgot an optional answer that a connected service needs. The module says so when it starts, instead of failing at its first mail. |

```bash
curl --silent --output /dev/null --dump-header - http://localhost:8080/ | grep -i -E '^(http|location|set-cookie)'
```

The other fields change the trial itself:

| Field | Meaning |
| --- | --- |
| `images` | Another image for a service, such as `{"database": "docker.io/library/postgres:18"}`. Without it, the trial takes `minVersion`, so it proves that this version is enough. |
| `servers` | A real server instead of a container, with `host` and `port`, and if needed `database`, `user`, `password`, `token`, and `region`. An API or a directory of the institution always needs one, see [below](#services). |
| `image` | The image of the module. Any other name than the proposed one comes from its registry, such as an image that is published already. |
| `port` | The first port on this computer, if 8080 is taken |

## Try an update

If somebody already uses the module, a trial of the new version alone says little. Start with the former version. It fits into the folder of the trial, which never gets into Git or into an image:

```bash
git worktree add kentos.trial/former v1.0.0
```

Run `trial kentos.trial/former`, build and start it with the commands that this shows, and use it until it has data of every kind. Then take its answers along, because the new version must know the same passwords:

```bash
cp -R kentos.trial/former/kentos.trial/. kentos.trial
```

Build the new version, run `trial`, and start only the task at first:

```bash
docker compose --file kentos.trial/compose.yaml up task-migrate
```

- **Now the former version runs with the changed database.** This is so during every update of KentOS, and it stays so if the new version does not become healthy. Use it once more: everything must still work. If something fails, the migration takes away too early what the former version needs, see [copies and updates](container.md#copies-and-updates).
- Then `up --detach` replaces it. All records and files are still there, and the passwords still work.
- `trial` says which values of the former version it took out of `settings.json`. If the new version still needs one, its name has changed by mistake.

At the end, `git worktree remove --force kentos.trial/former` removes the folder.

## What to measure

```bash
for i in $(seq 30); do docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' | grep kentos-trial-basvuru-takip; done
docker inspect --format '{{.Name}} {{.State.OOMKilled}}' $(docker compose --file kentos.trial/compose.yaml ps --all --quiet)
time docker compose --file kentos.trial/compose.yaml stop web
docker compose --file kentos.trial/compose.yaml up --detach
docker compose --file kentos.trial/compose.yaml down --volumes
```

- **Memory:** let the first line run in the background **while** the application does its heaviest work, because a program that it starts, such as `pdftotext`, lives only for a moment. Give about twice of the highest number in `memoryMb`. A program that needs hardly any gets 64.
- **Too little memory:** `true` in the second line means that the kernel ended a program because of the limit. This can be one that the application started, while the container still runs. Do not use `memory.peak` of the kernel: it also counts files that Linux keeps in memory, and often shows the whole limit.
- **End:** `stop` takes a few seconds. If it takes 30, the program does not handle SIGTERM.
- **Second start:** every `up --detach` starts the tasks again. They must change nothing, and all data are still there.
- **Time of the start:** if it is more than 30 seconds, write a larger `startSeconds`.
- `down --volumes` deletes the data of the trial at the end.

## Services

Each account has the rights that it has in KentOS. The password of a database contains every sign that breaks an address which a program puts together by itself, so use the finished ones, such as `${requires.database.uri}`.

- **An API or a server of the institution** (`http`, `tcp`): an optional one is left out at first. For the others, `servers` names a program on this computer. Write a small one that answers like the real server, on the port in `settings.json`. In a container, this computer is called `host.docker.internal`. On Linux, the program must listen on the address of Docker's bridge, usually `172.17.0.1`, because containers do not reach `127.0.0.1`.
- **Data of another module** (`access`): write its tables and a few records into `kentos.trial/<name>.sql`. The account of the module reads or writes only them.
- A database prepares itself only once. After a change of `features` or of such an SQL file, remove the trial with `down --volumes`, and start again.
- `postgis` and `vector` get an image that has the extension. For both together, or for another extension, name one in `images`.

## What it does not show

- The account for `s3` may create buckets here, but in KentOS it reaches only its own one. A module that creates a bucket by itself works in the trial and fails later.
- With `internet`, the module also reaches this computer and its network here. In KentOS, it reaches only public addresses.
- The first installation in a real KentOS: there, the panel fills in the values, somebody adds the address, and other people use the browser. Say in the report that this is still to do.
