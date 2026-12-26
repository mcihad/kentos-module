# Templates: Next.js

Write these files into the root of the repository, and adapt every place with "Adapt".

## `Dockerfile`

```dockerfile
# For Next.js with output: "standalone" in next.config. Adapt: remove the lines of Prisma and of public if the
# application has none.
FROM node:24-trixie-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
# Prisma: the task that prepares the database needs its command line, which the server does not contain.
RUN npm install --no-save --prefix /migrate "prisma@$(node -p 'require("prisma/package.json").version')"

FROM gcr.io/distroless/nodejs24-debian13:nonroot
WORKDIR /app
# The heap may take 70% of the memory that KentOS gives the process. Without HOSTNAME, Next.js would listen only on
# the name of the container, because Docker sets this variable.
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size-percentage=70 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Prisma:
COPY --from=build /migrate/node_modules /migrate/node_modules
COPY prisma.config.ts /migrate/
COPY prisma /migrate/prisma
CMD ["server.js"]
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
      "resources": { "memoryMb": 512, "cpus": 1 },
      "temporary": ["/tmp", "/app/.next/cache", "/app/.next/server/route-cache"]
    }
  },
  "tasks": {
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["/migrate/node_modules/prisma/build/index.js", "migrate", "deploy", "--config=/migrate/prisma.config.ts"], "when": "beforeStart" }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http" }
  }
}
```
