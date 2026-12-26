# The starter: jobs

Work in the background and at night. Only for a module that needs it.

## `internal/store/migrations/0002_jobs.sql`

```sql
-- It belongs to the package internal/jobs.
CREATE TABLE jobs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL,
    -- The records that the job needs, such as a request and the user who gets a mail about it.
    numbers bigint[] NOT NULL,
    run_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0
);

-- The last day on which each nightly job started.
CREATE TABLE nights (
    kind text PRIMARY KEY,
    day date NOT NULL
);
```

## `internal/jobs/jobs.go`

```go
// Package jobs does what nobody should wait for, such as sending a mail, and what happens every night. The jobs stand in the
// database, so none is lost when the program ends, and several workers can share them.
package jobs

import (
	"context"
	"errors"
	"log/slog"
	"maps"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	// limit is the time for one job. It is shorter than the 30 seconds after which KentOS ends a program by force. For longer
	// jobs, raise it together with "stopSeconds" in kentos.module.json.
	limit = 25 * time.Second
	// A job that fails runs again after 1, 4, 9, … minutes. The last time is more than eight hours after the first one, so a
	// server can be away for a night.
	attempts = 12
	pause    = 2 * time.Second
)

// Do does one job. It can get the same one again, also after it worked, if the program ended at the wrong moment. So the
// second time must do no harm.
type Do func(ctx context.Context, numbers []int64) error

// Worker takes one job after the other.
type Worker struct {
	Pool *pgxpool.Pool
	// Kinds are the jobs that this program knows. During an update, the old program leaves the new ones alone.
	Kinds map[string]Do
	// Nightly names the kinds that also run once a day, without a number. This is soon after three o'clock, or later if no
	// worker ran at that time.
	Nightly []string
}

// Add stores a job in the transaction of the change that needs it. It contains only the numbers of records, and the job reads
// the rest when it runs. Add one job for each mail: if one sends several and the third fails, the first two go out again.
func Add(ctx context.Context, tx pgx.Tx, kind string, numbers ...int64) error {
	_, err := tx.Exec(ctx, "INSERT INTO jobs (kind, numbers) VALUES ($1, $2)", kind, numbers)
	return err
}

// Run works until the context ends. Then it still finishes the job that it has.
func (w *Worker) Run(ctx context.Context) error {
	var planned time.Time
	for ctx.Err() == nil {
		if time.Since(planned) > time.Minute {
			planned = time.Now()
			w.report(ctx, "The nightly jobs could not be planned", w.plan(ctx))
		}
		found, err := w.next(ctx)
		w.report(ctx, "No job could be taken", err)
		if !found {
			select {
			case <-ctx.Done():
			case <-time.After(pause):
			}
		}
	}
	return nil
}

func (w *Worker) report(ctx context.Context, problem string, err error) {
	if err != nil && ctx.Err() == nil {
		slog.ErrorContext(ctx, problem, "error", err)
	}
}

// plan adds each nightly job once a day, also if several workers do this at the same time.
func (w *Worker) plan(ctx context.Context) error {
	_, err := w.Pool.Exec(ctx, `WITH first AS (
			INSERT INTO nights (kind, day) SELECT kind, (now() AT TIME ZONE 'Europe/Istanbul' - interval '3 hours')::date FROM unnest($1::text[]) AS kind
			ON CONFLICT (kind) DO UPDATE SET day = EXCLUDED.day WHERE nights.day < EXCLUDED.day
			RETURNING kind
		)
		INSERT INTO jobs (kind, numbers) SELECT kind, '{}' FROM first`, w.Nightly)
	return err
}

// next does one job, and reports whether there was one. While it runs, no other worker takes it.
func (w *Worker) next(ctx context.Context) (found bool, err error) {
	var id int64
	var kind string
	var numbers []int64
	var attempt int
	err = w.Pool.QueryRow(ctx, `UPDATE jobs SET attempts = attempts + 1, run_at = now() + $1 + interval '1 minute' * (attempts + 1) ^ 2
		WHERE id = (SELECT id FROM jobs WHERE run_at <= now() AND attempts < $2 AND kind = ANY($3) ORDER BY run_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
		RETURNING id, kind, numbers, attempts`, limit, attempts, slices.Collect(maps.Keys(w.Kinds))).Scan(&id, &kind, &numbers, &attempt)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), limit)
	defer cancel()
	err = w.Kinds[kind](ctx, numbers)
	if err == nil {
		_, err = w.Pool.Exec(ctx, "DELETE FROM jobs WHERE id = $1", id)
	}
	if err != nil {
		slog.ErrorContext(ctx, "A job failed", "kind", kind, "numbers", numbers, "attempt", attempt, "of", attempts, "error", err)
		return true, nil
	}
	slog.InfoContext(ctx, "A job is done", "kind", kind, "numbers", numbers)
	return true, nil
}
```

## `internal/jobs/jobs_test.go`

```go
package jobs_test

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/example/talep-takip/internal/jobs"
	"github.com/example/talep-takip/internal/store/storetest"
)

// add stores one job for each number.
func add(t *testing.T, pool *pgxpool.Pool, kind string, numbers ...int64) {
	t.Helper()
	err := pgx.BeginFunc(t.Context(), pool, func(tx pgx.Tx) error {
		for _, number := range numbers {
			if err := jobs.Add(t.Context(), tx, kind, number, 7); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestWorker(t *testing.T) {
	_, pool := storetest.Open(t)
	add(t, pool, "future", 0)
	add(t, pool, "mail", 1, 2, 3, 4)
	var done []int64
	run := func() {
		ctx, stop := context.WithCancel(t.Context())
		defer stop()
		worker := jobs.Worker{Pool: pool, Kinds: map[string]jobs.Do{
			"mail": func(ctx context.Context, numbers []int64) error {
				done = append(done, numbers[0]*numbers[1])
				if numbers[0] == 2 {
					return errors.New("the mail server is away")
				}
				if numbers[0] == 3 {
					// The program ends, but this job goes on.
					stop()
				}
				return ctx.Err()
			},
		}}
		if err := worker.Run(ctx); err != nil {
			t.Error(err)
		}
	}
	run()
	if !slices.Equal(done, []int64{7, 14, 21}) {
		t.Errorf("the worker did the jobs %v", done)
	}
	var left string
	err := pool.QueryRow(t.Context(), `SELECT string_agg(concat_ws(' ', kind, numbers, attempts, run_at > now()), ', ' ORDER BY id) FROM jobs`).Scan(&left)
	if err != nil || left != "future {0,7} 0 f, mail {2,7} 1 t, mail {4,7} 0 f" {
		t.Errorf("these jobs are left: %s, %v", left, err)
	}
}

func TestWorkersShareTheJobs(t *testing.T) {
	_, pool := storetest.Open(t)
	add(t, pool, "mail", make([]int64, 40)...)

	ctx, stop := context.WithTimeout(t.Context(), 20*time.Second)
	defer stop()
	var lock sync.Mutex
	times := map[string]int{}
	note := func(kind string) error {
		lock.Lock()
		defer lock.Unlock()
		if times[kind]++; times["mail"] == 40 && times["clean"] == 1 {
			stop()
		}
		return nil
	}
	var workers sync.WaitGroup
	for range 4 {
		worker := jobs.Worker{Pool: pool, Nightly: []string{"clean"}, Kinds: map[string]jobs.Do{
			"mail":  func(context.Context, []int64) error { return note("mail") },
			"clean": func(context.Context, []int64) error { return note("clean") },
		}}
		workers.Go(func() {
			if err := worker.Run(ctx); err != nil {
				t.Error(err)
			}
		})
	}
	workers.Wait()
	var left int
	if err := pool.QueryRow(t.Context(), "SELECT count(*) FROM jobs").Scan(&left); err != nil || left != 0 || times["mail"] != 40 || times["clean"] != 1 {
		t.Errorf("%d jobs are left, and the workers did %v, %v", left, times, err)
	}
}
```
