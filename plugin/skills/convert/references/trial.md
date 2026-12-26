# Trying the module on this computer

The trial starts the finished image with the limits of KentOS and with the services that it needs. It finds almost everything that would fail later in the panel. It needs Docker with Compose, which Docker Desktop contains.

## Write the trial

1. Create the folder `kentos.trial` beside `kentos.module.json`. It contains the answers of the trial, so write a `.gitignore` with the single line `*` into it, and look whether `.dockerignore` names `kentos.*`.
2. Write `compose.yaml` in it from `kentos.module.json`, with the name `kentos-trial-<id>`. [This example](files/trial.md) shows a module that uses every part, and the trial that fits it.
3. Write it again after each change of the manifest. If something does not work, repair the application or the manifest, never a limit in this file.

### The images

A trial starts programs of others beside the module, such as a database. **Before the first start, show the developer the list of all images that Docker will load,** also those in the `Dockerfile`: the name with its version, who makes it, and what it is for. Wait for their yes. For an image that they do not want, take the one that they name, or leave this service out and say in the report what was not tried.

Four of the images in the table below come from smaller projects, and not from Docker or the maker of the service: `docker.io/pgsty/silo` (a store for S3), `docker.io/axllent/mailpit` (shows mails instead of sending them), `docker.io/pgvector/pgvector`, and `docker.io/postgis/postgis`. Name them on their own.

### The parts

**Each process** is a service with these limits, which are the ones of KentOS. The numbers come from the manifest:

| In `compose.yaml` | From |
| --- | --- |
| `image`, `pull_policy: never` | The image that you build below, `kentos-trial-<id>` |
| `command`, `entrypoint`, `user` | The fields with the same name, if they are there |
| `environment` | Every variable of `env`, also the empty ones. Replace each placeholder with the value of the trial, invent an answer for each `ask`, and generate each `generate` once. Compose reads a dollar sign itself, so write each one in a value twice. |
| `read_only: true`, `cap_drop: [ALL]`, `security_opt: ["no-new-privileges:true"]` | Always. Only the privilege `writable-files` takes the first one away, and only a right of root adds a `cap_add`. |
| `mem_limit`, `memswap_limit` | `memoryMb`, the same number in both, so there is no swap |
| `cpus`, `pids_limit`, `shm_size` | `cpus`, `processes` (512 without it), and `sharedMemoryMb` |
| `tmpfs` | Each folder in `temporary`, with `rw,nosuid,nodev,noexec,mode=1777` and half of the memory as its `size` |
| `networks` | Only `module`, which is `internal`. With `internet`, also `outside`. |
| `stop_grace_period` | `stopSeconds`, or 30 seconds |
| `healthcheck` | Only for `health` with `command`. Otherwise `disable: true`, and you ask the address yourself. |
| `scale: 2` | If `copies` allows more than one, because an administrator can start another copy at any time |

**Around the processes:**

- **Tasks** before the start are services with the same limits. Each one waits for the former one, and the processes wait for the last one (`service_completed_successfully`). A manual task gets `profiles: [manual]`.
- **Volumes** belong to root at first. A helper gives each one to the user of the process, as KentOS does. If only the image knows this user, the helper lets everybody write.
- **Doors:** the network of the module leads nowhere. A small relay, the `nc` in the official image `docker.io/library/alpine:3.25.1`, opens one port on `127.0.0.1` for each address, each health check, and the page of the mails, from 8080 on. If a port is taken, begin with another one.
- **Services** stand in the same network under their name in `requires`. Take exactly `minVersion`, because the trial then proves that this version is enough. Without one, take the version of the catalog of KentOS:

| Kind | Image | Account |
| --- | --- | --- |
| `postgresql` | `docker.io/library/postgres:19`, with the feature `vector` `docker.io/pgvector/pgvector:pg19`, with `postgis` `docker.io/postgis/postgis:19-3.7` | A role without any right on the server, which owns one database. The extensions in `features` are created before. |
| `mysql` | `docker.io/library/mysql:9.7.4` with `--skip-log-bin`, or `docker.io/library/mariadb:12.3.4` | One user with one database |
| `redis` | `docker.io/valkey/valkey:9.2.2`, or `docker.io/library/redis:8.12.2` | A user with exactly the rights in the example, in one numbered database. Redis does not know `db=5`; write `-select +select\|5` instead. |
| `memcached` | `docker.io/library/memcached:1.6.47` | None |
| `s3` | `docker.io/pgsty/silo:RELEASE.2026-12-16T00-00-00Z-distroless` | A bucket, which the helper creates as a folder |
| `smtp` | `docker.io/axllent/mailpit:v1.35.1` | None. Its page on port 8025 shows every mail that the module sent. |
| `http`, `tcp` | None, see [services](#services) | |

Take the invented password of the example for the database and for Redis. It contains every sign that breaks an address which a program puts together by itself, and an institution can have such a password too. In an address such as `uri`, it is encoded, as the example shows.

## Build and look into the image

Here for a module with the `id` "basvuru-takip":

```bash
docker build --tag kentos-trial-basvuru-takip .
docker image inspect kentos-trial-basvuru-takip --format 'user {{.Config.User}}, {{.Architecture}}, {{.Size}} bytes, volumes {{json .Config.Volumes}}'
docker create --name kentos-trial-look kentos-trial-basvuru-takip
docker export --output kentos.trial/image.tar kentos-trial-look
docker rm kentos-trial-look
tar --list --file kentos.trial/image.tar
docker history --no-trunc --format '{{.CreatedBy}}' kentos-trial-basvuru-takip
```

- The user is not empty and not `0` or `root`.
- The list of files names no shell: no `sh`, `bash`, `ash`, `dash`, `zsh`, `ksh`, `mksh`, `csh`, `tcsh`, `fish`, `pwsh`, `busybox`, or `toybox` in a folder `bin`. KentOS searches too, and stops the installation if the file does not name the privilege `shell`.
- `Volumes` is `null`. A `VOLUME` that is not in `volumes` of the manifest becomes an empty read-only folder.
- The history shows no password and no key.

## Run it

```bash
docker compose --file kentos.trial/compose.yaml up --detach
curl --fail --retry 30 --retry-delay 2 --retry-all-errors http://localhost:8080/healthz
docker compose --file kentos.trial/compose.yaml ps --all
docker compose --file kentos.trial/compose.yaml logs
```

Then use the application, because a page that opens says little. Do everything that writes files, starts programs, or reaches another server: sign in, upload a file, make a PDF or a picture, export a table, send a mail, let a job run. Look into the log after each one. Search for `read-only file system`, `EROFS`, `permission denied`, and `no such file`, and compare with [problems](problems.md).

If `copies` allows more than one, two copies of the process run here, and the browser reaches now one and now the other. So a session, a file, or a cache that only one of them has gets lost at once.

## Change the values

At first, everything is connected and answered, as far as the trial can invent it. Not every institution does that. Change the variables of every process and task in `compose.yaml`, start it again with `up --detach`, and see whether the application still works. Try at least the first three:

| Change | What must be true |
| --- | --- |
| The public address is empty. | No address was opened yet. The module starts and is healthy. |
| The public address is `https://basvuru.example.org`. | The first page does not lead to `https`, and a sign-in still sends `Set-Cookie`, with `Secure`. |
| An optional service is not connected, and all of its variables are empty. | Only this one function is missing. |
| An optional answer that a connected service needs is empty, such as the sender of the mails. | The module says so when it starts, instead of failing at its first mail. |

```bash
curl --silent --show-error --head http://localhost:8080/
```

## Try an update

If somebody already uses the module, a trial of the new version alone says little. Start with the former version. It fits into the folder of the trial, which never gets into Git or into an image:

```bash
git worktree add kentos.trial/former v1.0.0
```

Write the trial of the former version, build its image, start it, and use it until it has data of every kind. Then write the trial of the new version with the same name, so it finds the same volumes, and with **the same generated values and passwords**, because the new version must know them. Build the new image, and start only the task at first:

```bash
docker compose --file kentos.trial/compose.yaml up task-migrate
```

- **Now the former version runs with the changed database.** This is so during every update of KentOS, and it stays so if the new version does not become healthy. Use it once more: everything must still work. If something fails, the migration takes away too early what the former version needs, see [copies and updates](container.md#copies-and-updates).
- Then `up --detach` replaces it. All records and files are still there, and the passwords still work.
- Compare the names in `env` of both versions. If the new version still needs a value whose name is gone, the name has changed by mistake.

At the end, `git worktree remove --force kentos.trial/former` removes the folder.

## What to measure

```bash
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}'
docker inspect --format '{{.Name}} {{.State.OOMKilled}}' kentos-trial-basvuru-takip-web-1
docker compose --file kentos.trial/compose.yaml stop web
docker compose --file kentos.trial/compose.yaml up --detach
docker compose --file kentos.trial/compose.yaml down --volumes
docker image rm kentos-trial-basvuru-takip
```

- **Memory:** repeat the first line in the background **while** the application does its heaviest work, because a program that it starts, such as `pdftotext`, lives only for a moment. Give about twice of the highest number in `memoryMb`. A program that needs hardly any gets 64.
- **Too little memory:** `true` in the second line means that the kernel ended a program because of the limit. This can be one that the application started, while the container still runs. Do not use `memory.peak` of the kernel: it also counts files that Linux keeps in memory, and often shows the whole limit.
- **End:** `stop` takes a few seconds. If it takes 30, the program does not handle SIGTERM.
- **Second start:** every `up --detach` starts the tasks again. They must change nothing, and all data are still there.
- **Time of the start:** if it is more than 30 seconds, write a larger `startSeconds`.
- The last two lines stand at the end: they delete the containers, the data, and the image of the trial.

## Services

- **An API or a server of the institution** (`http`, `tcp`): leave an optional one out at first. For the others, the same relay leads to a program on this computer, as in the example. Write a small one that answers like the real server. In a container, this computer is called `host.docker.internal`. On Linux, the program must listen on the address of Docker's bridge, usually `172.17.0.1`, because containers do not reach `127.0.0.1`.
- **Data of another module** (`access`): write its tables and a few records into `kentos.trial/<name>.sql`, as in the example. The account of the module reads or writes only them.
- A database prepares itself only once. After a change of `features` or of such an SQL file, remove the trial with `down --volumes`, and start again.
- `postgis` and `vector` get an image that has the extension. For both together, or for another extension, look for an image that has them.

## What it does not show

- The account for `s3` may create buckets here, but in KentOS it reaches only its own one. A module that creates a bucket by itself works in the trial and fails later.
- With `internet`, the module also reaches this computer and its network here. In KentOS, it reaches only public addresses.
- The first installation in a real KentOS: there, the panel fills in the values, somebody adds the address, and other people use the browser. Say in the report that this is still to do.
