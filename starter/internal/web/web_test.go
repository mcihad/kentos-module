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
