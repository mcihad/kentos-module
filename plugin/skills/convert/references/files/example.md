# A larger module

It uses a database, mail, the data of another module, and a public address.

## `kentos.module.json`

```json
{
  "$schema": "https://raw.githubusercontent.com/mcihad/kentos-module/main/schemas/kentos.module.v1.json",
  "manifestVersion": 1,
  "id": "requests",
  "name": "Başvuru Takip",
  "description": "Başvuruları kaydeder ve birimlere dağıtır.",
  "category": "application",
  "icon": "icon.svg",
  "version": "2.4.1",
  "repository": "https://github.com/example/requests",
  "image": "ghcr.io/example/requests:${version}",
  "requires": {
    "database": { "kind": "postgresql", "minVersion": "16", "title": "Veritabanı", "features": ["pg_trgm"] },
    "mail": { "kind": "smtp", "title": "E-posta sunucusu", "optional": true }
  },
  "access": {
    "staff": { "module": "personnel", "data": "staff", "mode": "read", "reason": "Başvuruyu alan personelin adını göstermek için." }
  },
  "internet": { "reason": "Adres doğrulama servisine bağlanır.", "hosts": ["adres.example.gov.tr:443"] },
  "env": {
    "DATABASE_URL": { "value": "${requires.database.uri}" },
    "STAFF_DATABASE_URL": { "value": "${access.staff.uri}" },
    "SMTP_HOST": { "value": "${requires.mail.host}" },
    "ENCRYPTION_KEY": { "generate": { "type": "base64", "bytes": 32 }, "immutable": true },
    "MAIL_FROM": { "ask": { "title": "Gönderen adresi", "type": "email" } }
  },
  "processes": {
    "web": {
      "title": "Web uygulaması",
      "command": ["/app/requests", "serve"],
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/healthz" } },
      "copies": { "default": 1, "max": 8 },
      "resources": { "memoryMb": 512, "cpus": 1 }
    },
    "worker": {
      "title": "Arka plan işleri",
      "command": ["/app/requests", "work"],
      "copies": { "default": 1, "max": 20 },
      "resources": { "memoryMb": 256, "cpus": 0.5 }
    }
  },
  "tasks": {
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["/app/requests", "migrate"], "when": "beforeStart" }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http", "defaultSubdomain": "basvuru" }
  }
}
```
