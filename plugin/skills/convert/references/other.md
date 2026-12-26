# Pages, PHP, finished images, and other languages

## Pages without a server

Template: [files](files/static.md), for everything whose build gives only files: Vite, Angular, Astro, or a static export of Next.js. A small web server in `gcr.io/distroless/static-debian13:nonroot` sends them. Tried: the image has 17 MB and needs 7 to 15 MB of memory.

- **First ask whether the application has its own server.** Then put the result of the build into the image of that server and let it send the files. There is one address, no CORS, and the pages always fit the API. This template has no proxy, so it replaces no `proxy_pass` of nginx.
- **Settings.** Code in the browser cannot read the environment of the container. Variables such as `VITE_API_URL` are written into the files while the image is built, so each institution would get the same address. Let the page load `/config.json` before it starts, and let KentOS write this file, as `files` in the template does. For development, the same file lies in `public/config.json`.
- **Addresses.** A browser reaches only the [public address](container.md#public-address) of a module, never `http://api:8080`.
- **Routes.** Every unknown path gets `index.html`, also a missing picture or script. For a site without own routes, remove `SERVER_FALLBACK_PAGE`, so an unknown path gives 404.
- **What a browser keeps.** `server.toml` lets it store no page, and ask again for the files in `/assets`. Adapt this folder: Vite uses `assets`, others use another name. Do not remove the file. The server's own rules keep `index.html` for a day and each script for a year, so users would see the old pages after an update.

## PHP

KentOS does not recommend PHP. Its official image contains a shell and hundreds of megabytes of tools, so a mistake in the application lets an attacker start programs. The administrator sees this as a risk. Say so to the developer. For a new application, take Go, Rust, or Node.js.

An existing application can still run without root and with read-only files. This was tried with PHP 8.5, Apache, and PostgreSQL:

```dockerfile
FROM php:8.5-apache-trixie
RUN apt-get update && apt-get install --yes --no-install-recommends libpq-dev && docker-php-ext-install pdo_pgsql
RUN sed -i 's/^Listen 80$/Listen 8080/' /etc/apache2/ports.conf \
 && sed -i 's/:80>/:8080>/' /etc/apache2/sites-available/000-default.conf \
 && mv "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY public /var/www/html
USER 33:33
```

```json
{
  "privileges": { "shell": "PHP'nin resmî imajı kabuk içerir." },
  "processes": {
    "web": {
      "title": "Web uygulaması",
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/health.php" } },
      "temporary": ["/tmp", "/var/run/apache2", "/var/lock/apache2"],
      "resources": { "memoryMb": 256, "cpus": 0.5 }
    }
  }
}
```

- PDO takes the outputs `host`, `port`, `database`, `user`, and `password` one by one.
- Sessions lie in `/tmp` and end with each update. Store them in the database or in Redis.
- A temporary folder is empty after each start. An application that expects folders in it, such as `storage/framework/views` of Laravel, must create them, or get another path.
- Laravel, from its settings and not tried: `DB_URL` with `${requires.database.uri}`, `LOG_CHANNEL=stderr`, `SESSION_DRIVER=database`, `CACHE_STORE=database`, and `VIEW_COMPILED_PATH=/tmp`.

## Finished images

For software that somebody else publishes as an image, the module is only the file `kentos.module.json` and an icon. Ask first whether its license allows this.

- Name its exact version and its [digest](publish.md#the-digest-of-an-image). `version` is the one of the software.
- Look into the image as in the [trial](trial.md#build-and-look-into-the-image). If it contains a shell, declare it.
- Many images start as root, change the owner of their folders, and then switch to another user. Give this user in `user` with its two numbers instead. KentOS prepares the volumes for it, so no privilege besides `shell` is needed.
- Look in its documentation for the folders that it writes. Data belongs on a volume, everything else in `temporary`.

## Other languages

- **C, C++, Zig, Swift:** a static program runs in `gcr.io/distroless/static-debian13:nonroot`, and one that needs glibc in `gcr.io/distroless/cc-debian13:nonroot`. Bring other libraries along, see [programs](additions.md#programs).
- **Bun, Deno:** both offer images without a shell, `oven/bun:<version>-distroless` and `denoland/deno:distroless-<version>`. They were not tried with KentOS. Write `user` into the process if they start as root.
- **Ruby, Elixir, Perl, R:** their usual images and start scripts need a shell. Declare `shell`, and set a `user`.
- **Programs for Windows** do not run in KentOS.
