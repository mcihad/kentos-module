# The starter: web server

The addresses, the sign-in, and the forms.

## `internal/web/web.go`

```go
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
```

## `internal/web/account.go`

```go
package web

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/example/talep-takip/internal/store"
)

const shortestPassword = 12

// The name of the cookie with the token of the session.
const sessionCookie = "session"

func sessionOf(r *http.Request) string {
	cookie, err := r.Cookie(sessionCookie)
	if err != nil {
		return ""
	}
	return cookie.Value
}

func (s *server) setSession(w http.ResponseWriter, token string, seconds int) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: token, Path: "/", MaxAge: seconds, HttpOnly: true, SameSite: http.SameSiteLaxMode,
		// A browser never sends a secure cookie over plain http, so nobody could sign in there.
		Secure: s.isSecure,
	})
}

func (s *server) loginPage(w http.ResponseWriter, r *http.Request) {
	s.show(w, r, http.StatusOK, "login", view{Notice: notices[r.FormValue("done")]})
}

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	token, err := s.data.SignIn(r.Context(), strings.TrimSpace(r.PostFormValue("login")), r.PostFormValue("password"))
	switch {
	case errors.Is(err, store.ErrWrongPassword):
		s.show(w, r, http.StatusUnauthorized, "login", view{
			Problem: "Kullanıcı adı ya da parola yanlış. Beş yanlış denemeden sonra hesap beş dakika kilitlenir.", Data: r.PostFormValue("login"),
		})
	case err != nil:
		s.explain(w, r, store.User{}, err)
	default:
		s.setSession(w, token, int(store.SessionLimit.Seconds()))
		http.Redirect(w, r, "/", http.StatusSeeOther)
	}
}

func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	if err := s.data.SignOut(r.Context(), sessionOf(r)); err != nil {
		s.explain(w, r, store.User{}, err)
		return
	}
	s.setSession(w, "", -1)
	http.Redirect(w, r, "/login?done=signed-out", http.StatusSeeOther)
}

func (s *server) accountPage(w http.ResponseWriter, r *http.Request, user store.User) error {
	s.show(w, r, http.StatusOK, "account", view{User: user, Notice: notices[r.FormValue("done")], Data: shortestPassword})
	return nil
}

func (s *server) changePassword(w http.ResponseWriter, r *http.Request, user store.User) error {
	old, password := r.PostFormValue("old"), r.PostFormValue("password")
	problem := whyWeak(password, user.Login)
	switch {
	case problem != "":
	case password == old:
		problem = "Yeni parola eskisiyle aynı olamaz."
	case password != r.PostFormValue("again"):
		problem = "Yeni parolayı iki kutuya da aynı biçimde yazın."
	default:
		err := s.data.ChangePassword(r.Context(), user, sessionOf(r), old, password)
		if err == nil {
			http.Redirect(w, r, "/account?done=password", http.StatusSeeOther)
			return nil
		}
		if !errors.Is(err, store.ErrWrongPassword) {
			return err
		}
		problem = "Şu anki parolanız yanlış."
	}
	s.show(w, r, http.StatusUnprocessableEntity, "account", view{User: user, Problem: problem, Data: shortestPassword})
	return nil
}

// whyWeak returns what is wrong with a password, or nothing. Its length protects better than rules about its characters.
func whyWeak(password, login string) string {
	switch length := utf8.RuneCountInString(password); {
	case length < shortestPassword:
		return fmt.Sprintf("Parola en az %d karakter olmalıdır.", shortestPassword)
	case length > 200:
		return "Parola en çok 200 karakter olabilir."
	case strings.Contains(strings.ToLower(password), login):
		return "Parola kullanıcı adınızı içeremez."
	}
	return ""
}

// notices are the texts after something worked. The address names only the key, so a link cannot show another text.
var notices = map[string]string{
	"added": "Kayıt eklendi.", "changed": "Değişiklik kaydedildi.", "deleted": "Kayıt silindi.",
	"password": "Parolanız değişti. Diğer cihazlardaki oturumlarınız kapandı.", "signed-out": "Oturumunuz kapandı.",
}
```

## `internal/web/user.go`

```go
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
```

## `internal/web/request.go`

```go
package web

import (
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/example/talep-takip/internal/store"
)

// states are the values in the database with their Turkish names, and stateOrder says how a list shows them.
var (
	states     = map[string]string{"new": "Yeni", "open": "İşlemde", "done": "Tamamlandı"}
	stateOrder = []string{"new", "open", "done"}
)

func (s *server) home(w http.ResponseWriter, r *http.Request, _ store.User) error {
	http.Redirect(w, r, "/requests", http.StatusSeeOther)
	return nil
}

type requestList struct {
	Requests []store.Request
	Filter   store.Filter
	States   []string
	Total    int
	// Pages is the number of all pages. The addresses are empty at the first and at the last page.
	Pages          int
	Previous, Next string
}

func (s *server) requests(w http.ResponseWriter, r *http.Request, user store.User) error {
	filter := store.Filter{Words: strings.TrimSpace(r.FormValue("words")), State: r.FormValue("state"), Page: 1}
	if page, err := strconv.Atoi(r.FormValue("page")); err == nil && page > 1 && page < 1_000_000 {
		filter.Page = page
	}
	found, total, err := s.data.Requests(r.Context(), user, filter)
	if err != nil {
		return err
	}
	list := requestList{Requests: found, Filter: filter, States: stateOrder, Total: total, Pages: max(1, (total+store.PageSize-1)/store.PageSize)}
	to := func(page int) string {
		return "/requests?" + url.Values{"words": {filter.Words}, "state": {filter.State}, "page": {strconv.Itoa(page)}}.Encode()
	}
	if filter.Page > list.Pages {
		http.Redirect(w, r, to(list.Pages), http.StatusSeeOther)
		return nil
	}
	if filter.Page > 1 {
		list.Previous = to(filter.Page - 1)
	}
	if filter.Page < list.Pages {
		list.Next = to(filter.Page + 1)
	}
	s.show(w, r, http.StatusOK, "requests", view{User: user, Notice: notices[r.FormValue("done")], Data: list})
	return nil
}

type requestForm struct {
	store.Request
	States []string
}

func (s *server) newRequest(w http.ResponseWriter, r *http.Request, user store.User) error {
	s.show(w, r, http.StatusOK, "request", view{User: user, Data: requestForm{States: stateOrder}})
	return nil
}

func (s *server) request(w http.ResponseWriter, r *http.Request, user store.User) error {
	id, err := number(r)
	if err != nil {
		return err
	}
	found, err := s.data.Request(r.Context(), user, id)
	if err != nil {
		return err
	}
	s.show(w, r, http.StatusOK, "request", view{User: user, Notice: notices[r.FormValue("done")], Data: requestForm{found, stateOrder}})
	return nil
}

// typed reads the form, and says what is wrong with it.
func typed(r *http.Request) (request store.Request, problem string) {
	request = store.Request{Title: strings.TrimSpace(r.PostFormValue("title")), Description: strings.TrimSpace(r.PostFormValue("description")), State: r.PostFormValue("state")}
	if length := utf8.RuneCountInString(request.Title); length == 0 || length > 200 {
		return request, "Konu alanına 1 ile 200 karakter arasında bir metin yazın."
	}
	if utf8.RuneCountInString(request.Description) > 5000 {
		return request, "Açıklama en çok 5000 karakter olabilir."
	}
	return request, ""
}

func (s *server) addRequest(w http.ResponseWriter, r *http.Request, user store.User) error {
	added, problem := typed(r)
	if problem != "" {
		s.show(w, r, http.StatusUnprocessableEntity, "request", view{User: user, Problem: problem, Data: requestForm{added, stateOrder}})
		return nil
	}
	id, err := s.data.AddRequest(r.Context(), user, added.Title, added.Description)
	if err != nil {
		return err
	}
	http.Redirect(w, r, fmt.Sprintf("/requests/%d?done=added", id), http.StatusSeeOther)
	return nil
}

func (s *server) changeRequest(w http.ResponseWriter, r *http.Request, user store.User) error {
	id, err := number(r)
	if err != nil {
		return err
	}
	// The stored one, so the page is complete after a mistake, and nobody learns something about the record of somebody else.
	stored, err := s.data.Request(r.Context(), user, id)
	if err != nil {
		return err
	}
	changed, problem := typed(r)
	if problem == "" && states[changed.State] == "" {
		problem = "Durumu listeden seçin."
	}
	stored.Title, stored.Description, stored.State = changed.Title, changed.Description, changed.State
	// The one that the user saw. A text that is no number becomes 0, which no record has.
	stored.Version, _ = strconv.Atoi(r.PostFormValue("version"))
	if problem != "" {
		s.show(w, r, http.StatusUnprocessableEntity, "request", view{User: user, Problem: problem, Data: requestForm{stored, stateOrder}})
		return nil
	}
	if err := s.data.ChangeRequest(r.Context(), user, stored); err != nil {
		return err
	}
	http.Redirect(w, r, fmt.Sprintf("/requests/%d?done=changed", id), http.StatusSeeOther)
	return nil
}

func (s *server) deleteRequest(w http.ResponseWriter, r *http.Request, user store.User) error {
	id, err := number(r)
	if err != nil {
		return err
	}
	if err := s.data.DeleteRequest(r.Context(), user, id); err != nil {
		return err
	}
	http.Redirect(w, r, "/requests?done=deleted", http.StatusSeeOther)
	return nil
}
```

## `internal/web/web_test.go`

```go
package web_test

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/example/talep-takip/internal/store"
	"github.com/example/talep-takip/internal/store/storetest"
	"github.com/example/talep-takip/internal/web"
)

// browser follows redirects and keeps cookies, like the one of a user.
type browser struct {
	*http.Client
	address string
}

func open(t *testing.T, address string) browser {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return browser{&http.Client{Jar: jar}, address}
}

// sees sends a form, or opens a page without one, and checks the answer.
func (b browser) sees(t *testing.T, path string, form url.Values, status int, parts ...string) (page string) {
	t.Helper()
	var response *http.Response
	var err error
	if form == nil {
		response, err = b.Get(b.address + path)
	} else {
		response, err = b.PostForm(b.address+path, form)
	}
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = response.Body.Close() }()
	content, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	page = string(content)
	if response.StatusCode != status {
		t.Errorf("%s: the status is %d, want %d\n%s", path, response.StatusCode, status, page)
	}
	for _, part := range parts {
		if !strings.Contains(page, part) {
			t.Errorf("%s: the page does not contain %q:\n%s", path, part, page)
		}
	}
	return page
}

const ownPassword = "kendi uzun parolam"

// signIn opens the application as somebody with a first password.
func signIn(t *testing.T, address, login, password string) browser {
	t.Helper()
	b := open(t, address)
	b.sees(t, "/login", url.Values{"login": {login}, "password": {password}}, http.StatusOK, "kendi parolanızı seçin")
	b.sees(t, "/account", url.Values{"old": {password}, "password": {ownPassword}, "again": {ownPassword}}, http.StatusOK, "Parolanız değişti.")
	return b
}

func start(t *testing.T) (address string, admin browser) {
	t.Helper()
	data, _ := storetest.Open(t)
	server := httptest.NewServer(web.New(data, ""))
	t.Cleanup(server.Close)
	return server.URL, signIn(t, server.URL, storetest.Login, storetest.Password)
}

// addUser returns the browser of a new user without special rights.
func addUser(t *testing.T, address string, admin browser, login string) browser {
	t.Helper()
	page := admin.sees(t, "/users", url.Values{"login": {login}, "name": {"Ayşe Işık"}}, http.StatusOK, "Tek kullanımlık parola")
	return signIn(t, address, login, regexp.MustCompile(`<code>(.+)</code>`).FindStringSubmatch(page)[1])
}

func TestSignIn(t *testing.T) {
	address, admin := start(t)
	stranger := open(t, address)
	stranger.sees(t, "/requests", nil, http.StatusOK, "<h1>Oturum aç</h1>")
	stranger.sees(t, "/login", url.Values{"login": {"yok"}, "password": {"yanlış"}}, http.StatusUnauthorized, "Kullanıcı adı ya da parola yanlış.", `value="yok"`)
	for form, problem := range map[*url.Values]string{
		{"old": {ownPassword}, "password": {"kısa"}, "again": {"kısa"}}:                      "en az 12 karakter",
		{"old": {ownPassword}, "password": {"Yonetici 12345"}, "again": {"Yonetici 12345"}}:  "kullanıcı adınızı",
		{"old": {ownPassword}, "password": {ownPassword}, "again": {ownPassword}}:            "eskisiyle aynı",
		{"old": {ownPassword}, "password": {"başka bir parola"}, "again": {"başka bir şey"}}: "aynı biçimde",
		{"old": {"yanlış"}, "password": {"başka bir parola"}, "again": {"başka bir parola"}}: "Şu anki parolanız yanlış.",
	} {
		admin.sees(t, "/account", *form, http.StatusUnprocessableEntity, problem)
	}
	admin.sees(t, "/logout", url.Values{}, http.StatusOK, "Oturumunuz kapandı.")
	admin.sees(t, "/requests", nil, http.StatusOK, "<h1>Oturum aç</h1>")
}

func TestRequests(t *testing.T) {
	address, admin := start(t)
	user := addUser(t, address, admin, "ayse")
	user.sees(t, "/requests", nil, http.StatusOK, "Henüz talep yok.")
	user.sees(t, "/requests/new", url.Values{"title": {" "}, "description": {"Kaybolmamalı"}}, http.StatusUnprocessableEntity, "Konu alanına", "Kaybolmamalı")
	user.sees(t, "/requests/new", url.Values{"title": {"IŞIK arızası <script>"}}, http.StatusOK, "Kayıt eklendi.", "IŞIK arızası &lt;script&gt;")
	user.sees(t, "/requests?words=isik+arizasi&state=new", nil, http.StatusOK, "1 kayıt, sayfa 1 / 1", "Ayşe Işık")
	user.sees(t, "/requests?state=done", nil, http.StatusOK, "Bu aramaya uyan talep yok.")

	changed := url.Values{"title": {"Lamba"}, "description": {""}, "state": {"done"}, "version": {"1"}}
	user.sees(t, "/requests/1", changed, http.StatusOK, "Değişiklik kaydedildi.", "Lamba")
	user.sees(t, "/requests/1", changed, http.StatusConflict, "başka biri bu kaydı değiştirdi")
	changed["state"] = []string{"kapali"}
	user.sees(t, "/requests/1", changed, http.StatusUnprocessableEntity, "Durumu listeden seçin.")

	// Nobody reaches the record of somebody else, and only an administrator sees all of them.
	other := addUser(t, address, admin, "omer")
	other.sees(t, "/requests/1", nil, http.StatusNotFound)
	other.sees(t, "/requests/1", changed, http.StatusNotFound)
	other.sees(t, "/requests", nil, http.StatusOK, "Henüz talep yok.")
	user.sees(t, "/requests/1/delete", url.Values{}, http.StatusForbidden)
	admin.sees(t, "/requests", nil, http.StatusOK, "Lamba")
	admin.sees(t, "/requests/1/delete", url.Values{}, http.StatusOK, "Kayıt silindi.")
	for _, path := range []string{"/requests/1", "/requests/x", "/nowhere"} {
		admin.sees(t, path, nil, http.StatusNotFound, "Aradığınız sayfa ya da kayıt yok.")
	}
}

func TestPages(t *testing.T) {
	_, admin := start(t)
	for i := range store.PageSize + 5 {
		admin.sees(t, "/requests/new", url.Values{"title": {fmt.Sprintf("Talep-%02d", i)}}, http.StatusOK)
	}
	first := admin.sees(t, "/requests?words=talep", nil, http.StatusOK, "30 kayıt, sayfa 1 / 2", "Talep-29", "Talep-05", "Sonraki")
	if strings.Contains(first, "Talep-04") || strings.Contains(first, "Önceki") {
		t.Error("the first page shows more than it should")
	}
	admin.sees(t, "/requests?words=talep&page=2", nil, http.StatusOK, "Talep-04", "Talep-00", "Önceki")
	admin.sees(t, "/requests?page=9", nil, http.StatusOK, "30 kayıt, sayfa 2 / 2")
}

// What somebody searched or typed can be personal data.
func TestLogNamesOnlyTheRoute(t *testing.T) {
	var lines bytes.Buffer
	before := slog.Default()
	t.Cleanup(func() { slog.SetDefault(before) })
	_, admin := start(t)
	slog.SetDefault(slog.New(slog.NewTextHandler(&lines, nil)))
	admin.sees(t, "/requests/new", url.Values{"title": {"gizli-konu"}}, http.StatusOK)
	admin.sees(t, "/requests?words=gizli-arama", nil, http.StatusOK)
	slog.SetDefault(before)
	for _, part := range []string{`route="POST /requests/new" status=303`, `route="GET /requests" status=200`} {
		if !strings.Contains(lines.String(), part) {
			t.Errorf("the log does not contain %s:\n%s", part, lines.String())
		}
	}
	if strings.Contains(lines.String(), "gizli") {
		t.Errorf("the log contains what somebody typed:\n%s", lines.String())
	}
}

func TestUsers(t *testing.T) {
	address, admin := start(t)
	user := addUser(t, address, admin, "ayse")
	user.sees(t, "/users", nil, http.StatusForbidden, "Bunu yalnız bir yönetici yapabilir.")
	user.sees(t, "/users", url.Values{"login": {"hirsiz"}, "name": {"x"}, "admin": {"on"}}, http.StatusForbidden)
	admin.sees(t, "/users", url.Values{"login": {"ayse"}, "name": {"Başka Biri"}}, http.StatusConflict, "alınmış", "Başka Biri")
	admin.sees(t, "/users", url.Values{"login": {"Ayşe"}, "name": {"x"}}, http.StatusUnprocessableEntity, "küçük İngilizce harf")
	admin.sees(t, "/users/1/close", url.Values{}, http.StatusConflict, "Kendi hesabınızı kapatamazsınız.")
	admin.sees(t, "/users/99/close", url.Values{}, http.StatusNotFound)
	admin.sees(t, "/users/2/close", url.Values{}, http.StatusOK, "Kapalı")
	user.sees(t, "/requests", nil, http.StatusOK, "<h1>Oturum aç</h1>")
}

// Without the database, the program still says that it answers. Otherwise, KentOS could not start an update meanwhile.
func TestWithoutDatabase(t *testing.T) {
	pool, err := pgxpool.New(t.Context(), "postgres://nobody@127.0.0.1:1/none?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	server := httptest.NewServer(web.New(store.New(pool), "https://talep.example.org"))
	defer server.Close()
	b := open(t, server.URL)
	b.sees(t, "/healthz", nil, http.StatusOK, "ok")
	b.sees(t, "/login", nil, http.StatusOK, "Oturum aç")
	b.sees(t, "/static/style.css", nil, http.StatusOK, "--main")
	b.sees(t, "/static/..%2Ftemplates%2Flogin.html", nil, http.StatusBadRequest)
	b.sees(t, "/login", url.Values{"login": {"ayse"}, "password": {"x"}}, http.StatusInternalServerError, "Bir sorun oluştu.")

	request, err := http.NewRequestWithContext(t.Context(), http.MethodPost, server.URL+"/login", strings.NewReader("login=ayse"))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Sec-Fetch-Site", "cross-site")
	response, err := b.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusForbidden {
		t.Errorf("another site may send a form: %d", response.StatusCode)
	}
}

// The panel shows the one in the root, and the pages show the other one.
func TestIconsAreTheSame(t *testing.T) {
	panel, panelErr := os.ReadFile("../../icon.svg")
	pages, pagesErr := os.ReadFile("static/icon.svg")
	if err := errors.Join(panelErr, pagesErr); err != nil || !bytes.Equal(panel, pages) {
		t.Errorf("icon.svg and internal/web/static/icon.svg differ, %v", err)
	}
}

func TestCookie(t *testing.T) {
	data, _ := storetest.Open(t)
	for address, secure := range map[string]bool{"": false, "http://10.0.0.5:8080": false, "https://talep.example.org": true} {
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, "/login", strings.NewReader(url.Values{"login": {storetest.Login}, "password": {storetest.Password}}.Encode()))
		request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		web.New(data, address).ServeHTTP(recorder, request)
		cookies := recorder.Result().Cookies()
		if len(cookies) != 1 || cookies[0].Secure != secure || !cookies[0].HttpOnly {
			t.Errorf("with the address %q, the cookies are %v", address, cookies)
		}
	}
}
```
