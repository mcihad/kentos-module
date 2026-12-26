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
