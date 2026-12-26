# Templates: Pages without a server

Write these files into the root of the repository, and adapt every place with "Adapt".

## `Dockerfile`

```dockerfile
# For pages that are only files, such as the result of "vite build". Adapt: the folder of the result, here dist.
FROM --platform=$BUILDPLATFORM node:24-trixie-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM ghcr.io/static-web-server/static-web-server:2.44.4 AS server

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=server /static-web-server /app/server
COPY --from=build /src/dist /app/pages
COPY server.toml /app/server.toml
# Every unknown path gives index.html, as an application with its own routes needs it. /health answers by itself.
ENV SERVER_PORT=8080 SERVER_ROOT=/app/pages SERVER_FALLBACK_PAGE=/app/pages/index.html SERVER_HEALTH=true \
    SERVER_CONFIG_FILE=/app/server.toml
ENTRYPOINT ["/app/server"]
```

## `.dockerignore`

```text
# Adapt: add every folder with data of this computer, such as uploads, logs, and databases in a file.
**/node_modules
**/dist
**/.next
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
  "env": {
    "API_URL": { "ask": { "title": "Hizmet adresi", "type": "url", "example": "https://api.example.org" } }
  },
  "files": {
    "/app/pages/config.json": { "content": "{ \"api\": \"${env.API_URL}\" }\n" }
  },
  "processes": {
    "web": {
      "title": "Web sayfaları",
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/health" } },
      "resources": { "memoryMb": 32, "cpus": 0.1 }
    }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http" }
  }
}
```

## `server.toml`

```toml
# What a browser may keep. Without these rules, it shows the old pages for a day after an update, and keeps a script
# such as sw.js for a year.
[advanced]

[[advanced.headers]]
source = "**"
headers = { Cache-Control = "no-store" }

# Adapt: the folder with the files whose names contain a hash. A browser keeps them, but asks each time whether they
# are still the same.
[[advanced.headers]]
source = "/assets/**"
headers = { Cache-Control = "no-cache" }
```
