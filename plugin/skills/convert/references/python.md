# Python

Template: [files](files/python.md). Tried with Python 3.13, FastAPI, psycopg, and Pillow in `gcr.io/distroless/python3-debian13:nonroot`: the image has 200 MB with these packages, and one worker needs 70 MB of memory. A small application with Flask, SQLite on a volume, and ReportLab has 150 MB and needs 45 MB of memory. For one with Django, Celery, and S3, see [Django](#django).

## The image

- The image contains Python 3.13 and starts it by itself. So `CMD` and `command` contain only its arguments, such as `["-m", "gunicorn", ...]` or `["manage.py", "migrate", "--noinput"]`. Commands such as `uvicorn` or `celery` do not exist as programs; start them with `-m`.
- The packages must be installed with the same version, 3.13, and on Debian, never on Alpine. [Another version](#another-version-of-python) is possible.
- The template needs a complete `requirements.txt` with fixed versions. Make it from another file with `uv export --frozen --no-dev --output-file requirements.txt` or `poetry export`. A list without versions becomes one with `uv pip compile --python-version 3.13 requirements.in --output-file requirements.txt`.
- A package that is compiled needs a compiler, which `python:3.13-slim-trixie` does not have. Use `python:3.13-trixie` for the first stage. The library that it loads must then come into the last one, see [libraries](additions.md#libraries-of-the-system).
- Prefer packages that bring their library: `psycopg[binary]` or `psycopg2-binary`, not `psycopg2`.

## The code

- **Address:** `--host=0.0.0.0` or `--bind=0.0.0.0:8080`. `manage.py runserver` and `flask run` are only for development.
- **Workers:** the number of processors is the one of the whole server, so a formula such as `2 * cpu_count() + 1` starts dozens of workers. Set the number: `--workers=2`. Each one needs the full memory of the application.
- **`gunicorn`** starts with `["-m", "gunicorn", "config.wsgi", "--bind=0.0.0.0:8080", "--workers=2", "--threads=4", "--worker-tmp-dir=/dev/shm", "--no-control-socket"]`:
  - Without `--threads`, a worker serves one connection at a time. Browsers open connections in advance and send nothing, and here no `nginx` holds them back. Tried: two such connections blocked two workers for 30 seconds, also for the health check. With the threads, 30 of them delayed it by 5 seconds.
  - Its heartbeat is a file, so it belongs into `/dev/shm`. Since 25.1 it also opens a socket in the home folder, which is read-only. An older version does not know `--no-control-socket`.
- **Shell:** `subprocess.run(..., shell=True)` and `os.system` stop with `No such file or directory: '/bin/sh'`. Use a list of arguments.
- **Flask:** `app.run()` is only for development, and its `debug=True` lets every visitor run Python. Start `gunicorn` as above, with `app:app`.
- **Fonts:** ReportLab and Pillow open a font by its path, and often this path is one of Windows. Read it from the environment, and see [fonts](additions.md#fonts).
- **Home folder:** it is read-only. Set `"XDG_CACHE_HOME": { "value": "/tmp" }`. Numba has an own variable, `NUMBA_CACHE_DIR`. Models of Hugging Face are too large for the memory: put `HF_HOME` on a volume.
- **Compiling at the start** (`cffi` with `verify`, `pyximport`) finds no compiler, and could not load the result from `/tmp`. Compile while the image is built.
- `ctypes.util.find_library` finds nothing. Load a library by its file name: `ctypes.CDLL("libmagic.so.1")`.
- A program made with `PyInstaller --onefile` unpacks itself into `/tmp` and stops. `--onedir` works, but the packages alone are simpler.

## Django

Tried with Django 5.2, Celery 5.7, PostgreSQL, Redis, S3, and mail. The image has 330 MB. The web application, started as above, needed 350 MB while many photos were uploaded at once, so give it 512 MB. A worker with two processes needed 180 MB, and `beat` 80 MB.

- **Settings:** `SECRET_KEY` comes from `generate`. `ALLOWED_HOSTS` contains `localhost` for the health check and `${addresses.main.host}`, and `CSRF_TRUSTED_ORIGINS` contains `${addresses.main.url}`. These two placeholders are empty until an address is open, and an empty entry in `CSRF_TRUSTED_ORIGINS` stops `migrate`. So leave out empty entries.
- `SECURE_SSL_REDIRECT`, `SESSION_COOKIE_SECURE`, and `CSRF_COOKIE_SECURE` depend on the [public address](container.md#public-address).
- `DATABASE_URL` needs `dj-database-url`. Without it, give the single outputs to `DATABASES`.
- **Static files:** run `collectstatic` in the first stage, and let WhiteNoise send the result. This command reads the settings, so give each required variable any text for this one step: `RUN SECRET_KEY=build PYTHONPATH=/packages python manage.py collectstatic --noinput`.

### The first administrator

Nobody can type `createsuperuser` in KentOS, and with `--noinput` it fails the second time. So write a command such as `management/commands/prepare.py` for the [task](manifest.md#tasks) before the start:

```python
import os

from django.contrib.auth import get_user_model
from django.core.management import BaseCommand, call_command


class Command(BaseCommand):
    help = "Migrates the database, and adds the first administrator if there is none."

    def handle(self, *args, **options):
        call_command("migrate", interactive=False)
        users = get_user_model().objects
        if not users.filter(is_superuser=True).exists():
            users.create_superuser(os.environ["ADMIN_USERNAME"], password=os.environ["ADMIN_PASSWORD"])
```

### Files of the users

`MEDIA_ROOT` belongs into S3 with `django-storages`, or on a volume. Django itself sends these files only with `DEBUG`, and the `nginx` that did it before is missing here. So a view sends them, only to people who are signed in, and only from folders that all of them may see. For S3:

```python
import mimetypes
import posixpath

from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.core.files.storage import default_storage
from django.http import Http404, StreamingHttpResponse
from django.utils.encoding import filepath_to_uri
from storages.backends.s3 import S3Storage


class Files(S3Storage):
    """No browser reaches S3, so every address leads to the view below."""

    def url(self, name, *args, **kwargs):
        return settings.MEDIA_URL + filepath_to_uri(name)


@login_required
def media(request, path):
    path = posixpath.normpath(path)
    if not path.startswith("photos/"):
        raise Http404
    s3 = default_storage.connection.meta.client  # Each thread has its own.
    try:
        file = s3.get_object(Bucket=default_storage.bucket_name, Key=path)
    except s3.exceptions.NoSuchKey:
        raise Http404
    kind = mimetypes.guess_type(path)[0] or "application/octet-stream"
    # An uploaded page would otherwise run with the sign-in of whoever opens it.
    shown = kind in ("image/jpeg", "image/png", "image/webp", "application/pdf")
    headers = {"Content-Length": file["ContentLength"], "Content-Disposition": "inline" if shown else "attachment"}
    return StreamingHttpResponse(file["Body"].iter_chunks(65536), content_type=kind, headers=headers)
```

- The storage gets `endpoint_url`, `region_name`, `bucket_name`, `access_key`, `secret_key`, and `"addressing_style": "path"` in the `OPTIONS` of `STORAGES["default"]`.
- `default_storage.open()` loads the whole file into the memory: a file with 120 MB needed 156 MB. The view above needed 23 MB.
- Each thread keeps a connection of its own to S3, which needs 17 MB. So do not take more threads than necessary.
- An upload above 2.5 MB lies in `/tmp` until it is stored, and counts against the memory too.

## Celery

- The worker is a process: `["-m", "celery", "--app=project", "worker", "--concurrency=2"]`. Set `--concurrency`, which otherwise is the number of processors of the server.
- After SIGTERM it finishes the running jobs. Give it enough `stopSeconds` for the longest one, at most 600, because a job that is killed is lost.
- `beat` is a process of its own with exactly one copy: `["-m", "celery", "--app=project", "beat", "--schedule=/tmp/schedule", "--pidfile="]`.
- Its messages use channels with fixed names, so the requirement of the kind `redis` needs `"features": ["pubsub"]`. Otherwise the worker ends with `No permissions to access a channel`. Broker, results, and the cache of Django use the same number.
- The worker and the web application have no common folder, because a volume belongs to one process. A report that the worker writes for the page goes through S3 or the database.

## Another version of Python

This was tried with Python 3.14. The first stage gets a Python that needs nothing from the system:

```dockerfile
FROM debian:trixie-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_PYTHON_INSTALL_DIR=/python UV_PYTHON_BIN_DIR=/python/bin UV_LINK_MODE=copy
RUN uv python install 3.14
COPY requirements.txt ./
RUN uv pip install --python 3.14 --target /packages --compile-bytecode -r requirements.txt
COPY app ./app
RUN /python/bin/python3.14 -m compileall -q app

FROM gcr.io/distroless/cc-debian13:nonroot
WORKDIR /app
ENV PYTHONPATH=/packages PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY --from=build /python /python
COPY --from=build /packages /packages
COPY --from=build /app/app ./app
ENTRYPOINT ["/python/bin/python3.14"]
CMD ["-m", "uvicorn", "app.main:app", "--host=0.0.0.0", "--port=8080"]
```
