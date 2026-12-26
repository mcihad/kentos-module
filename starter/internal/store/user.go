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
