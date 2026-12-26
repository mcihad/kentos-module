# Templates: Node.js

Write these files into the root of the repository, and adapt every place with "Adapt".

## `Dockerfile`

```dockerfile
# Adapt: the folders that the application needs while it runs, here dist, and its start file in CMD.
FROM node:24-trixie-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build --if-present && npm prune --omit=dev

FROM gcr.io/distroless/nodejs24-debian13:nonroot
WORKDIR /app
# The heap may take 70% of the memory that KentOS gives the process.
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size-percentage=70
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# This image starts node by itself, so only the arguments of node stand here.
CMD ["dist/server.js"]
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
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["dist/migrate.js"], "when": "beforeStart" }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http" }
  }
}
```
