# A trial of a module that uses everything

The first file is the module, and the second one the trial that the checker of KentOS wrote for it. Take over only the parts that your module has.

## `kentos.module.json`

```json
{
  "$schema": "https://raw.githubusercontent.com/mcihad/kentos-module/main/schemas/kentos.module.v1.json",
  "manifestVersion": 1,
  "id": "requests",
  "name": "Başvuru Takip",
  "description": "Başvuruları kaydeder ve birimlere dağıtır.",
  "category": "application",
  "version": "2.4.1",
  "image": "ghcr.io/example/requests:${version}",
  "requires": {
    "database": { "kind": "postgresql", "minVersion": "16", "title": "Veritabanı", "features": ["pg_trgm"] },
    "cache": { "kind": "redis", "title": "Önbellek" },
    "files": { "kind": "s3", "title": "Dosya deposu" },
    "mail": { "kind": "smtp", "title": "E-posta sunucusu", "optional": true },
    "messages": { "kind": "http", "title": "Kısa mesaj servisi", "optional": true },
    "directory": { "kind": "tcp", "title": "Dizin sunucusu" }
  },
  "access": {
    "staff": { "module": "personnel", "data": "staff", "mode": "read", "reason": "Başvuruyu alan personelin adını göstermek için." }
  },
  "internet": { "reason": "Adres doğrulama servisine bağlanır.", "hosts": ["adres.example.gov.tr:443"] },
  "env": {
    "DATABASE_URL": { "value": "${requires.database.uri}" },
    "STAFF_DATABASE_URL": { "value": "${access.staff.uri}" },
    "REDIS_URL": { "value": "${requires.cache.uri}" },
    "S3_ENDPOINT": { "value": "${requires.files.endpoint}" },
    "SMTP_HOST": { "value": "${requires.mail.host}" },
    "MESSAGES_URL": { "value": "${requires.messages.url}" },
    "DIRECTORY": { "value": "${requires.directory.host}:${requires.directory.port}" },
    "PUBLIC_URL": { "value": "${addresses.main.url}" },
    "SIGNS": { "value": "' \" \\ $HOME $${HOME} $$ # yes: \t\n- ğ" },
    "ENCRYPTION_KEY": { "generate": { "type": "hex", "bytes": 16 }, "immutable": true },
    "MAIL_FROM": { "ask": { "title": "Gönderen adresi", "type": "email" } },
    "REPLY_TO": { "ask": { "title": "Yanıt adresi", "type": "email", "optional": true } },
    "UNIT": { "ask": { "title": "Birim", "type": "text", "optional": true, "example": "Evrak" } },
    "NOTE": { "ask": { "title": "Not", "type": "text", "optional": true } },
    "MAP_URL": { "ask": { "title": "Harita sunucusu", "type": "url", "optional": true, "example": "https://harita.example.org" } }
  },
  "files": {
    "/etc/requests/app.conf": { "content": "adres = ${addresses.main.url}\nyol = $HOME\n" }
  },
  "processes": {
    "web": {
      "title": "Web uygulaması",
      "command": ["serve"],
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/healthz" } },
      "copies": { "default": 1, "max": 8 },
      "temporary": ["/tmp"],
      "resources": { "memoryMb": 512, "cpus": 1 }
    },
    "index": {
      "title": "Arama dizini",
      "command": ["index"],
      "user": "10001:10001",
      "health": { "command": ["/app/requests", "health"], "startSeconds": 120 },
      "resources": { "memoryMb": 256, "cpus": 0.5, "processes": 64 },
      "sharedMemoryMb": 128,
      "stopSeconds": 90
    }
  },
  "tasks": {
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["migrate"], "when": "beforeStart" },
    "rebuild": { "title": "Arama dizinini yeniden oluştur", "process": "index", "command": ["index", "--all"], "when": "manual" }
  },
  "volumes": {
    "index": { "title": "Arama dizini", "process": "index", "path": "/var/lib/index", "backup": "none" }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http", "defaultSubdomain": "basvuru" }
  }
}
```

## `kentos.trial/compose.yaml`

```yaml
# Written by "trial". Change settings.json, and run the command again.
name: kentos-trial-requests
services:
  database:
    networks: [module]
    image: "docker.io/library/postgres:16"
    environment:
      POSTGRES_PASSWORD: trial
      PGDATA: "/var/lib/postgresql/trial"
    configs:
      - { source: database-account, target: "/docker-entrypoint-initdb.d/account.sql" }
    volumes: ["database:/var/lib/postgresql"]
    healthcheck:
      test: [CMD, pg_isready, "--host=127.0.0.1", "--username=postgres"]
      interval: "2s"
      timeout: "5s"
      retries: 90
  cache:
    networks: [module]
    image: "docker.io/valkey/valkey:9.2.2"
    command: [valkey-server, "--databases 256", "--user default off", "--user kentos_app on >trial/@:#?&%+;= ~* resetchannels +@read +@write +@connection +@transaction +eval +evalsha +eval_ro +evalsha_ro +script|load +script|exists -@admin -@dangerous +info +keys +flushdb +sort +sort_ro +time -move -copy -function -client +client|id +client|info +client|getname +client|setname +client|reply +subscribe +unsubscribe +psubscribe +punsubscribe +publish +ssubscribe +sunsubscribe +spublish +client|setinfo db=5 &kentos_app:* &__keyspace@5__:* &__keyevent@5__:*"]
  files:
    networks: [module]
    image: "docker.io/pgsty/silo:RELEASE.2026-12-16T00-00-00Z-distroless"
    command: [server, "/data"]
    user: "65532:65532"
    environment:
      MINIO_ROOT_USER: trial
      MINIO_ROOT_PASSWORD: trial-secret
    volumes: ["files:/data"]
    depends_on:
      bucket-files:
        condition: service_completed_successfully
  bucket-files:
    image: "docker.io/alpine/socat:1.8.1.3"
    entrypoint: [install, "-d", "-o", "65532", "-g", "65532", "/data", "/data/kentos-app"]
    network_mode: none
    volumes: ["files:/data"]
  mail:
    networks: [module]
    image: "docker.io/axllent/mailpit:v1.35.1"
  directory:
    networks: [module, outside]
    image: "docker.io/alpine/socat:1.8.1.3"
    command: ["TCP-LISTEN:8180,fork,reuseaddr", "TCP:host.docker.internal:8180"]
    extra_hosts: ["host.docker.internal:host-gateway"]
  staff:
    networks: [module]
    image: "docker.io/library/postgres:19"
    environment:
      POSTGRES_PASSWORD: trial
      PGDATA: "/var/lib/postgresql/trial"
    configs:
      - { source: staff-account, target: "/docker-entrypoint-initdb.d/account.sql" }
      - { source: staff-tables, target: "/tables.sql" }
    volumes: ["staff:/var/lib/postgresql"]
    healthcheck:
      test: [CMD, pg_isready, "--host=127.0.0.1", "--username=postgres"]
      interval: "2s"
      timeout: "5s"
      retries: 90
  door-web-8080:
    image: "docker.io/alpine/socat:1.8.1.3"
    command: ["TCP-LISTEN:8080,fork,reuseaddr", "TCP:web:8080"]
    networks: [module, outside]
    ports: ["127.0.0.1:8080:8080"]
  owner-index:
    image: "docker.io/alpine/socat:1.8.1.3"
    entrypoint: [chown, "10001:10001", "/volume"]
    network_mode: none
    volumes: ["volume-index:/volume"]
  task-migrate:
    image: kentos-trial-requests
    pull_policy: never
    command: [migrate]
    environment:
      DATABASE_URL: "postgresql://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@database:5432/kentos_app?sslmode=disable"
      STAFF_DATABASE_URL: "postgresql://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@staff:5432/personnel?sslmode=disable"
      REDIS_URL: "redis://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@cache:6379/5"
      S3_ENDPOINT: "http://files:9000"
      SMTP_HOST: mail
      MESSAGES_URL: ""
      DIRECTORY: "directory:8180"
      PUBLIC_URL: "https://basvuru.example.org"
      SIGNS: "' \" \\ $$HOME $${HOME} $$$$ # yes: \t\n- ğ"
      ENCRYPTION_KEY: "00112233445566778899aabbccddeeff"
      MAIL_FROM: "bilgi@example.org"
      REPLY_TO: "bilgi@example.org"
      UNIT: Evrak
      NOTE: ""
      MAP_URL: ""
    networks: [module, outside]
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: "512m"
    memswap_limit: "512m"
    cpus: 1
    pids_limit: 512
    tmpfs: ["/tmp:rw,nosuid,nodev,noexec,mode=1777,size=268435456"]
    configs:
      - { source: file-1-4b3cc3e7, target: "/etc/requests/app.conf" }
    depends_on:
      database:
        condition: service_healthy
      cache:
        condition: service_started
      files:
        condition: service_started
      mail:
        condition: service_started
      directory:
        condition: service_started
      staff:
        condition: service_healthy
      owner-index:
        condition: service_completed_successfully
    healthcheck:
      disable: true
  task-rebuild:
    image: kentos-trial-requests
    pull_policy: never
    command: [index, "--all"]
    user: "10001:10001"
    environment:
      DATABASE_URL: "postgresql://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@database:5432/kentos_app?sslmode=disable"
      STAFF_DATABASE_URL: "postgresql://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@staff:5432/personnel?sslmode=disable"
      REDIS_URL: "redis://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@cache:6379/5"
      S3_ENDPOINT: "http://files:9000"
      SMTP_HOST: mail
      MESSAGES_URL: ""
      DIRECTORY: "directory:8180"
      PUBLIC_URL: "https://basvuru.example.org"
      SIGNS: "' \" \\ $$HOME $${HOME} $$$$ # yes: \t\n- ğ"
      ENCRYPTION_KEY: "00112233445566778899aabbccddeeff"
      MAIL_FROM: "bilgi@example.org"
      REPLY_TO: "bilgi@example.org"
      UNIT: Evrak
      NOTE: ""
      MAP_URL: ""
    networks: [module, outside]
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: "256m"
    memswap_limit: "256m"
    cpus: 0.5
    pids_limit: 64
    shm_size: "128m"
    volumes:
      - { type: volume, source: volume-index, target: "/var/lib/index", volume: { nocopy: true } }
    configs:
      - { source: file-1-4b3cc3e7, target: "/etc/requests/app.conf" }
    depends_on:
      task-migrate:
        condition: service_completed_successfully
    healthcheck:
      disable: true
    profiles: [manual]
  web:
    image: kentos-trial-requests
    pull_policy: never
    command: [serve]
    environment:
      DATABASE_URL: "postgresql://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@database:5432/kentos_app?sslmode=disable"
      STAFF_DATABASE_URL: "postgresql://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@staff:5432/personnel?sslmode=disable"
      REDIS_URL: "redis://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@cache:6379/5"
      S3_ENDPOINT: "http://files:9000"
      SMTP_HOST: mail
      MESSAGES_URL: ""
      DIRECTORY: "directory:8180"
      PUBLIC_URL: "https://basvuru.example.org"
      SIGNS: "' \" \\ $$HOME $${HOME} $$$$ # yes: \t\n- ğ"
      ENCRYPTION_KEY: "00112233445566778899aabbccddeeff"
      MAIL_FROM: "bilgi@example.org"
      REPLY_TO: "bilgi@example.org"
      UNIT: Evrak
      NOTE: ""
      MAP_URL: ""
    networks: [module, outside]
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: "512m"
    memswap_limit: "512m"
    cpus: 1
    pids_limit: 512
    tmpfs: ["/tmp:rw,nosuid,nodev,noexec,mode=1777,size=268435456"]
    configs:
      - { source: file-1-4b3cc3e7, target: "/etc/requests/app.conf" }
    depends_on:
      task-migrate:
        condition: service_completed_successfully
    stop_grace_period: "30s"
    healthcheck:
      disable: true
    scale: 2
  index:
    image: kentos-trial-requests
    pull_policy: never
    command: [index]
    user: "10001:10001"
    environment:
      DATABASE_URL: "postgresql://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@database:5432/kentos_app?sslmode=disable"
      STAFF_DATABASE_URL: "postgresql://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@staff:5432/personnel?sslmode=disable"
      REDIS_URL: "redis://kentos_app:trial%2F%40%3A%23%3F%26%25%2B%3B%3D@cache:6379/5"
      S3_ENDPOINT: "http://files:9000"
      SMTP_HOST: mail
      MESSAGES_URL: ""
      DIRECTORY: "directory:8180"
      PUBLIC_URL: "https://basvuru.example.org"
      SIGNS: "' \" \\ $$HOME $${HOME} $$$$ # yes: \t\n- ğ"
      ENCRYPTION_KEY: "00112233445566778899aabbccddeeff"
      MAIL_FROM: "bilgi@example.org"
      REPLY_TO: "bilgi@example.org"
      UNIT: Evrak
      NOTE: ""
      MAP_URL: ""
    networks: [module, outside]
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    mem_limit: "256m"
    memswap_limit: "256m"
    cpus: 0.5
    pids_limit: 64
    shm_size: "128m"
    volumes:
      - { type: volume, source: volume-index, target: "/var/lib/index", volume: { nocopy: true } }
    configs:
      - { source: file-1-4b3cc3e7, target: "/etc/requests/app.conf" }
    depends_on:
      task-migrate:
        condition: service_completed_successfully
    stop_grace_period: "90s"
    healthcheck:
      test: [CMD, "/app/requests", health]
      interval: "10s"
      timeout: "10s"
      start_period: "120s"
  door-mail-8025:
    image: "docker.io/alpine/socat:1.8.1.3"
    command: ["TCP-LISTEN:8025,fork,reuseaddr", "TCP:mail:8025"]
    networks: [module, outside]
    ports: ["127.0.0.1:8081:8025"]
configs:
  database-account:
    content: "CREATE ROLE kentos_app LOGIN NOCREATEDB NOCREATEROLE NOSUPERUSER NOREPLICATION NOBYPASSRLS PASSWORD 'trial/@:#?&%+;=';\nCREATE DATABASE kentos_app OWNER kentos_app TEMPLATE template0 ENCODING 'UTF8';\nREVOKE ALL ON DATABASE kentos_app FROM PUBLIC;\n\\connect kentos_app\nREVOKE ALL ON SCHEMA public FROM PUBLIC;\nGRANT ALL ON SCHEMA public TO kentos_app;\nCREATE EXTENSION IF NOT EXISTS \"pg_trgm\" WITH SCHEMA public CASCADE;\n"
  staff-account:
    content: "CREATE ROLE kentos_app LOGIN NOCREATEDB NOCREATEROLE NOSUPERUSER NOREPLICATION NOBYPASSRLS PASSWORD 'trial/@:#?&%+;=';\nCREATE DATABASE personnel OWNER postgres TEMPLATE template0 ENCODING 'UTF8';\nREVOKE ALL ON DATABASE personnel FROM PUBLIC;\n\\connect personnel\n\\i /tables.sql\nREVOKE EXECUTE ON FUNCTION lo_creat(integer), lo_create(oid), lo_from_bytea(oid, bytea) FROM PUBLIC;\nGRANT CONNECT ON DATABASE :\"DBNAME\" TO kentos_app;\nSELECT format('GRANT USAGE ON SCHEMA %1$$I TO kentos_app; GRANT SELECT ON ALL TABLES IN SCHEMA %1$$I TO kentos_app;', nspname)\n  FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' \\gexec\n"
  staff-tables:
    file: "./staff.sql"
  file-1-4b3cc3e7:
    file: "./file-1"
networks:
  module:
    internal: true
  outside: {}
volumes:
  database: {}
  files: {}
  staff: {}
  volume-index: {}
```
