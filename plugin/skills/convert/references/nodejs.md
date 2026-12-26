# Node.js

Templates: [one](files/nodejs.md) for a server (Express, Fastify, NestJS, Hono), and [one](files/nextjs.md) for Next.js. For pages without a server of their own (Vite, Angular, a static export), use [the one for pages](other.md#pages-without-a-server).

Tried with Node.js 24 in `gcr.io/distroless/nodejs24-debian13:nonroot`: a small server with Fastify, PostgreSQL, sharp, and fonts has an image of 260 MB and needs 70 MB of memory.

## The image

- The image starts `node` by itself. So `CMD` and `command` contain only its arguments, such as `["dist/server.js"]` or `["dist/migrate.js"]`. There is no `npm`, no `npx`, and no shell: `npm start` does not work. Read the script in `package.json`, and start its file directly.
- Take the same main version of Node.js in both stages, and never `alpine` in the first one. Packages with native code (`sharp`, `bcrypt`, `better-sqlite3`, `canvas`) are installed for exactly this system.
- If such a package is compiled, `node:24-trixie-slim` has no compiler. Use `node:24-trixie` for the first stage.
- Other package managers: `RUN npm install --global pnpm@<version> && pnpm install --frozen-lockfile`, and at the end `pnpm prune --prod`. For one package of a workspace, use `pnpm --filter=<name> --prod deploy /out` and copy `/out`. A version before 12.2 also needs `--legacy`.
- Install scripts that load a browser (Puppeteer, Playwright, Cypress) load hundreds of megabytes that cannot run without a shell and many libraries. See [programs](additions.md#programs).

## The code

- **SIGTERM.** Without a handler, `node` as process 1 ignores the signal, and each stop takes 30 seconds:

  ```js
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.once(signal, async () => {
      await app.close(); // Express: server.close(...), and server.closeIdleConnections()
      await pool.end();
    });
  }
  ```

  NestJS needs `app.enableShutdownHooks()`.
- **Address.** Listen on `0.0.0.0`. Never use the variable `HOSTNAME` for it: Docker sets it to the name of the container.
- **Copies instead of a cluster.** Remove `pm2` and `node:cluster`. An administrator starts several copies of the process.
- **Memory.** Node.js derives its heap from the memory of the limit, but takes too much of a small one. The template sets `--max-old-space-size-percentage=70`. If an older Node.js does not know this option, write the number of megabytes with `--max-old-space-size`.
- **Temporary files.** `multer`, `sharp`, and many others write into `/tmp`. Name it in `temporary`.
- **Sessions.** The store of `express-session` in memory loses everybody with each update. Use the database (`connect-pg-simple`, with its `table.sql` as a migration) or Redis (`connect-redis`).
- **Secure cookies and redirects** depend on the [public address](container.md#public-address), not on `NODE_ENV`. With `secure: true`, `express-session` sends no cookie if the request does not look like `https`. Use `secure: "auto"` together with `app.set("trust proxy", 1)`.

## Next.js

- `output: "standalone"` in `next.config` is required. The folder `.next/standalone` then contains the server with only the packages that it needs.
- The server listens on the host in `HOSTNAME` and on `PORT` (3000). Docker sets `HOSTNAME`, so without the two variables of the template the health check fails, although the log says "Ready".
- Pages with `revalidate` and resized images are stored while the server runs. Name both `/app/.next/cache` and `/app/.next/server/route-cache` in `temporary`, otherwise the log fills with errors about a read-only file system.
- Variables with `NEXT_PUBLIC_` are written into the pages while the image is built. An institution cannot change them. Read such a value on the server while a page is made, and pass it on.
- A page without anything dynamic is made while the image is built, where no database exists. Mark it with `export const dynamic = "force-dynamic"`.

## Migrations

| Tool | Command of the task |
| --- | --- |
| Own script, Knex, Drizzle, Umzug | A small file that calls the migration function of the library, then closes the pool |
| TypeORM | `["node_modules/typeorm/cli.js", "migration:run", "--dataSource=dist/data-source.js"]` |
| Prisma | `["/migrate/node_modules/prisma/build/index.js", "migrate", "deploy", "--config=/migrate/prisma.config.ts"]`, see the template for Next.js |

- The command line tool of Prisma is a development package, so `npm prune` removes it. The template installs it alone into `/migrate`.
- `prisma generate` runs while the image is built, where `DATABASE_URL` does not exist. In `prisma.config.ts`, write `process.env.DATABASE_URL ?? ""` instead of `env("DATABASE_URL")`, which would stop there.
