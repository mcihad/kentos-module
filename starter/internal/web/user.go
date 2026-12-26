package web

import (
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/example/talep-takip/internal/store"
)

// The migration has the same rule.
var loginForm = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,49}$`)

type userList struct {
	Users []store.User
	// Login, Name, and IsAdmin are what somebody typed before a mistake.
	Login, Name string
	IsAdmin     bool
	// Password is a new one. The page shows it once, and nobody can read it later.
	Password string
}

func (s *server) users(w http.ResponseWriter, r *http.Request, user store.User) error {
	return s.showUsers(w, r, user, http.StatusOK, "", userList{})
}

func (s *server) showUsers(w http.ResponseWriter, r *http.Request, user store.User, status int, problem string, list userList) (err error) {
	if list.Users, err = s.data.Users(r.Context()); err != nil {
		return err
	}
	s.show(w, r, status, "users", view{User: user, Problem: problem, Notice: notices[r.URL.Query().Get("done")], Data: list})
	return nil
}

func (s *server) addUser(w http.ResponseWriter, r *http.Request, user store.User) error {
	typed := userList{Login: strings.TrimSpace(r.PostFormValue("login")), Name: strings.TrimSpace(r.PostFormValue("name")), IsAdmin: r.PostFormValue("admin") != ""}
	if !loginForm.MatchString(typed.Login) {
		return s.showUsers(w, r, user, http.StatusUnprocessableEntity,
			"Kullanıcı adı en az 2 karakterdir ve yalnız küçük İngilizce harf, rakam, nokta, tire ve alt çizgi içerir.", typed)
	}
	if length := utf8.RuneCountInString(typed.Name); length == 0 || length > 100 {
		return s.showUsers(w, r, user, http.StatusUnprocessableEntity, "Adı soyadı alanına 1 ile 100 karakter arasında bir ad yazın.", typed)
	}
	role := store.Normal
	if typed.IsAdmin {
		role = store.Admin
	}
	password, err := s.data.AddUser(r.Context(), user, typed.Login, typed.Name, role)
	if errors.Is(err, store.ErrTaken) {
		return s.showUsers(w, r, user, http.StatusConflict, "Bu kullanıcı adı alınmış. Başka bir ad yazın.", typed)
	}
	if err != nil {
		return err
	}
	return s.showUsers(w, r, user, http.StatusOK, "", userList{Password: password})
}

func (s *server) resetPassword(w http.ResponseWriter, r *http.Request, user store.User) error {
	id, err := number(r)
	if err != nil {
		return err
	}
	password, err := s.data.ResetPassword(r.Context(), user, id)
	if err != nil {
		return err
	}
	return s.showUsers(w, r, user, http.StatusOK, "", userList{Password: password})
}

func (s *server) setActive(active bool) page {
	return func(w http.ResponseWriter, r *http.Request, user store.User) error {
		id, err := number(r)
		if err != nil {
			return err
		}
		if err := s.data.SetActive(r.Context(), user, id, active); err != nil {
			return err
		}
		http.Redirect(w, r, "/users?done=changed", http.StatusSeeOther)
		return nil
	}
}

// number reads the number of a record from the address.
func number(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0, store.ErrNotFound
	}
	return id, nil
}
