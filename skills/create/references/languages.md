# The same application in another language

The starter in Go shows what must be there. In another language, take one framework that brings most of it, and build the rest like the starter. The references of the skill `convert` say what each language needs in the image and under the limits of KentOS, and its folder `assets` has a tried `Dockerfile` for each one.

| | Rust | Node.js | Python | .NET | Java |
| --- | --- | --- | --- | --- | --- |
| Framework | Axum | Next.js, or Fastify for a small one | Django | ASP.NET Core with Razor Pages | Spring Boot |
| Pages | Askama | React on the server | Templates of Django | Razor | Thymeleaf |
| Database | SQLx | `pg`, or Drizzle | ORM of Django with `psycopg` | EF Core with Npgsql | Spring Data with Flyway |
| Migrations | `sqlx::migrate!` | A small runner as in the starter, or `drizzle-kit` | `manage.py migrate` | A command that calls `Database.Migrate()` | Flyway, in a command of its own |
| Sign-in | Like the starter, with the crate `argon2` | Like the starter, with `argon2` from `node:crypto` | Built in | ASP.NET Core Identity | Spring Security |
| Forms from other sites | Compare `Sec-Fetch-Site` and `Origin`, as Go does | The same. Actions of Next.js compare `Origin`. | Built in | Built in | Built in |

- **Take what the framework has.** Django, ASP.NET Core Identity, and Spring Security sign people in, store passwords, and protect forms. Do not replace them by the way of the starter. But look at each point of [application.md](application.md): most of them do not lock a user after wrong passwords by themselves (Django), or only if you turn it on (`lockoutOnFailure` in .NET).
- **The first administrator** always comes from the two questions, in the task before the start. No framework does this by itself, and nobody can type `createsuperuser` in a container.
- **Sessions** lie in the database, not in memory. A cookie is `Secure` only if the public address starts with `https`.
- **Copy these parts of the starter** and translate them: the first migration with `plain()`, the questions in `kentos.module.json`, the address `/healthz`, the texts of the pages, `style.css`, and the tests. The tests say best what must work: write the same ones first.
- **Jobs, mails, and files:** before you build them, read the package of the starter, `internal/jobs`, `internal/mail`, or `internal/files`. Its comments say what goes wrong otherwise. Take a well-known package of the language for S3 and SMTP, but not one for a queue in Redis.
- **Versions:** take the newest version with long support of each package, and pin it in the lock file.

Measured with small applications:

| | Image | Memory of the server |
| --- | --- | --- |
| Go, this starter | 26 MB | 2 MB, and 83 MB while 60 people sign in at the same moment |
| Rust | 15 MB | 3 MB |
| Node.js | 260 MB | 70 MB |
| Python | 200 to 330 MB | 70 MB, and 350 MB for Django while it gets many photos |
| .NET | 250 MB | 30 to 50 MB |
| Java | 340 MB | 180 MB |
