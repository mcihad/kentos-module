# The starter: pages

`internal/web/static/icon.svg` is the same file as `icon.svg` in the root.

## `internal/web/templates/layout.html`

```html
{{define "layout" -}}
<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{{template "title" .}} · Talep Takip</title>
  <link rel="icon" href="/static/icon.svg">
  <link rel="stylesheet" href="/static/style.css">
</head>
<body>
  <header>
    <a class="brand" href="/"><img src="/static/icon.svg" alt="" width="28" height="28">Talep Takip</a>
    {{- if .User.ID}}
    <nav aria-label="Sayfalar">
      <a href="/requests">Talepler</a>
      {{- if .User.IsAdmin}}
      <a href="/users">Kullanıcılar</a>
      {{- end}}
    </nav>
    <a class="account" href="/account">{{.User.Name}}</a>
    <form method="post" action="/logout"><button class="quiet">Oturumu kapat</button></form>
    {{- end}}
  </header>
  <main>
    <h1>{{template "title" .}}</h1>
    {{- with .Problem}}
    <p class="problem" role="alert">{{.}}</p>
    {{- end}}
    {{- with .Notice}}
    <p class="notice" role="status">{{.}}</p>
    {{- end}}
    {{template "content" .}}
  </main>
</body>
</html>
{{end}}
```

## `internal/web/templates/login.html`

```html
{{define "title"}}Oturum aç{{end}}
{{define "content"}}
<form class="card login" method="post" action="/login">
  <label>Kullanıcı adı <input name="login" value="{{.Data}}" autocomplete="username" autocapitalize="none" required autofocus></label>
  <label>Parola <input name="password" type="password" autocomplete="current-password" required></label>
  <button>Oturum aç</button>
</form>
{{end}}
```

## `internal/web/templates/account.html`

```html
{{define "title"}}Hesabım{{end}}
{{define "content"}}
{{if .User.MustChange}}<p class="notice">Bu parolayı başka biri belirledi. Devam etmek için kendi parolanızı seçin.</p>{{end}}
<form class="card narrow" method="post" action="/account">
  <input type="hidden" name="login" value="{{.User.Login}}" autocomplete="username">
  <label>Şu anki parola <input name="old" type="password" autocomplete="current-password" required></label>
  <label>Yeni parola <input name="password" type="password" autocomplete="new-password" minlength="{{.Data}}" maxlength="200" required>
    <small>En az {{.Data}} karakter. Birkaç sözcükten oluşan bir cümle hem güçlüdür hem akılda kalır.</small></label>
  <label>Yeni parola, bir kez daha <input name="again" type="password" autocomplete="new-password" required></label>
  <button>Parolayı değiştir</button>
</form>
{{end}}
```

## `internal/web/templates/requests.html`

```html
{{define "title"}}Talepler{{end}}
{{define "content"}}
{{- with .Data}}
<div class="bar">
  <form method="get" action="/requests" role="search">
    <input type="search" name="words" value="{{.Filter.Words}}" placeholder="Konuda ve açıklamada ara" aria-label="Aranan metin">
    <select name="state" aria-label="Durum">
      <option value="">Bütün durumlar</option>
      {{- range .States}}
      <option value="{{.}}"{{if eq . $.Data.Filter.State}} selected{{end}}>{{state .}}</option>
      {{- end}}
    </select>
    <button class="quiet">Ara</button>
  </form>
  <a class="button" href="/requests/new">Talep ekle</a>
</div>
{{- if .Requests}}
<div class="table">
  <table>
    <thead><tr><th>No</th><th>Konu</th><th>Durum</th><th>Ekleyen</th><th>Eklenme</th></tr></thead>
    <tbody>
      {{- range .Requests}}
      <tr>
        <td>{{.ID}}</td>
        <td><a href="/requests/{{.ID}}">{{.Title}}</a></td>
        <td><span class="state {{.State}}">{{state .State}}</span></td>
        <td>{{.OwnerName}}</td>
        <td>{{date .CreatedAt}}</td>
      </tr>
      {{- end}}
    </tbody>
  </table>
</div>
<nav class="pages" aria-label="Liste sayfaları">
  {{- with .Previous}}<a href="{{.}}">Önceki</a>{{end}}
  <span>{{.Total}} kayıt, sayfa {{.Filter.Page}} / {{.Pages}}</span>
  {{- with .Next}}<a href="{{.}}">Sonraki</a>{{end}}
</nav>
{{- else}}
<p class="empty">{{if or .Filter.Words .Filter.State}}Bu aramaya uyan talep yok.{{else}}Henüz talep yok.{{end}}</p>
{{- end}}
{{- end}}
{{end}}
```

## `internal/web/templates/request.html`

```html
{{define "title"}}{{if .Data.ID}}Talep {{.Data.ID}}{{else}}Yeni talep{{end}}{{end}}
{{define "content"}}
{{- with .Data}}
<form class="card" method="post" action="/requests/{{if .ID}}{{.ID}}{{else}}new{{end}}">
  <input type="hidden" name="version" value="{{.Version}}">
  <label>Konu <input name="title" value="{{.Title}}" maxlength="200" required></label>
  <label>Açıklama <textarea name="description" rows="8" maxlength="5000">{{.Description}}</textarea></label>
  {{- if .ID}}
  <label>Durum
    <select name="state">
      {{- range .States}}
      <option value="{{.}}"{{if eq . $.Data.State}} selected{{end}}>{{state .}}</option>
      {{- end}}
    </select></label>
  <small>{{.OwnerName}} ekledi: {{date .CreatedAt}}. Son değişiklik: {{date .ChangedAt}}.</small>
  {{- end}}
  <div class="actions"><button>Kaydet</button> <a href="/requests">Vazgeç</a></div>
</form>
{{- if and .ID $.User.IsAdmin}}
<details class="card danger">
  <summary>Talebi sil</summary>
  <p>Silinen talep geri getirilemez.</p>
  <form method="post" action="/requests/{{.ID}}/delete"><button class="danger">Kalıcı olarak sil</button></form>
</details>
{{- end}}
{{- end}}
{{end}}
```

## `internal/web/templates/users.html`

```html
{{define "title"}}Kullanıcılar{{end}}
{{define "content"}}
{{- with .Data}}
{{- with .Password}}
<p class="notice" role="status">Tek kullanımlık parola: <code>{{.}}</code> Bunu kullanıcıya şimdi iletin, çünkü bir daha gösterilmez. İlk oturumda kendi parolasını seçecek.</p>
{{- end}}
<div class="table">
  <table>
    <thead><tr><th>Adı soyadı</th><th>Kullanıcı adı</th><th>Yetki</th><th>Durum</th><th>İşlemler</th></tr></thead>
    <tbody>
      {{- range .Users}}
      <tr>
        <td>{{.Name}}</td>
        <td>{{.Login}}</td>
        <td>{{if .IsAdmin}}Yönetici{{else}}Kullanıcı{{end}}</td>
        <td>{{if .Active}}Açık{{else}}Kapalı{{end}}</td>
        <td class="actions">
          {{- if ne .ID $.User.ID}}
          <form method="post" action="/users/{{.ID}}/password"><button class="quiet">Yeni parola ver</button></form>
          <form method="post" action="/users/{{.ID}}/{{if .Active}}close{{else}}open{{end}}"><button class="quiet">{{if .Active}}Hesabı kapat{{else}}Hesabı aç{{end}}</button></form>
          {{- end}}
        </td>
      </tr>
      {{- end}}
    </tbody>
  </table>
</div>
<form class="card narrow" method="post" action="/users">
  <h2>Kullanıcı ekle</h2>
  <label>Adı soyadı <input name="name" value="{{.Name}}" maxlength="100" autocomplete="off" required></label>
  <label>Kullanıcı adı <input name="login" value="{{.Login}}" pattern="[a-z0-9][a-z0-9._\-]{1,49}" autocomplete="off" autocapitalize="none" required>
    <small>Küçük İngilizce harfler, rakamlar, nokta, tire ve alt çizgi. Örneğin ayse.yilmaz</small></label>
  <label class="check"><input type="checkbox" name="admin"{{if .IsAdmin}} checked{{end}}> Yönetici: Bütün talepleri görür ve kullanıcıları yönetir.</label>
  <button>Ekle</button>
</form>
{{- end}}
{{end}}
```

## `internal/web/templates/error.html`

```html
{{define "title"}}İşlem tamamlanamadı{{end}}
{{define "content"}}
<p><a href="/">Ana sayfaya dön</a></p>
{{end}}
```

## `internal/web/static/style.css`

```css
:root {
  color-scheme: light dark;
  --page: #f4f5f7;
  --surface: #fff;
  --text: #1c2430;
  --muted: #5b6675;
  --line: #d9dee5;
  --main: #1f5fae;
  --on-main: #fff;
  --danger: #b3261e;
  --notice: #e6f0fb;
  --problem: #fdeceb;
}

@media (prefers-color-scheme: dark) {
  :root {
    --page: #14181e;
    --surface: #1d232b;
    --text: #e6eaf0;
    --muted: #9aa6b5;
    --line: #333c48;
    --main: #8ab8f0;
    --on-main: #10213a;
    --danger: #f2a49e;
    --notice: #1d3047;
    --problem: #47211f;
  }
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--page);
  color: var(--text);
  font: 1rem/1.5 system-ui, sans-serif;
}

a { color: var(--main); }
h1 { margin: 0; font-size: 1.6rem; line-height: 1.25; }
h2 { margin: 0; font-size: 1.15rem; }
p { margin: 0; }
small { color: var(--muted); font-size: 0.875rem; font-weight: normal; }
:focus-visible { outline: 3px solid var(--main); outline-offset: 2px; }

header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1.25rem;
  padding: 0.75rem max(1rem, calc((100% - 64rem) / 2));
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}

header a { text-decoration: none; }
header nav { display: flex; gap: 1.25rem; }
.brand { display: flex; align-items: center; gap: 0.5rem; color: var(--text); font-weight: 600; }
.account { margin-inline-start: auto; }

main {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.25rem;
  max-width: 66rem;
  margin: 0 auto;
  padding: 1.5rem 1rem 3rem;
}

main:has(.login) { max-width: 26rem; padding-block-start: 4rem; }

.card, .table { background: var(--surface); border: 1px solid var(--line); border-radius: 0.6rem; }
form.card { display: grid; gap: 1rem; padding: 1.25rem; }
.narrow { max-width: 28rem; }
details.card { padding: 1rem 1.25rem; }
details.card > :not(summary) { margin-top: 0.75rem; }
summary { cursor: pointer; }

label { display: grid; gap: 0.3rem; font-weight: 600; }
label.check { display: flex; align-items: baseline; gap: 0.5rem; font-weight: normal; }

input:not([type="checkbox"]), select, textarea {
  width: 100%;
  min-height: 2.6rem;
  padding: 0.45rem 0.7rem;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--muted);
  border-radius: 0.4rem;
  font: inherit;
  font-weight: normal;
}

button, .button {
  min-height: 2.6rem;
  padding: 0.45rem 1.1rem;
  background: var(--main);
  color: var(--on-main);
  border: 1px solid var(--main);
  border-radius: 0.4rem;
  font: inherit;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}

button.quiet { background: none; color: var(--main); border-color: var(--line); font-weight: normal; }
button.danger { background: none; color: var(--danger); border-color: var(--danger); }
summary, .danger summary { color: var(--danger); }

.bar { display: flex; flex-wrap: wrap; gap: 0.75rem; justify-content: space-between; }
.bar form { display: flex; flex: 1 1 24rem; flex-wrap: wrap; gap: 0.5rem; max-width: 40rem; }
.bar input { flex: 1 1 14rem; width: auto; }
.bar select { width: auto; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; }

/* A wide table moves inside its own frame, so the page itself never becomes wider than a phone. */
.table { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 0.65rem 1rem; text-align: start; vertical-align: middle; }
th { color: var(--muted); font-size: 0.875rem; white-space: nowrap; }
td { border-top: 1px solid var(--line); }

.state { padding: 0.15rem 0.6rem; border: 1px solid var(--line); border-radius: 1rem; font-size: 0.875rem; white-space: nowrap; }
.state.new { border-color: var(--main); color: var(--main); }
.state.done { color: var(--muted); }

.pages { display: flex; justify-content: center; gap: 1.25rem; }
.empty { padding: 3rem 1rem; color: var(--muted); text-align: center; }
.notice, .problem { padding: 0.75rem 1rem; border-radius: 0.4rem; }
.notice { background: var(--notice); }
.problem { background: var(--problem); }
code { font-size: 1.1em; user-select: all; }
```
