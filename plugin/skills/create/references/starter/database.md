# The starter: database

Migrations, passwords, users, sessions, and one kind of record, with the rules who may see and change it.

## `internal/store/migrations/0001_start.sql`

```sql
CREATE TABLE users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    login text NOT NULL UNIQUE CHECK (login ~ '^[a-z0-9][a-z0-9._-]{1,49}$'),
    name text NOT NULL CHECK (name <> ''),
    role text NOT NULL CHECK (role IN ('admin', 'user')),
    password text NOT NULL,
    -- True for a password that somebody else chose or saw.
    must_change boolean NOT NULL DEFAULT true,
    active boolean NOT NULL DEFAULT true,
    failures integer NOT NULL DEFAULT 0,
    locked_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    -- Only the hash, so nobody can sign in with what stands in a backup.
    token bytea PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE requests (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title text NOT NULL CHECK (title <> ''),
    description text NOT NULL,
    state text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'open', 'done')),
    owner_id bigint NOT NULL REFERENCES users,
    -- Grows with every change, so nobody overwrites the change of somebody else without seeing it.
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX requests_owner_id ON requests (owner_id);

-- Who did what and when. It never contains the content of a record.
CREATE TABLE audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    happened_at timestamptz NOT NULL DEFAULT now(),
    user_id bigint NOT NULL REFERENCES users,
    action text NOT NULL,
    record_id bigint NOT NULL
);

-- A search for "isik" also finds "IŞIK" and "ışık". Without this, "I" and "ı" are different letters for the database.
CREATE FUNCTION plain(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN lower(translate($1, 'ıİIğĞüÜşŞöÖçÇ', 'iiigguussoocc'));
```

## `internal/store/store.go`

```go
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
```

## `internal/store/password.go`

```go
package store

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

// The values that OWASP recommends for Argon2id. The stored text contains them, so they can change later.
const (
	hashMemory = 19 * 1024 // KiB
	hashPasses = 2
)

// nobody has the form of a stored password, but fits none.
const nobody = "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"

// hash returns what the database stores instead of the password.
func (s *Store) hash(ctx context.Context, password string) (string, error) {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt) // It never fails.
	key, err := s.derive(ctx, password, salt, hashMemory, hashPasses)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=1$%s$%s", argon2.Version, hashMemory, hashPasses,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key)), err
}

// matches compares a password with a stored one.
func (s *Store) matches(ctx context.Context, password, stored string) (bool, error) {
	parts := strings.Split(stored, "$")
	if len(parts) != 6 {
		return false, errors.New("the stored password has an unknown form")
	}
	var memory, passes uint32
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=1", &memory, &passes); err != nil {
		return false, fmt.Errorf("read the stored password: %w", err)
	}
	salt, saltErr := base64.RawStdEncoding.DecodeString(parts[4])
	want, wantErr := base64.RawStdEncoding.DecodeString(parts[5])
	if err := errors.Join(saltErr, wantErr); err != nil {
		return false, fmt.Errorf("read the stored password: %w", err)
	}
	key, err := s.derive(ctx, password, salt, memory, passes)
	return err == nil && subtle.ConstantTimeCompare(key, want) == 1, err
}

func (s *Store) derive(ctx context.Context, password string, salt []byte, memory, passes uint32) ([]byte, error) {
	select {
	case s.hashing <- struct{}{}:
		defer func() { <-s.hashing }()
		return argon2.IDKey([]byte(password), salt, passes, memory, 1, 32), nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// oneTime returns a password that is easy to type, such as "K7QX-2MPA-V3ZD-RT6B".
func oneTime() string {
	text := rand.Text()
	return strings.Join([]string{text[:4], text[4:8], text[8:12], text[12:16]}, "-")
}
```

## `internal/store/user.go`

```go
package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Role says what a user may do.
type Role string

// An administrator sees every record and manages the users. Everybody else sees only the own records.
const (
	Admin  Role = "admin"
	Normal Role = "user"
)

// SessionLimit is the time after which a user signs in again.
const SessionLimit = 12 * time.Hour

// User is somebody who can sign in.
type User struct {
	ID     int64
	Login  string
	Name   string
	Role   Role
	Active bool
	// MustChange is true for a password that somebody else chose or saw.
	MustChange bool
}

// IsAdmin reports whether the user is an administrator.
func (u User) IsAdmin() bool { return u.Role == Admin }

// addFirstUser adds an administrator to an application that has none. Later it changes nothing, also not a password that
// was changed in the application.
func (s *Store) addFirstUser(ctx context.Context, tx pgx.Tx, login, password string) error {
	var exists bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT FROM users WHERE role = 'admin')").Scan(&exists); err != nil || exists {
		return err
	}
	if login == "" || password == "" {
		return errors.New("the variables ADMIN_LOGIN and ADMIN_PASSWORD are missing, so nobody could sign in")
	}
	stored, err := s.hash(ctx, password)
	if err != nil {
		return err
	}
	// The administrator of KentOS knows this password.
	if _, err := tx.Exec(ctx, "INSERT INTO users (login, name, role, password) VALUES ($1, 'Yönetici', 'admin', $2)", strings.ToLower(login), stored); err != nil {
		return fmt.Errorf("add the first administrator: %w", err)
	}
	return nil
}

// SignIn opens a session and returns its token. After five wrong passwords, nobody can sign in as this user for five minutes.
// The address of the client is no help against guessing, because every connection comes from the relay of KentOS.
func (s *Store) SignIn(ctx context.Context, login, password string) (token string, err error) {
	var id int64
	stored, isOpen := nobody, false
	err = s.pool.QueryRow(ctx, "SELECT id, password, active AND COALESCE(locked_until < now(), true) FROM users WHERE login = $1", strings.ToLower(login)).
		Scan(&id, &stored, &isOpen)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	// Also for an unknown name, so the time of the answer does not tell who exists.
	matches, err := s.matches(ctx, password, stored)
	if err != nil {
		return "", err
	}
	if !isOpen {
		return "", ErrWrongPassword
	}
	// PostgreSQL runs a batch in one transaction.
	batch := &pgx.Batch{}
	if !matches {
		batch.Queue(`UPDATE users SET failures = CASE WHEN failures < 4 THEN failures + 1 ELSE 0 END,
				locked_until = CASE WHEN failures < 4 THEN NULL ELSE now() + interval '5 minutes' END WHERE id = $1`, id)
		batch.Queue(addAudit, id, "session.refuse", id)
		return "", errors.Join(ErrWrongPassword, s.pool.SendBatch(ctx, batch).Close())
	}
	token = rand.Text()
	batch.Queue("DELETE FROM sessions WHERE expires_at < now()")
	batch.Queue("UPDATE users SET failures = 0, locked_until = NULL WHERE id = $1", id)
	batch.Queue("INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)", hashed(token), id, time.Now().Add(SessionLimit))
	batch.Queue(addAudit, id, "session.open", id)
	return token, s.pool.SendBatch(ctx, batch).Close()
}

func hashed(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

const userColumns = "u.id, u.login, u.name, u.role, u.active, u.must_change"

// UserOf returns the user of a session, or ErrNotFound if the session has ended.
func (s *Store) UserOf(ctx context.Context, token string) (User, error) {
	rows, _ := s.pool.Query(ctx, "SELECT "+userColumns+" FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND s.expires_at > now() AND u.active",
		hashed(token))
	return one[User](rows)
}

// one returns the only row, or ErrNotFound.
func one[T any](rows pgx.Rows) (T, error) {
	found, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[T])
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrNotFound
	}
	return found, err
}

// SignOut ends a session.
func (s *Store) SignOut(ctx context.Context, token string) error {
	_, err := s.pool.Exec(ctx, "DELETE FROM sessions WHERE token = $1", hashed(token))
	return err
}

// ChangePassword ends all other sessions of the user, because somebody else may know the old password.
func (s *Store) ChangePassword(ctx context.Context, user User, token, old, password string) error {
	var stored string
	if err := s.pool.QueryRow(ctx, "SELECT password FROM users WHERE id = $1", user.ID).Scan(&stored); err != nil {
		return err
	}
	if matches, err := s.matches(ctx, old, stored); err != nil || !matches {
		return errors.Join(ErrWrongPassword, err)
	}
	return s.setPassword(ctx, user, user.ID, password, false, token)
}

// setPassword ends every session of the user, except for the one with the token.
func (s *Store) setPassword(ctx context.Context, by User, id int64, password string, mustChange bool, token string) error {
	stored, err := s.hash(ctx, password)
	if err != nil {
		return err
	}
	return s.change(ctx, by, "user.password", func(tx pgx.Tx) (int64, error) {
		done, err := tx.Exec(ctx, "UPDATE users SET password = $2, must_change = $3, failures = 0, locked_until = NULL WHERE id = $1", id, stored, mustChange)
		if err == nil && done.RowsAffected() == 0 {
			err = ErrNotFound
		}
		if err != nil {
			return 0, err
		}
		_, err = tx.Exec(ctx, "DELETE FROM sessions WHERE user_id = $1 AND token <> $2", id, hashed(token))
		return id, err
	})
}

// Users returns everybody in the order of the Turkish alphabet.
func (s *Store) Users(ctx context.Context) ([]User, error) {
	rows, _ := s.pool.Query(ctx, "SELECT "+userColumns+` FROM users u ORDER BY u.name COLLATE "tr-x-icu", u.id`)
	return pgx.CollectRows(rows, pgx.RowToStructByPos[User])
}

// AddUser returns the first password, which the new user must change.
func (s *Store) AddUser(ctx context.Context, by User, login, name string, role Role) (password string, err error) {
	password = oneTime()
	stored, err := s.hash(ctx, password)
	if err != nil {
		return "", err
	}
	err = s.change(ctx, by, "user.add", func(tx pgx.Tx) (id int64, err error) {
		err = tx.QueryRow(ctx, "INSERT INTO users (login, name, role, password) VALUES ($1, $2, $3, $4) RETURNING id", login, name, role, stored).Scan(&id)
		return id, err
	})
	if problem, ok := errors.AsType[*pgconn.PgError](err); ok && problem.ConstraintName == "users_login_key" {
		err = ErrTaken
	}
	return password, err
}

// ResetPassword returns a new password, which the user must change.
func (s *Store) ResetPassword(ctx context.Context, by User, id int64) (password string, err error) {
	password = oneTime()
	return password, s.setPassword(ctx, by, id, password, true, "")
}

// SetActive closes a user or opens it again. A closed one is signed out at once.
func (s *Store) SetActive(ctx context.Context, by User, id int64, active bool) error {
	if by.ID == id {
		return ErrOwnUser
	}
	action := "user.close"
	if active {
		action = "user.open"
	}
	return s.change(ctx, by, action, func(tx pgx.Tx) (int64, error) {
		done, err := tx.Exec(ctx, "UPDATE users SET active = $2 WHERE id = $1", id, active)
		if err == nil && done.RowsAffected() == 0 {
			err = ErrNotFound
		}
		return id, err
	})
}
```

## `internal/store/request.go`

```go
package store

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// Request is the example of a record. Replace it by the records of your application.
type Request struct {
	ID          int64
	Title       string
	Description string
	State       string
	OwnerName   string
	Version     int
	CreatedAt   time.Time
	ChangedAt   time.Time
}

// PageSize is the number of records on one page of a list.
const PageSize = 25

// Filter chooses the records of a list. An empty field chooses all.
type Filter struct {
	Words string
	State string
	// Page counts from 1.
	Page int
}

// Every query for requests contains this, so nobody sees the record of somebody else, also not with a guessed number.
const (
	requestColumns = "r.id, r.title, r.description, r.state, u.name, r.version, r.created_at, r.changed_at"
	visible        = "FROM requests r JOIN users u ON u.id = r.owner_id WHERE ($1 OR r.owner_id = $2)"
)

// Requests returns one page, the newest first, and the number of records on all pages.
func (s *Store) Requests(ctx context.Context, user User, filter Filter) (page []Request, total int, err error) {
	chosen := visible + " AND position(plain($3) IN plain(r.title || ' ' || r.description)) > 0 AND ($4 = '' OR r.state = $4)"
	values := []any{user.IsAdmin(), user.ID, filter.Words, filter.State}
	if err := s.pool.QueryRow(ctx, "SELECT count(*) "+chosen, values...).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, _ := s.pool.Query(ctx, "SELECT "+requestColumns+" "+chosen+" ORDER BY r.id DESC LIMIT $5 OFFSET $6", append(values, PageSize, (filter.Page-1)*PageSize)...)
	page, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Request])
	return page, total, err
}

// Request returns one record.
func (s *Store) Request(ctx context.Context, user User, id int64) (Request, error) {
	rows, _ := s.pool.Query(ctx, "SELECT "+requestColumns+" "+visible+" AND r.id = $3", user.IsAdmin(), user.ID, id)
	return one[Request](rows)
}

// AddRequest returns the number of the new record, which belongs to the user.
func (s *Store) AddRequest(ctx context.Context, user User, title, description string) (id int64, err error) {
	err = s.change(ctx, user, "request.add", func(tx pgx.Tx) (int64, error) {
		err := tx.QueryRow(ctx, "INSERT INTO requests (title, description, owner_id) VALUES ($1, $2, $3) RETURNING id", title, description, user.ID).Scan(&id)
		return id, err
	})
	return id, err
}

// ChangeRequest stores a record that the user opened before. The version says which one the user saw.
func (s *Store) ChangeRequest(ctx context.Context, user User, changed Request) error {
	return s.change(ctx, user, "request.change", func(tx pgx.Tx) (int64, error) {
		var version int
		err := tx.QueryRow(ctx, "SELECT r.version "+visible+" AND r.id = $3 FOR UPDATE OF r", user.IsAdmin(), user.ID, changed.ID).Scan(&version)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			return 0, ErrNotFound
		case err != nil:
			return 0, err
		case version != changed.Version:
			return 0, ErrChanged
		}
		_, err = tx.Exec(ctx, "UPDATE requests SET title = $2, description = $3, state = $4, version = version + 1, changed_at = now() WHERE id = $1",
			changed.ID, changed.Title, changed.Description, changed.State)
		return changed.ID, err
	})
}

// DeleteRequest removes a record for good. Only an administrator can do this.
func (s *Store) DeleteRequest(ctx context.Context, user User, id int64) error {
	return s.change(ctx, user, "request.delete", func(tx pgx.Tx) (int64, error) {
		done, err := tx.Exec(ctx, "DELETE FROM requests WHERE id = $1 AND $2", id, user.IsAdmin())
		if err == nil && done.RowsAffected() == 0 {
			err = ErrNotFound
		}
		return id, err
	})
}
```

## `internal/store/storetest/storetest.go`

```go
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
```

## `internal/store/store_test.go`

```go
package store_test

import (
	"errors"
	"sync"
	"testing"

	"github.com/example/talep-takip/internal/store"
	"github.com/example/talep-takip/internal/store/storetest"
)

// KentOS runs the task again after a failure, and somebody could start it twice.
func TestMigrateAgain(t *testing.T) {
	data, _ := storetest.Open(t)
	var running sync.WaitGroup
	for range 3 {
		running.Go(func() {
			if err := data.Migrate(t.Context(), "baska", "baska parola 123"); err != nil {
				t.Error(err)
			}
		})
	}
	running.Wait()
	users, err := data.Users(t.Context())
	if err != nil || len(users) != 1 || users[0].Login != storetest.Login {
		t.Errorf("the users are %+v, %v", users, err)
	}
	if _, err := data.SignIn(t.Context(), storetest.Login, storetest.Password); err != nil {
		t.Errorf("the password of the first administrator has changed: %v", err)
	}
}

func TestMigrateNeedsTheFirstAdministrator(t *testing.T) {
	data, pool := storetest.Open(t)
	if _, err := pool.Exec(t.Context(), "DELETE FROM users"); err != nil {
		t.Fatal(err)
	}
	if err := data.Migrate(t.Context(), "", ""); err == nil {
		t.Error("nobody can sign in, but the task says that all is well")
	}
}

func TestSignInClosesAfterWrongPasswords(t *testing.T) {
	data, pool := storetest.Open(t)
	try := func(password string) error {
		_, err := data.SignIn(t.Context(), storetest.Login, password)
		return err
	}
	for range 4 {
		if err := try("yanlış"); !errors.Is(err, store.ErrWrongPassword) {
			t.Fatal(err)
		}
	}
	if err := try(storetest.Password); err != nil {
		t.Fatalf("four mistakes closed the user: %v", err)
	}
	for range 5 {
		_ = try("yanlış")
	}
	if err := try(storetest.Password); !errors.Is(err, store.ErrWrongPassword) {
		t.Errorf("after five mistakes, the right password gives %v", err)
	}
	if _, err := pool.Exec(t.Context(), "UPDATE users SET locked_until = now() - interval '1 second'"); err != nil {
		t.Fatal(err)
	}
	if err := try(storetest.Password); err != nil {
		t.Errorf("the user stays closed: %v", err)
	}
	if err := try("yanlış"); !errors.Is(err, store.ErrWrongPassword) {
		t.Error(err)
	}
	if _, err := data.SignIn(t.Context(), "kimse", "yanlış"); !errors.Is(err, store.ErrWrongPassword) {
		t.Errorf("an unknown name gives %v", err)
	}
}

func TestSessionsEnd(t *testing.T) {
	data, pool := storetest.Open(t)
	ctx := t.Context()
	token := func(login, password string) string {
		t.Helper()
		token, err := data.SignIn(ctx, login, password)
		if err != nil {
			t.Fatal(err)
		}
		return token
	}
	is := func(token string, open bool, after string) {
		t.Helper()
		if _, err := data.UserOf(ctx, token); (err == nil) != open || err != nil && !errors.Is(err, store.ErrNotFound) {
			t.Errorf("%s: %v, want open = %t", after, err, open)
		}
	}
	own := token(storetest.Login, storetest.Password)
	admin, err := data.UserOf(ctx, own)
	if err != nil {
		t.Fatal(err)
	}

	password, err := data.AddUser(ctx, admin, "ayse", "Ayşe Işık", store.Normal)
	if err != nil {
		t.Fatal(err)
	}
	first, second := token("ayse", password), token("ayse", password)
	user, err := data.UserOf(ctx, first)
	if err != nil || !user.MustChange || user.IsAdmin() {
		t.Fatalf("the new user is %+v, %v", user, err)
	}
	if err := data.ChangePassword(ctx, user, first, password, "yeni bir parola"); err != nil {
		t.Fatal(err)
	}
	is(first, true, "own change of the password")
	is(second, false, "change of the password on another device")

	if err := data.SetActive(ctx, admin, user.ID, false); err != nil {
		t.Fatal(err)
	}
	is(first, false, "closed user")
	if err := data.SetActive(ctx, admin, user.ID, true); err != nil {
		t.Fatal(err)
	}
	if _, err := data.ResetPassword(ctx, admin, user.ID); err != nil {
		t.Fatal(err)
	}
	is(first, false, "reset password")

	if err := data.SetActive(ctx, admin, admin.ID, false); !errors.Is(err, store.ErrOwnUser) {
		t.Errorf("an administrator closed the own user: %v", err)
	}
	is(own, true, "work of an administrator")
	if _, err := pool.Exec(ctx, "UPDATE sessions SET expires_at = now()"); err != nil {
		t.Fatal(err)
	}
	is(own, false, "end of the time")
	is("", false, "no token")
}

func TestAudit(t *testing.T) {
	data, pool := storetest.Open(t)
	ctx := t.Context()
	users, err := data.Users(ctx)
	if err != nil {
		t.Fatal(err)
	}
	id, err := data.AddRequest(ctx, users[0], "Konu", "Açıklama")
	if err != nil {
		t.Fatal(err)
	}
	if err := data.DeleteRequest(ctx, users[0], id); err != nil {
		t.Fatal(err)
	}
	// What did not happen is not in the list either.
	if err := data.DeleteRequest(ctx, users[0], id); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("the second time gives %v", err)
	}
	_, _ = data.SignIn(ctx, storetest.Login, "yanlış")
	if _, err := data.SignIn(ctx, storetest.Login, storetest.Password); err != nil {
		t.Fatal(err)
	}
	var actions string
	err = pool.QueryRow(ctx, "SELECT string_agg(action, ' ' ORDER BY id) FROM audit").Scan(&actions)
	if err != nil || actions != "request.add request.delete session.refuse session.open" {
		t.Errorf("the audit has %q, %v", actions, err)
	}
}
```
