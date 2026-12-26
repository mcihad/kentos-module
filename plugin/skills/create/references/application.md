# What an application for an institution needs

Each part says what must be true in every language, and where the starter does it. Read the parts that you build, and always the [list at the end](#before-the-first-release).

- [Rights](#rights), [sign-in](#sign-in), [forms](#forms), [states](#states), [lists and search](#lists-and-search), [audit](#audit)
- [Files](#files), [lists for Excel](#lists-for-excel), [paper](#paper), [mails](#mails), [jobs](#jobs), [an interface for other programs](#an-interface-for-other-programs)
- [Personal data](#personal-data), [accessibility](#accessibility)

## Start it

The starter needs Go and a PostgreSQL. Docker brings one, here with an invented password that only this computer knows:

```bash
docker run --detach --name talep-takip-db --publish 127.0.0.1:5432:5432 --env POSTGRES_PASSWORD=gelistirme postgres:19
```

The program reads its settings from the environment. Write them into a file `.env` that Git ignores, and load it before a command:

| Variable | On the computer of a developer |
| --- | --- |
| `DATABASE_URL`, `TEST_DATABASE_URL` | `postgres://postgres:gelistirme@localhost:5432/postgres`. Each test creates an empty database of its own there, and removes it. |
| `ADMIN_LOGIN`, `ADMIN_PASSWORD` | An invented name and password for the first administrator |
| `PORT` | Only if 8080 is taken |

Then `go run ./cmd/app migrate` prepares the tables, `go run ./cmd/app serve` starts the pages on http://localhost:8080, and `go test ./...` runs the tests. At the end of the work, `docker rm --force --volumes talep-takip-db` removes this database.

## Rights

Most weaknesses of such applications are a missing question: may this person see this record? A hidden button protects nothing, because everybody can change the number in an address.

- Every query for a record contains the rule. In the starter, `visible` in `internal/store/request.go` is a part of each one. Write one such text for each new kind of record.
- A record of somebody else is "not found" and not "forbidden", so nobody learns which numbers exist.
- A number that comes from a form, such as the unit of a request, is checked too: may this person use it?
- A page for administrators is registered with `onlyAdmin`, and its form as well.
- **Units:** if a superior sees the records of the own unit, add a table of units, and the unit to the user. The rule then becomes `r.owner_id = $2 OR u.unit_id = $3`. Ask what happens when somebody moves to another unit.
- Give a new right as a role with a name from the work, such as "Onaylayan", never as a list of technical rights.

## Sign-in

The starter stores a slow hash of the password (Argon2id), locks a user for five minutes after five mistakes, ends every other session after a new password, and gives one-time passwords to new users. It needs no mail server for this. Change the texts, not the way.

- **Accounts of the institution (Active Directory, LDAP):** a requirement of the kind `tcp`. Search the user with the account of the application, and then sign in to the server with the name that you found and the typed password. **Refuse an empty password before:** many servers accept a sign-in without a password as an anonymous one. Use `ldaps`. Keep one local administrator, so somebody gets in while the server is away.
- **A second step** with a code from the phone (TOTP) is needed for health data and other special data, see [personal data](#personal-data). Store its key encrypted, with a key from `generate` and `"immutable": true`.

## Forms

- The server checks every field, and the database has the same limits as constraints. What the browser checks only helps to type.
- After a mistake, the page shows everything that was typed, and says what to do: "Konu alanına 1 ile 200 karakter arasında bir metin yazın."
- After success, the server redirects, so a reload sends nothing twice.
- Forms change data with `POST`, never a link with `GET`. The starter refuses a form from another site (`http.NewCrossOriginProtection`).
- **Two people at the same time:** the form contains the `version` of the record. If somebody else was faster, nothing is overwritten.

## States

Write the allowed steps in one place, and check them in the same statement that changes the record. Then two clicks at the same moment cannot do both:

```sql
UPDATE requests SET state = 'approved', decided_by = $2, decided_at = now(), version = version + 1
WHERE id = $1 AND state = 'new' AND version = $3
```

If no row changed, somebody else was faster. Nobody decides about the own request. A refusal has a reason. A decision is not deleted but taken back, with a state of its own, so the history stays true.

## Lists and search

- 25 records on a page, with a fixed order that ends with `id`. The rights stand in the query, so the count is right too.
- `plain()` from the first migration lets a search for "isik" find "IŞIK", see [Turkish](turkish.md#letters).
- Without an index, a search reads every record: 400 ms for 200,000 of them. If that many are expected, write `"features": ["pg_trgm"]` into the requirement, and add an index. The same search then took 6 ms:

  ```sql
  CREATE INDEX requests_search ON requests USING gin (plain(title || ' ' || description) gin_trgm_ops);
  ```

  It only helps `LIKE` with exactly this expression. In the words, `\`, `%`, and `_` get a `\` before them, otherwise a search for "%" finds everything:

  ```sql
  plain(r.title || ' ' || r.description) LIKE '%' || replace(replace(replace(plain($3), '\', '\\'), '%', '\%'), '_', '\_') || '%'
  ```

## Audit

`change` in `internal/store/store.go` notes who did what with which record, in the same transaction. Use it for every change. It contains no names, texts, or old values, because an audit lives longer than the record. If the institution must know who **read** a record, as for health data, note this too.

## Files

The package `internal/files` receives, checks, stores, and sends them. It needs a storage server, so every copy of the application sees the same files, and the backup of KentOS contains them:

```json
{
  "requires": {
    "files": { "kind": "s3", "title": "Dosya deposu", "description": "Taleplere eklenen belgeler burada durur." }
  },
  "env": {
    "S3_ENDPOINT": { "value": "${requires.files.endpoint}" },
    "S3_REGION": { "value": "${requires.files.region}" },
    "S3_BUCKET": { "value": "${requires.files.bucket}" },
    "S3_ACCESS_KEY": { "value": "${requires.files.accessKey}" },
    "S3_SECRET_KEY": { "value": "${requires.files.secretKey}" }
  }
}
```

The package knows neither the rights nor the database. Add this table, with your own record in the place of `requests`:

```sql
CREATE TABLE files (
    key text PRIMARY KEY,
    -- Empty while the content is on its way, and after the request was deleted.
    request_id bigint REFERENCES requests ON DELETE SET NULL,
    name text NOT NULL DEFAULT '',
    kind text NOT NULL DEFAULT '',
    size bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_request_id ON files (request_id);
```

1. Ask whether this person may change the request.
2. `files.Receive` finds the file in the form, looks at its content, and gives it a random key.
3. Write a row with only this key.
4. `Save` passes the content on to the storage.
5. In `change`, write the request, the name, the kind, and the size into the row.

Every night, a [job](#jobs) deletes the content and then the row of each file without a request that is older than a day. So neither a broken connection nor a deleted request leaves something behind.

- The upload is a form of its own on the page of the record, with `enctype="multipart/form-data"` and `<input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" required>`. Nothing may read a field with `r.PostFormValue` before `Receive`.
- `guarded` in `internal/web/web.go` allows 1 MB for every form. Leave out the address of the upload there, because the package has a limit of its own.
- Say what to do after a mistake: "Bir dosya seçin." for `ErrNone`, "Yalnız PDF, JPEG ve PNG dosyaları eklenebilir." for `ErrKind`, "Dosya en çok 10 MB olabilir." for `ErrLarge`.
- Before `Send`, ask whether this person may see the request. An address of the storage server itself does not work in a browser.
- Word and Excel files are archives that begin with `PK\x03\x04`. Add them to `kinds` only if the work needs them.
- Nobody looks for viruses in the files. Tell the person.

## Lists for Excel

A CSV file is enough, and needs no package. The Turkish Excel expects a semicolon, and shows the letters correctly only with the mark at the start:

```go
w.Header().Set("Content-Type", "text/csv; charset=utf-8")
w.Header().Set("Content-Disposition", `attachment; filename="talepler.csv"`)
_, _ = io.WriteString(w, "\ufeff")
table := csv.NewWriter(w)
table.Comma = ';'
```

- A text that starts with `=`, `+`, `-`, `@`, or a tab is a formula for Excel. Write a `'` before it, otherwise a visitor can hide one in a name.
- It contains exactly the records and columns that this person sees in the list, and it is a line in the audit.

## Paper

Give the page a style for printing, and let the browser make the PDF. Do not put a browser or LibreOffice into the image for this: it needs a hundred times the memory, and often a shell.

```css
@media print {
  header, .bar, .pages, button { display: none; }
}
```

## Mails

The package `internal/mail` sends them, with or without encryption and an account. The application must also work without mails, so the requirement is optional:

```json
{
  "requires": {
    "mail": { "kind": "smtp", "title": "E-posta sunucusu", "description": "Yeni talepleri ve kararları bildirir.", "optional": true }
  },
  "env": {
    "SMTP_HOST": { "value": "${requires.mail.host}" },
    "SMTP_PORT": { "value": "${requires.mail.port}" },
    "SMTP_USER": { "value": "${requires.mail.user}" },
    "SMTP_PASSWORD": { "value": "${requires.mail.password}" },
    "SMTP_ENCRYPTION": { "value": "${requires.mail.encryption}" },
    "MAIL_FROM": {
      "ask": {
        "title": "Gönderen adresi",
        "description": "Bildirimler bu adresten gelir. E-posta sunucusu bağlandıysa gereklidir.",
        "type": "email",
        "optional": true,
        "example": "bilgi@example.org"
      }
    }
  }
}
```

- If somebody connected a server and left `MAIL_FROM` empty, end the program at its start with a message that says so. Otherwise nobody notices that no mail goes out.
- Send a mail only in a [job](#jobs), and add one job for each receiver.
- It says that something happened, and links to the page. It contains no content of a record.
- The link starts with `PUBLIC_URL`. Without a public address, send no link.
- Add the address to the table and the form of the users. It may stay empty.

## Jobs

The package `internal/jobs` with the migration `0002_jobs.sql` is a queue in the database. Several workers can share it. The worker is another command of the same program, and a process of its own:

```json
{
  "processes": {
    "worker": {
      "title": "Arka plan işleri",
      "command": ["work"],
      "copies": { "default": 1, "max": 4 },
      "resources": { "memoryMb": 128, "cpus": 0.5 }
    }
  }
}
```

In `cmd/app/main.go`:

```go
case "work":
	worker := jobs.Worker{Pool: pool, Nightly: []string{"clean"}, Kinds: map[string]jobs.Do{
		"mail":  func(ctx context.Context, numbers []int64) error { return tell(ctx, data, numbers[0], numbers[1]) },
		"clean": func(ctx context.Context, _ []int64) error { return data.DeleteOld(ctx) },
	}}
	return worker.Run(ctx)
```

- Add a job inside of `change`, so it exists exactly if the change does: `jobs.Add(ctx, tx, "mail", request, receiver)`.
- A job can run twice, for example if the worker ends right before it deletes the job. So write each one in a way that bears this.
- One job has 25 seconds. Divide longer work into several jobs.
- A job that fails comes back later, twelve times within a night. Show what somebody started, and what went wrong with it, on a page. Nobody reads a log.

## An interface for other programs

Offer it only if another program needs it now. It has paths of its own below `/api/v1`, uses no session, and checks a bearer token from `generate` with a comparison that always takes the same time (`subtle.ConstantTimeCompare`). `provides` in `kentos.module.json` gives the token to other modules. Within `v1`, a field never disappears and never changes its meaning.

## Personal data

This is no legal advice. The institution is responsible for the data, so tell its person what the application stores, and let them decide.

- **As little as possible.** Personal data must be necessary for the purpose, and is kept only as long as it needs it ([Law 6698](https://www.mevzuat.gov.tr/MevzuatMetin/1.5.6698.pdf), articles 4 and 12). Ask for each field which step needs it. Usually a name and a unit are enough, without the identity number, the birthday, or a photo.
- **An end.** Ask how long the records are needed. Delete older ones in a job every night, with the number of days as a question in `kentos.module.json`.
- **Never in** an address, a log, a mail, the audit, or a test.
- **Special data,** such as health, religion, membership of a union, convictions, or fingerprints: ask whether this can stay out. If not, the [decision 2018/10](https://www.kvkk.gov.tr/Icerik/4110/2018-10) of the authority asks among other things for a record of every action with these data, and for two steps at a sign-in from outside. Both are work of their own, so name them in the plan.
- Show an identity number only on the page of the record, not in lists.

## Accessibility

Web sites and mobile applications of public institutions follow WCAG 2.2, as a [circular of 2025](https://aile.gov.tr/eyhgm/haberler/web-siteleri-ve-mobil-uygulamalarin-erisilebilirligi-cumhurbaskanligi-genelgesi-yayimlandi/) asks. The starter keeps to it. Keep this:

- Every field has a `label`, every page one `h1`, and every table a head.
- Everything works with the keyboard, and one sees where one is.
- A color never says something alone. A state is also a word.
- An error is a text with `role="alert"` at the top, and names the field.
- The contrast of a text is at least 4.5 to 1, in the light and in the dark theme.
- On a phone, no page is wider than the screen. A wide table moves inside its own frame.

## Before the first release

- Each role sees and changes only what it may, and a test tries the opposite.
- A second person with a guessed number gets "not found", also at the addresses that only send something.
- No text, setting, or picture belongs to one institution, and no example of the starter is left.
- The log contains no name, no search, and no record. Look at it after you used everything.
- A second run of `migrate` changes nothing, and the application starts without a public address.
- Each page works with no record, with 1000, and with a text that has the longest allowed length.
- `go vet ./...` and all tests pass, also the ones with the database.
