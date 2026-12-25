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
