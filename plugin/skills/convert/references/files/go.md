# Templates: Go

Write these files into the root of the repository, and adapt every place with "Adapt".

## `Dockerfile`

```dockerfile
# Adapt: the folder of the main package, here ./cmd/app.
FROM --platform=$BUILDPLATFORM golang:1.27-trixie AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG TARGETOS TARGETARCH
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/app ./cmd/app

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/app /app/app
ENTRYPOINT ["/app/app"]
```

## `.dockerignore`

```text
# Adapt: add every folder with data of this computer, such as uploads, logs, and databases in a file.
**/.git
**/.env*
**/*_test.go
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
      "command": ["serve"],
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/healthz" } },
      "resources": { "memoryMb": 128, "cpus": 0.5 }
    }
  },
  "tasks": {
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["migrate"], "when": "beforeStart" }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http" }
  }
}
```
