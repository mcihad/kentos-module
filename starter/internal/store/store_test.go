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
