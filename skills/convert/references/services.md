# Services: databases, caches, files, mail, and other servers

A module names a kind of service under `requires`, not a product. When it is installed, an administrator chooses an installed module or a server of the institution. KentOS then creates an account for this module and fills in the outputs.

| The application uses | In the manifest |
| --- | --- |
| PostgreSQL | [`postgresql`](#postgresql) |
| MySQL, MariaDB | [`mysql`](#mysql) |
| Redis, Valkey, and queues on them, such as BullMQ, Celery, or Hangfire | [`redis`](#redis) |
| Memcached | `memcached`, with the outputs `host` and `port` |
| Uploads and other files, S3, MinIO | [`s3`](#s3), or a [volume](manifest.md#volumes) if the application only knows folders |
| SQLite, or another database in a file | A volume, and exactly one copy |
| Mail | [`smtp`](#smtp) |
| An API in the network of the institution, or of another module | [`http`](#http) |
| LDAP, SQL Server, Oracle, MongoDB, RabbitMQ, and everything else | [`tcp`](#other-servers) |
| A public API | [`internet`](manifest.md#internet), no requirement |

- Read each address from an environment variable. Where the code has a fixed address, add the variable, and move the old address into the [file for development](container.md#settings).
- A relay leads to exactly one address and port. So a protocol whose server sends its clients on to other addresses does not work, such as Kafka, a replica set of MongoDB, Redis Cluster, or FTP.
- An external server keeps its real name inside the module, so its TLS certificate fits. If the certificate comes from an authority of the institution, see [certificates](additions.md#certificates).

## PostgreSQL

Outputs: `host`, `port`, `database`, `user`, `password`, and finished addresses:

| Output | Example, for the password `p@ss;1` | For |
| --- | --- | --- |
| `uri` | `postgresql://kentos_app:p%40ss%3B1@database:5432/kentos_app?sslmode=disable` | Go, Node.js, Python, Rust, PHP |
| `jdbcUri` | `jdbc:postgresql://database:5432/kentos_app?user=kentos_app&password=p%40ss%3B1&sslmode=disable` | Java. It contains the account, so set no user and password beside it. |
| `adoNet` | `Host=database;Port=5432;Database=kentos_app;Username=kentos_app;Password="p@ss;1";SSL Mode=Disable` | .NET |

- The account owns one new, empty database in UTF-8. It is no superuser, and creates no other database or user. So a script with `CREATE DATABASE` or `CREATE ROLE` must go.
- Name every [extension](#extensions) that a migration creates in `features`.
- SQLAlchemy wants the name of the driver at the start. Do this in the code: `url.replace("postgresql://", "postgresql+psycopg://", 1)`. Its driver `asyncpg` does not know `sslmode`; use `psycopg`, which also works with `async`.
- The institution may choose a server that wants encryption. The address then ends with `sslmode=require` or `sslmode=verify-full`, so never overwrite this part.

### Extensions

KentOS creates the extensions in `features`, and `CREATE EXTENSION IF NOT EXISTS` in a migration then changes nothing.

- **Free** are the ones that stay inside the database: `pg_trgm`, `unaccent`, `pgcrypto`, `citext`, `hstore`, `uuid-ossp`, `btree_gin`, `btree_gist`, `ltree`, `intarray`, `fuzzystrmatch`, `tablefunc`, and the others that PostgreSQL itself marks as trusted. The PostgreSQL of the KentOS catalog has them, except the languages `plperl` and `pltcl`. `postgis` and `vector` are free too, but then the institution needs a server that has them.
- **Every other one is a risk** that the administrator must accept, such as `dblink`, `postgres_fdw`, `file_fdw`, `postgis_raster`, and each one that KentOS does not know. Look for a way without it:
  - Instead of `dblink` or `postgres_fdw`, open a second connection in the code: with a requirement of its own, or with [`access`](manifest.md#data-of-other-modules) to the data of another module.
  - Leave out what only an administrator of the database needs, such as `pg_stat_statements`. A dump of an old database often contains it.

## MySQL

Outputs as for PostgreSQL:

| Output | Example |
| --- | --- |
| `uri` | `mysql://kentos_app:p%40ss%3B1@database:3306/kentos_app` |
| `jdbcUri` | `jdbc:mysql://database:3306/kentos_app?user=kentos_app&password=p%40ss%3B1&sslMode=DISABLED&allowPublicKeyRetrieval=true` |
| `adoNet` | `Server=database;Port=3306;Database=kentos_app;User ID=kentos_app;Password="p@ss;1";SslMode=Disabled;AllowPublicKeyRetrieval=true` |

- The service can be MySQL or MariaDB. If the application works with only one of them, write `"features": ["mysql"]` or `"features": ["mariadb"]`.
- The account has all rights in one database with `utf8mb4`, and none outside.

## Redis

Outputs: `host`, `port`, `database` (a number), `user`, `password`, and `uri`, such as `redis://kentos_app:p%40ss%3B1@cache:6379/3`.

- The service can be Redis or Valkey. The account works only under its own number, with a user name. An old library that knows only a password cannot sign in.
- Allowed are reading, writing, transactions, scripts with `EVAL`, streams, `INFO`, `KEYS`, and `FLUSHDB`. Forbidden are `CONFIG`, `FLUSHALL`, `MONITOR`, `CLIENT LIST`, `FUNCTION`, and every other number. The server then answers `NOPERM`.
- So use one number for everything, with a prefix for each purpose. Celery often has `/0` for its messages and `/1` for its results: give both the same address.
- A channel for messages (`PUBLISH`, `SUBSCRIBE`) must start with the name of the user and a colon, such as `${requires.cache.user}:news`. If a library has fixed names, such as Celery, or Socket.IO without a prefix, write `"features": ["pubsub"]`.
- A session store that turns on messages about expired keys with `CONFIG SET` fails at its start. Turn this off, for example with `ConfigureRedisAction.NO_OP` in Spring Session.
- StackExchange.Redis for .NET knows no `uri`. Fill `ConfigurationOptions` in the code with the single outputs.

## S3

Outputs: `endpoint` such as `http://files:9000`, `region`, `bucket`, `accessKey`, `secretKey`.

- **The bucket stands in the path, not in the name of the host.** Without this setting, a client looks for `kentos-app.files` and finds nothing:

  | Library | Setting |
  | --- | --- |
  | JavaScript, version 3 | `forcePathStyle: true` |
  | boto3 | `Config(s3={"addressing_style": "path"})` |
  | Go, version 2 | `options.UsePathStyle = true` |
  | Java, version 2 | `forcePathStyle(true)` |
  | .NET | `ForcePathStyle = true` |
  | Rust | `force_path_style(true)` |

- The bucket exists already, and the key works only there. Remove the code that creates a bucket or makes it public.
- A browser cannot reach `http://files:9000`. A signed address for the browser therefore never works. The application receives and sends the files itself, as a stream, and only to people who may see them. There is an example for [Django](python.md#files-of-the-users).

## SMTP

Outputs: `host`, `port`, `user`, `password`, `encryption` (`none`, `starttls`, or `tls`), and `uri`, such as `smtp://bilgi%40example.org:p%40ss%3B1@mail.example.org:587`.

- It is always a server of the institution. Many of them need no account, so `user` and `password` can be empty. Then the application must not try to sign in.
- Read `encryption` too. Many applications have a fixed one, and `uri` does not say that `starttls` is required. Nodemailer, `smtplib`, and Go were tried, the others come from their documentation:

  | Library | `tls` | `starttls` | `none` |
  | --- | --- | --- | --- |
  | Nodemailer | `secure: true` | `requireTLS: true` | `ignoreTLS: true` |
  | Python, `smtplib` | `SMTP_SSL(..., context=c)` | `starttls(context=c)` | `SMTP(...)` |
  | Django | `EMAIL_USE_SSL` | `EMAIL_USE_TLS` | Neither |
  | Go, `net/smtp` | `tls.Dial`, then `smtp.NewClient` | `client.StartTLS(...)` | `smtp.NewClient` alone |
  | Spring | `spring.mail.ssl.enabled` | `mail.smtp.starttls.enable` and `mail.smtp.starttls.required` below `spring.mail.properties` | Neither |
  | .NET, MailKit | `SecureSocketOptions.SslOnConnect` | `SecureSocketOptions.StartTls` | `SecureSocketOptions.None` |
  | Rust, `lettre` | `from_url` with `uri` | `uri` and `?tls=required`, otherwise even the password goes out unencrypted | `uri` |

- In Python, `c` is `ssl.create_default_context()`. Without it, `smtplib` accepts every certificate.
- Ask for the address of the sender (`MAIL_FROM`), because a server accepts only its own ones.
- Make the requirement optional if the application works without mail. The question for the sender is then optional too. If a server is connected and the sender is empty, end the program at its start with a message that says so. Otherwise, nobody notices that no mail goes out.

## HTTP

Outputs: `url`, such as `http://api:8080` or `https://api.example.org`, and `token`, which may be empty.

- `"module": "personnel"` accepts only the service of this module. Then `minVersion` is possible too.
- Without `module`, an administrator can also enter an API of the institution, with its token.

## Other servers

Kinds that KentOS does not know yet are `tcp`, with the outputs `host` and `port`. The administrator creates the database and the account there by hand, so ask for them:

```json
{
  "requires": {
    "directory": { "kind": "tcp", "title": "Dizin sunucusu", "description": "Kullanıcılar kurumdaki hesaplarıyla oturum açar (LDAP)." }
  },
  "env": {
    "LDAP_HOST": { "value": "${requires.directory.host}" },
    "LDAP_PORT": { "value": "${requires.directory.port}" },
    "LDAP_USER": { "ask": { "title": "Dizinde arama yapan hesap", "type": "text", "example": "cn=okuyucu,dc=example,dc=org" } },
    "LDAP_PASSWORD": { "ask": { "title": "Bu hesabın parolası", "type": "secret" } }
  }
}
```

Never use `internet` for a server of the institution: this way out reaches only public addresses.
