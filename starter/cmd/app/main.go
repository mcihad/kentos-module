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
