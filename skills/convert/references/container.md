# What KentOS does with a container

All of this is fixed. A module gets an exception only for what stands under [privileges](manifest.md#privileges), and an administrator must accept each one before the installation.

## The checklist

Go through the code with this list. Each line is something that stopped or broke a real application.

| Subject | What KentOS does | What the application must do |
| --- | --- | --- |
| User | Starts the process with the user of the image, or with `user` of the process. It is never root. | Need no rights of root. Its files in the image must be readable for everybody. |
| Files | All files of the image are read-only. | Write only into a [volume](manifest.md#volumes) or a folder in `temporary`. This is also true for caches, PID files, sockets, sessions, uploads, and compiled templates. |
| Temporary folders | They lie in memory and count against the memory limit. Each one holds at most half of this limit, and is empty after every start. | Name each one, also `/tmp`, in `temporary`. Put large temporary files into a volume with the backup `none`. |
| Programs in temporary folders | Nothing there can be started or loaded (`noexec`). | Do not unpack or compile programs and libraries while the application runs. Do it while the image is built. |
| Shell | The image contains no shell, no package manager, and no tools. | Start other programs with a list of arguments, never through a shell, and [bring them along](additions.md#programs). |
| Process 1 | The program is process 1 of its container, and nothing stands before it. | Handle SIGTERM. The kernel ignores a signal without a handler for process 1. |
| Stop | Sends SIGTERM, waits 30 seconds or `stopSeconds`, and then kills. | End the running requests and jobs, close the connections, and end. |
| Memory | A fixed limit without swap. A process that needs more is killed and started again. | Know the limit. The templates set the heap of Node.js and Java to 70% of it. |
| Processor | A share of the processors, also less than one. | Do not derive the number of workers from the processors of the machine, which many libraries read. Set it. |
| Processes and threads | At most 512 for each container, or `resources.processes`. | |
| Network | Each installation has a network of its own that leads nowhere else: not to the internet, not to the network of the institution. | Reach only the hosts of `requires`, `access`, and the own processes, with the addresses from the environment. |
| Way in | Only an address of the manifest leads to a port, from outside the container. | Listen on `0.0.0.0`, not on `127.0.0.1` or `localhost`. Use a port above 1024, such as 8080. |
| Health | Asks the health address or the port every 10 seconds, from outside. | See [health](#health). |
| Several copies | Two copies run at least for a moment during every update. | See [copies and updates](#copies-and-updates). |
| Log | Keeps the last 50 MB of the standard output and error. | Write no log files. Never write a password, a token, or personal data into the log. |
| Time | UTC, unless `TZ` is set in `env`. | Store UTC. Show the time of `Europe/Istanbul`. |

## Settings

- Every variable of the manifest exists in the container. One without a value is an empty text, such as the host of a mail server that nobody connected. The application treats an empty text like a missing variable: this function is off, or a neutral default applies.
- So the code contains no default that belongs to one institution. Otherwise, a module without a mail server would write to the one of somebody else.
- What a developer needs on the own computer moves into a file that is read only there, such as `.env`, `appsettings.Development.json`, or `application-local.yml`. `.gitignore` and `.dockerignore` name this file. If the application reads none yet, take the simplest way of its language, such as `node --env-file-if-exists=.env`. A value from the environment always goes first.
- An [old server](publish.md#an-application-that-is-already-in-use) that goes on with the changed code needs these variables too. Name them in the report.

## Health

- KentOS sends `GET` to the path, with the host `localhost:<port>` and the user agent `kentos-health`. A status from 200 to 399 within 5 seconds is good. It does not follow a redirect.
- The address must answer without a sign-in, and for the host `localhost`. A list of allowed hosts, such as `ALLOWED_HOSTS` of Django, must contain `localhost`.
- It says whether this process can serve requests. It does not check the database: if the database is away for a minute, a new copy of the application helps nobody.
- An update waits until the new copy is healthy. After `startSeconds` (60 without a number), it counts as failed, and the old copy stays.
- KentOS starts a process again only when it ended, not when it is unhealthy. So a program that cannot continue must end with a code other than 0 instead of hanging.
- A process without a port, such as a worker, needs no health check.

## Copies and updates

An update does this, in this order:

1. The tasks with `beforeStart` run once, **while the old version still works** with the same database.
2. The copies are replaced one after the other. The new copy starts **before the old one stops**. Only a process with a volume stops first.
3. If a new copy does not become healthy, the old ones stay. The database keeps the changes of the task.

So:

- A migration must not break the old version. Add columns and tables first, and remove or rename something only in a later version.
- A migration must bear a second run, because an interrupted installation is repeated. The tools of the usual frameworks do.
- A process may run twice for a moment. A scheduler therefore takes a lock in the database, or its jobs may run twice without harm.
- State in memory, such as sessions, belongs into the database or into Redis, because every update replaces the process.
- Without `copies`, exactly one copy runs. Allow more only if nothing speaks against two copies: no files on a volume, no state in memory, no scheduler.

## Public address

- `${addresses.<name>.url}` is the address in the browser of the users, such as `http://10.0.0.5:8080` or `https://basvuru.example.org`. It is empty until an administrator opens an address, and the application must start and be healthy without it. Give it to the application in a variable, and use it for links in mails, redirects, and the callback of a sign-in service.
- The application itself always speaks plain HTTP, and KentOS promises no header such as `X-Forwarded-Proto`. So a request never shows whether the browser uses `https`. Only the public address says it.
- An own redirect to `https` leads to a port that does not exist, or into a circle. Make it a setting that is off in KentOS.
- A cookie with `Secure` never comes back over plain `http`, so nobody could sign in. Set it only if the public address starts with `https`. A library that also looks at the request, such as [`express-session`](nodejs.md#the-code), sends no cookie at all then.
- Connections come through a relay of KentOS, so the application sees the address of the relay instead of the user. Do not derive rights or limits from the address of a client.
- The relay passes each connection on as it comes, also one that a browser opens in advance and does not use. So a server that handles one connection at a time, such as [`gunicorn`](python.md#the-code) without threads, soon answers nobody.
- The application does not reach its own public address from inside. Its processes reach each other at `${processes.<name>.host}` and the port.
