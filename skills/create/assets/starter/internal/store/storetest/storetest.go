// Package storetest gives every test an empty database of its own.
package storetest

import (
	"context"
	"crypto/rand"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/example/talep-takip/internal/store"
)

// Login and Password belong to the first administrator, who must change the password.
const (
	Login    = "yonetici"
	Password = "ilk parola 123"
)

// Open returns a prepared store. The variable TEST_DATABASE_URL names a server of PostgreSQL whose user may create databases.
func Open(t *testing.T) (*store.Store, *pgxpool.Pool) {
	t.Helper()
	address := os.Getenv("TEST_DATABASE_URL")
	if address == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("TEST_DATABASE_URL is missing")
		}
		t.Skip("TEST_DATABASE_URL is missing, so nothing tests the database")
	}
	ctx := t.Context()
	server, err := pgx.Connect(ctx, address)
	if err != nil {
		t.Fatal(err)
	}
	name := "test_" + strings.ToLower(rand.Text())
	if _, err := server.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal(err)
	}
	config, err := pgxpool.ParseConfig(address)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.Database = name
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		// The context of the test has ended already.
		ctx := context.WithoutCancel(ctx)
		if _, err := server.Exec(ctx, "DROP DATABASE "+name); err != nil {
			t.Error(err)
		}
		_ = server.Close(ctx)
	})
	data := store.New(pool)
	if err := data.Migrate(ctx, Login, Password); err != nil {
		t.Fatal(err)
	}
	return data, pool
}
