# The starter: program and image

Write the packages of the other pages first. Then `go mod tidy` completes `go.mod` and writes `go.sum`.

## `go.mod`

```text
module github.com/example/talep-takip

go 1.27

require (
	github.com/jackc/pgx/v5 v5.13.0
	github.com/minio/minio-go/v7 v7.4.1
	golang.org/x/crypto v0.62.0
)
```

## `cmd/app/main.go`

```go
// The program has two commands: "migrate" prepares the database, and "serve" answers the browsers.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/example/talep-takip/internal/store"
	"github.com/example/talep-takip/internal/web"
)

// KentOS sends SIGTERM, waits 30 seconds, and then ends the program by force. The running requests end before that.
const endLimit = 20 * time.Second

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("The program ended with an error", "error", err)
		os.Exit(1)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	settings, err := readSettings(os.Getenv)
	if err != nil {
		return err
	}
	// It connects when somebody needs the database. So the program starts, also while the database is away for a moment.
	pool, err := pgxpool.New(ctx, settings.databaseURL)
	if err != nil {
		return fmt.Errorf("read DATABASE_URL: %w", err)
	}
	defer pool.Close()
	data := store.New(pool)
	switch command := strings.Join(os.Args[1:], " "); command {
	case "migrate":
		return data.Migrate(ctx, settings.adminLogin, settings.adminPassword)
	case "serve":
		return serve(ctx, ":"+settings.port, web.New(data, settings.publicURL))
	default:
		return fmt.Errorf("the command %q is unknown, use migrate or serve", command)
	}
}

func serve(ctx context.Context, address string, handler http.Handler) error {
	server := &http.Server{
		Addr: address, Handler: handler,
		ReadHeaderTimeout: 10 * time.Second, ReadTimeout: time.Minute, WriteTimeout: time.Minute, IdleTimeout: 2 * time.Minute,
	}
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	slog.Info("The server listens", "address", server.Addr)
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	ending, cancel := context.WithTimeout(context.WithoutCancel(ctx), endLimit)
	defer cancel()
	return server.Shutdown(ending)
}
```

## `cmd/app/settings.go`

```go
package main

import (
	"cmp"
	"errors"
)

// settings come from the environment. kentos.module.json names the same variables.
type settings struct {
	databaseURL string
	// port is another one only on the computer of a developer.
	port string
	// publicURL is the address in the browsers of the users. It is empty until an administrator of KentOS opens one.
	publicURL string
	// The first user of the application. Only "migrate" needs them.
	adminLogin, adminPassword string
}

// readSettings treats an empty text like a missing variable, because KentOS gives an empty text to a variable without a value.
func readSettings(get func(string) string) (settings, error) {
	read := settings{
		databaseURL: get("DATABASE_URL"), port: cmp.Or(get("PORT"), "8080"), publicURL: get("PUBLIC_URL"),
		adminLogin: get("ADMIN_LOGIN"), adminPassword: get("ADMIN_PASSWORD"),
	}
	if read.databaseURL == "" {
		return read, errors.New("the variable DATABASE_URL is missing")
	}
	return read, nil
}
```

## `cmd/app/settings_test.go`

```go
package main

import "testing"

func TestReadSettings(t *testing.T) {
	values := map[string]string{"DATABASE_URL": "postgres://localhost/app", "PUBLIC_URL": ""}
	read, err := readSettings(func(name string) string { return values[name] })
	if err != nil || read.databaseURL != values["DATABASE_URL"] || read.publicURL != "" || read.port != "8080" {
		t.Errorf("the settings are %+v, %v", read, err)
	}
	values["DATABASE_URL"] = ""
	if _, err := readSettings(func(name string) string { return values[name] }); err == nil {
		t.Error("an empty address of the database is no error")
	}
}
```

## `Dockerfile`

```dockerfile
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
**/.git
**/.env*
**/*_test.go
Dockerfile
kentos.*
```

## `.gitignore`

```text
.env*
/app
```

## `kentos.module.json`

```json
{
  "$schema": "https://raw.githubusercontent.com/mcihad/kentos-module/main/schemas/kentos.module.v1.json",
  "manifestVersion": 1,
  "id": "talep-takip",
  "name": "Talep Takip",
  "description": "Çalışanların taleplerini kaydeder ve durumlarını gösterir.",
  "category": "application",
  "icon": "icon.svg",
  "version": "1.0.0",
  "repository": "https://github.com/example/talep-takip",
  "image": "ghcr.io/example/talep-takip:${version}",
  "requires": {
    "database": { "kind": "postgresql", "minVersion": "16", "title": "Veritabanı", "description": "Kullanıcılar ve talepler burada durur." }
  },
  "env": {
    "DATABASE_URL": { "value": "${requires.database.uri}" },
    "PUBLIC_URL": { "value": "${addresses.main.url}" },
    "TZ": { "value": "Europe/Istanbul" },
    "GOMEMLIMIT": { "value": "115MiB" },
    "ADMIN_LOGIN": {
      "ask": {
        "title": "İlk yöneticinin kullanıcı adı",
        "description": "Uygulamada henüz yönetici yoksa bu adla eklenir. Küçük İngilizce harf, rakam, nokta, tire ve alt çizgi içerir.",
        "type": "text",
        "pattern": "[a-z0-9][a-z0-9._-]{1,49}",
        "example": "ayse.yilmaz"
      }
    },
    "ADMIN_PASSWORD": {
      "ask": {
        "title": "İlk yöneticinin parolası",
        "description": "En az 12 karakter. Yönetici ilk oturumda kendi parolasını seçer. Sonradan burada değiştirmek uygulamadaki parolayı değiştirmez.",
        "type": "secret",
        "pattern": ".{12,200}"
      }
    }
  },
  "processes": {
    "web": {
      "title": "Web uygulaması",
      "command": ["serve"],
      "ports": { "http": { "port": 8080, "protocol": "http" } },
      "health": { "http": { "port": "http", "path": "/healthz" } },
      "copies": { "default": 1, "max": 4 },
      "resources": { "memoryMb": 128, "cpus": 0.5 }
    }
  },
  "tasks": {
    "migrate": { "title": "Veritabanını hazırla", "process": "web", "command": ["migrate"], "when": "beforeStart" }
  },
  "addresses": {
    "main": { "title": "Uygulama adresi", "process": "web", "port": "http", "defaultSubdomain": "talep" }
  }
}
```

## `icon.svg`

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <rect x="4" y="4" width="40" height="40" rx="9" fill="#1f5fae"/>
  <path d="M15 13h18v23l-4.5-3-4.5 3-4.5-3-4.5 3zM19.5 19h9M19.5 24.5h9" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```
