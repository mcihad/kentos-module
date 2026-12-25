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
