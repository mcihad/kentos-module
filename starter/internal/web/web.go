// Package web shows the pages of the application. They work without JavaScript, and everything that they need is inside the
// program.
package web

import (
	"bytes"
	"context"
	"embed"
	"errors"
	"fmt"
	"html/template"
	"io"
	"log/slog"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/example/talep-takip/internal/store"
)

//go:embed static templates
var assets embed.FS

type server struct {
	data *store.Store
	// isSecure says that browsers reach the application over https. Only the public address tells this, because KentOS always
	// passes plain http on.
	isSecure bool
	pages    map[string]*template.Template
}

// New returns all pages. The public address can be empty.
func New(data *store.Store, publicURL string) http.Handler {
	s := &server{data, strings.HasPrefix(publicURL, "https://"), parsePages()}
	mux := http.NewServeMux()
	// It says whether this program answers. If the database is away for a minute, another copy of the program would not help.
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "ok\n") })
	mux.HandleFunc("GET /static/{name}", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, assets, "static/"+r.PathValue("name"))
	})
	mux.HandleFunc("GET /login", s.loginPage)
	mux.HandleFunc("POST /login", s.login)
	mux.HandleFunc("POST /logout", s.logout)

	for pattern, page := range map[string]page{
		"GET /{$}":                   s.home,
		"GET /account":               s.accountPage,
		"POST /account":              s.changePassword,
		"GET /requests":              s.requests,
		"GET /requests/new":          s.newRequest,
		"POST /requests/new":         s.addRequest,
		"GET /requests/{id}":         s.request,
		"POST /requests/{id}":        s.changeRequest,
		"POST /requests/{id}/delete": onlyAdmin(s.deleteRequest),
		"GET /users":                 onlyAdmin(s.users),
		"POST /users":                onlyAdmin(s.addUser),
		"POST /users/{id}/password":  onlyAdmin(s.resetPassword),
		"POST /users/{id}/open":      onlyAdmin(s.setActive(true)),
		"POST /users/{id}/close":     onlyAdmin(s.setActive(false)),
		"/":                          func(http.ResponseWriter, *http.Request, store.User) error { return store.ErrNotFound },
	} {
		mux.Handle(pattern, s.signedIn(page))
	}
	// A page of somebody else cannot send a form in the name of a user.
	return logged(guarded(http.NewCrossOriginProtection().Handler(mux)))
}

// page answers a user who has signed in. An error becomes a page that says what happened.
type page func(w http.ResponseWriter, r *http.Request, user store.User) error

var errForbidden = errors.New("only an administrator may do this")

func onlyAdmin(next page) page {
	return func(w http.ResponseWriter, r *http.Request, user store.User) error {
		if !user.IsAdmin() {
			return errForbidden
		}
		return next(w, r, user)
	}
}

func (s *server) signedIn(next page) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, err := s.data.UserOf(r.Context(), sessionOf(r))
		switch {
		case errors.Is(err, store.ErrNotFound):
			http.Redirect(w, r, "/login", http.StatusSeeOther)
			return
		case err == nil && user.MustChange && r.URL.Path != "/account":
			http.Redirect(w, r, "/account", http.StatusSeeOther)
			return
		case err == nil:
			err = next(w, r, user)
		}
		if err != nil {
			s.explain(w, r, user, err)
		}
	}
}

// explain shows what a user can do about an error. Everything unexpected only stands in the log.
func (s *server) explain(w http.ResponseWriter, r *http.Request, user store.User, err error) {
	status, problem := http.StatusInternalServerError, "Bir sorun oluştu. Biraz sonra yeniden deneyin."
	switch {
	case errors.Is(err, store.ErrNotFound):
		status, problem = http.StatusNotFound, "Aradığınız sayfa ya da kayıt yok."
	case errors.Is(err, errForbidden):
		status, problem = http.StatusForbidden, "Bunu yalnız bir yönetici yapabilir."
	case errors.Is(err, store.ErrChanged):
		status, problem = http.StatusConflict, "Siz düzenlerken başka biri bu kaydı değiştirdi. Kaydı yeniden açın ve değişikliğinizi yineleyin."
	case errors.Is(err, store.ErrOwnUser):
		status, problem = http.StatusConflict, "Kendi hesabınızı kapatamazsınız."
	case !errors.Is(err, context.Canceled):
		slog.ErrorContext(r.Context(), "A request failed", "route", r.Pattern, "error", err)
	}
	s.show(w, r, status, "error", view{User: user, Problem: problem})
}

// view is what every page gets.
type view struct {
	User store.User
	// Problem and Notice stand above the content.
	Problem, Notice string
	Data            any
}

func parsePages() map[string]*template.Template {
	pages := map[string]*template.Template{}
	layout := template.Must(template.New("").Funcs(template.FuncMap{
		"date":  func(t time.Time) string { return t.Local().Format("02.01.2006 15:04") },
		"state": func(state string) string { return states[state] },
	}).ParseFS(assets, "templates/layout.html"))
	names, err := assets.ReadDir("templates")
	if err != nil {
		panic(err)
	}
	for _, file := range names {
		copied := template.Must(layout.Clone())
		pages[strings.TrimSuffix(file.Name(), ".html")] = template.Must(copied.ParseFS(assets, path.Join("templates", file.Name())))
	}
	return pages
}

func (s *server) show(w http.ResponseWriter, r *http.Request, status int, name string, content view) {
	// First into memory, so a mistake in a template does not leave half a page behind.
	var page bytes.Buffer
	if err := s.pages[name].ExecuteTemplate(&page, "layout", content); err != nil {
		slog.ErrorContext(r.Context(), "A page failed", "page", name, "error", err)
		http.Error(w, "Sayfa gösterilemedi.", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	// Several people often share a computer, so the browser keeps no page.
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = page.WriteTo(w)
}

// guarded limits what a client can send, and what a browser does with a page.
func guarded(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		header := w.Header()
		header.Set("Content-Security-Policy", "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
		header.Set("X-Content-Type-Options", "nosniff")
		header.Set("Referrer-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

// logged writes one line for each request. It names the route and not the address, which can contain what somebody searched.
func logged(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start, answer := time.Now(), &answer{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(answer, r)
		if r.Pattern != "GET /healthz" {
			slog.InfoContext(r.Context(), "Answered", "route", r.Pattern, "status", answer.status, "duration", fmt.Sprint(time.Since(start).Round(time.Millisecond)))
		}
	})
}

type answer struct {
	http.ResponseWriter
	status int
}

func (a *answer) WriteHeader(status int) {
	a.status = status
	a.ResponseWriter.WriteHeader(status)
}

func (a *answer) Unwrap() http.ResponseWriter { return a.ResponseWriter }
