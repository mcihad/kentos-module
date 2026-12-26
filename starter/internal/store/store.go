// Package store keeps the data in PostgreSQL. All SQL stands here, together with the rules that hold for every page, such
// as who may see a record.
package store

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"path"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	// ErrNotFound also stands for a record that exists, but that this user may not see.
	ErrNotFound = errors.New("the record does not exist")
	// ErrChanged means that somebody else changed the record after the user opened it.
	ErrChanged = errors.New("somebody else changed the record")
	// ErrTaken means that another user has this name.
	ErrTaken = errors.New("the name is taken")
	// ErrWrongPassword also stands for an unknown name and for a closed or locked user, so nobody learns which users exist.
	ErrWrongPassword = errors.New("the name or the password is wrong")
	// ErrOwnUser means that administrators tried to lock themselves out.
	ErrOwnUser = errors.New("administrators cannot close themselves")
)

// Store reads and changes the data. Several copies of the program can work with the same database.
type Store struct {
	pool *pgxpool.Pool
	// hashing limits how many passwords are compared at the same time, because each one needs 19 MB of memory.
	hashing chan struct{}
}

// New returns a store that connects when it is needed.
func New(pool *pgxpool.Pool) *Store { return &Store{pool, make(chan struct{}, 2)} }

//go:embed migrations/*.sql
var migrations embed.FS

// Migrate runs every file of the folder "migrations" once, in the order of their numbers, and adds the first user. If
// something fails, nothing has changed.
//
// KentOS runs it before the first start of every version, while the old version still works with the same database, and
// again after a failure. So a new file only adds something, and never removes or renames what the old version uses.
func (s *Store) Migrate(ctx context.Context, login, password string) error {
	names, err := fs.Glob(migrations, "migrations/*.sql")
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// If this runs twice at the same time, the second one waits here until the first one has finished.
		_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(1);
			CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, done_at timestamptz NOT NULL DEFAULT now())`)
		if err != nil {
			return err
		}
		for _, name := range names {
			added, err := tx.Exec(ctx, "INSERT INTO migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", path.Base(name))
			if err != nil {
				return err
			}
			if added.RowsAffected() == 0 {
				continue
			}
			content, err := fs.ReadFile(migrations, name)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, string(content)); err != nil {
				return fmt.Errorf("run %s: %w", name, err)
			}
		}
		return s.addFirstUser(ctx, tx, login, password)
	})
}

// change runs work in a transaction and notes who did it. The work returns the number of the record.
func (s *Store) change(ctx context.Context, by User, action string, work func(tx pgx.Tx) (id int64, err error)) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		id, err := work(tx)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, addAudit, by.ID, action, id)
		return err
	})
}

const addAudit = "INSERT INTO audit (user_id, action, record_id) VALUES ($1, $2, $3)"
