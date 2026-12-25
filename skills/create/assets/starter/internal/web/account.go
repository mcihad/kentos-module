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
