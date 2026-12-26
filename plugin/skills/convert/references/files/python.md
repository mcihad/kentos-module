# Templates: Python

Write these files into the root of the repository, and adapt every place with "Adapt".

## `Dockerfile`

```dockerfile
# Adapt: the folder of the application, here app, and its start command in CMD.
# The last image contains Python 3.13, so the packages are installed with the same version.
FROM python:3.13-slim-trixie AS build
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir --target=/packages -r requirements.txt
COPY app ./app
# Nothing can be written while the application runs, so it is compiled now.
RUN python -m compileall -q app

FROM gcr.io/distroless/python3-debian13:nonroot
WORKDIR /app
ENV PYTHONPATH=/packages PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY --from=build /packages /packages
COPY --from=build /app/app ./app
# This image starts python by itself, so only the arguments of python stand here.
CMD ["-m", "uvicorn", "app.main:app", "--host=0.0.0.0", "--port=8080"]
```

## `.dockerignore`

```text
# Adapt: add every folder with data of this computer, such as uploads, logs, and databases in a file.
**/__pycache__
**/.venv
**/.git
**/.env*
Dockerfile
kentos.*
```

## `kentos.module.json`

```json
{
  "$schema": "https://raw.githubusercontent.com/mcihad/kentos-module/main/schemas/kentos.module.v1.json",
  "manifestVersion": 1,
  "id": "ornek-uygulama",
  "name": "Örnek Uygulama",
  "description": "Uygulamanın ne işe yaradığını bir iki cümleyle anlatır.",
  "category": "application",
  "icon": "icon.svg",
  "version": "1.0.0",
  "repository": "https://github.com/example/ornek-uygulama",
  "image": "ghcr.io/example/ornek-uygulama:${version}",
  "requires": {
    "database": { "kind": "postgresql", "minVersion": "16", "title": "Veritabanı" }
  },
  "env": {
    "DATABASE_URL": { "value": "${requires.database.uri}" },
    "PUBLIC_URL": { "value": "${addresses.main.url}" }
  },
  "processes": {
    "web": {
      "title": "Web uygulaması",
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/healthz" } },
      "resources": { "memoryMb": 256, "cpus": 0.5 },
      "temporary": ["/tmp"]
    }
  },
  "tasks": {
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["-m", "app.migrate"], "when": "beforeStart" }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http" }
  }
}
```
