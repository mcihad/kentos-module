# The starter: files of the users

Only for a module that stores files.

## `internal/files/files.go`

```go
// Package files keeps what users upload in the storage server of the institution, which speaks S3. There, a file has only a
// random key. Its name, its kind, and its size stand in the database, beside the record to which it belongs.
package files

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

const (
	// patience is the time for one file over a slow connection. The server ends every other request after a minute.
	patience = 10 * time.Minute
	// An upload needs one part in memory, whatever the size of the file is. No server accepts a smaller one.
	partSize = 5 << 20
	uploads  = 8
)

type kind struct{ ending, name, start string }

// kinds are the files that users may add. Everybody can write any ending, so the content must also begin like one of them.
// Other users open these files, so nothing that can run belongs here, such as HTML or SVG.
var kinds = []kind{
	{".pdf", "application/pdf", "%PDF-"},
	{".jpg", "image/jpeg", "\xff\xd8\xff"},
	{".jpeg", "image/jpeg", "\xff\xd8\xff"},
	{".png", "image/png", "\x89PNG\r\n\x1a\n"},
}

var (
	// ErrNone means that nobody chose a file in the form.
	ErrNone = errors.New("the form contains no file")
	// ErrKind means that users may not add such a file.
	ErrKind = errors.New("the kind of the file is not allowed")
	// ErrLarge means that the file is larger than the limit.
	ErrLarge = errors.New("the file is too large")
)

// File is what the database knows about a file.
type File struct {
	Key, Name, Kind string
	Size            int64
}

// Storage is the bucket that belongs to this application.
type Storage struct {
	client  *minio.Client
	bucket  string
	running chan struct{}
}

// New returns a storage that connects when it is needed. The values are the ones of the requirement in kentos.module.json.
func New(endpoint, region, bucket, accessKey, secretKey string) (*Storage, error) {
	address, err := url.Parse(endpoint)
	if err != nil || address.Host == "" {
		return nil, errors.New("the address of the storage server is wrong")
	}
	client, err := minio.New(address.Host, &minio.Options{
		Creds: credentials.NewStaticV4(accessKey, secretKey, ""), Secure: address.Scheme == "https", Region: region,
		// The name of the bucket stands in the path, because the server has only one name.
		BucketLookup: minio.BucketLookupPath,
	})
	return &Storage{client, bucket, make(chan struct{}, uploads)}, err
}

// Upload is a file that comes in from a browser at this moment.
type Upload struct {
	File
	content io.Reader
	largest int64
}

// Receive finds the file in a form with enctype="multipart/form-data". It reads only its beginning, so a file never lies in
// the memory or on the disk as a whole. Store the key of the result in the database before you call Save.
func Receive(w http.ResponseWriter, r *http.Request, largest int64) (*Upload, error) {
	end := time.Now().Add(patience)
	limits := http.NewResponseController(w)
	_, _ = limits.SetReadDeadline(end), limits.SetWriteDeadline(end)
	form, err := r.MultipartReader()
	if err != nil {
		return nil, ErrNone
	}
	for {
		part, err := form.NextPart()
		if errors.Is(err, io.EOF) {
			return nil, ErrNone
		}
		if err != nil {
			return nil, err
		}
		if part.FileName() == "" {
			continue
		}
		start := make([]byte, 16)
		n, err := io.ReadFull(part, start)
		if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
			return nil, err
		}
		name := strings.ToValidUTF8(part.FileName(), "")
		found, isAllowed := find(name, start[:n])
		if !isAllowed {
			return nil, refuse(part, ErrKind)
		}
		title := []rune(strings.TrimSuffix(name, path.Ext(name)))
		return &Upload{
			File:    File{Key: rand.Text(), Name: string(title[:min(len(title), 100)]) + found.ending, Kind: found.name},
			content: io.MultiReader(bytes.NewReader(start[:n]), part), largest: largest,
		}, nil
	}
}

// find returns the kind that the beginning of a file shows. If its ending is another one that is allowed, it was only wrong.
func find(name string, start []byte) (found kind, isAllowed bool) {
	ending := strings.ToLower(path.Ext(name))
	if !slices.ContainsFunc(kinds, func(k kind) bool { return k.ending == ending }) {
		return kind{}, false
	}
	for _, k := range kinds {
		if bytes.HasPrefix(start, []byte(k.start)) && (!isAllowed || k.ending == ending) {
			found, isAllowed = k, true
		}
	}
	return found, isAllowed
}

// refuse reads the rest, because a browser shows no answer before it has sent everything.
func refuse(rest io.Reader, reason error) error {
	_, _ = io.Copy(io.Discard, rest)
	return reason
}

// Save passes the content on to the storage, and writes the size into the upload.
func (s *Storage) Save(ctx context.Context, upload *Upload) error {
	select {
	case s.running <- struct{}{}:
		defer func() { <-s.running }()
	case <-ctx.Done():
		return ctx.Err()
	}
	saved, err := s.client.PutObject(ctx, s.bucket, upload.Key, &limited{upload.content, upload.largest}, -1, minio.PutObjectOptions{ContentType: upload.Kind, PartSize: partSize})
	if errors.Is(err, ErrLarge) {
		return refuse(upload.content, ErrLarge)
	}
	if err != nil {
		return fmt.Errorf("save the file %s: %w", upload.Key, err)
	}
	upload.Size = saved.Size
	return nil
}

type limited struct {
	content io.Reader
	left    int64
}

func (l *limited) Read(p []byte) (int, error) {
	n, err := l.content.Read(p)
	if l.left -= int64(n); l.left < 0 {
		return n, ErrLarge
	}
	return n, err
}

// Send answers with a file. First ask whether this user may see the record. A browser saves the file and never shows it as a
// page of the application, whatever it contains.
func (s *Storage) Send(w http.ResponseWriter, r *http.Request, file File) error {
	content, err := s.client.GetObject(r.Context(), s.bucket, file.Key, minio.GetObjectOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = content.Close() }()
	found, err := content.Stat()
	if err != nil {
		return fmt.Errorf("open the file %s: %w", file.Key, err)
	}
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(patience))
	header := w.Header()
	header.Set("Content-Type", file.Kind)
	header.Set("Content-Length", strconv.FormatInt(found.Size, 10))
	header.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": file.Name}))
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Cache-Control", "no-store")
	if _, err := io.Copy(w, content); err != nil {
		// A page about the error would now become a part of the file. The browser sees by the length that something is missing.
		slog.ErrorContext(r.Context(), "A file could not be sent completely", "key", file.Key, "error", err)
	}
	return nil
}

// Delete removes the content of a file. One that is gone already is no error.
func (s *Storage) Delete(ctx context.Context, key string) error {
	return s.client.RemoveObject(ctx, s.bucket, key, minio.RemoveObjectOptions{})
}
```

## `internal/files/files_test.go`

```go
package files_test

import (
	"bufio"
	"bytes"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/example/talep-takip/internal/files"
)

// bucket plays an S3 server that keeps its files in memory. It understands only what this package sends.
type bucket struct {
	lock   sync.Mutex
	saved  map[string][]byte
	coming map[string][]byte
}

func (b *bucket) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.lock.Lock()
	defer b.lock.Unlock()
	key, query := r.PathValue("key"), r.URL.Query()
	content, exists := b.saved[key]
	switch {
	case query.Has("uploads"):
		_, _ = io.WriteString(w, "<InitiateMultipartUploadResult><UploadId>1</UploadId></InitiateMultipartUploadResult>")
	case r.Method == http.MethodPut:
		b.coming[key] = append(b.coming[key], unframed(r.Body)...)
		w.Header().Set("ETag", `"1"`)
	case r.Method == http.MethodPost:
		b.saved[key] = b.coming[key]
		delete(b.coming, key)
		_, _ = io.WriteString(w, "<CompleteMultipartUploadResult><Bucket>talep</Bucket></CompleteMultipartUploadResult>")
	case r.Method == http.MethodDelete && query.Has("uploadId"):
		delete(b.coming, key)
	case r.Method == http.MethodDelete:
		delete(b.saved, key)
		w.WriteHeader(http.StatusNoContent)
	case !exists:
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, "<Error><Code>NoSuchKey</Code></Error>")
	default:
		w.Header().Set("ETag", `"1"`)
		http.ServeContent(w, r, "", time.Now(), bytes.NewReader(content))
	}
}

// unframed removes the line with a signature that stands before each piece of the content.
func unframed(body io.Reader) (content []byte) {
	reader := bufio.NewReader(body)
	for {
		line, err := reader.ReadString('\n')
		size, _, _ := strings.Cut(line, ";")
		length, _ := strconv.ParseInt(size, 16, 32)
		if err != nil || length == 0 {
			return content
		}
		piece := make([]byte, length+2)
		_, _ = io.ReadFull(reader, piece)
		content = append(content, piece[:length]...)
	}
}

const largest = 11 << 20

// start returns a storage, and an address that saves the file of a form.
func start(t *testing.T) (b *bucket, storage *files.Storage, send func(name string, content []byte) (files.File, error)) {
	t.Helper()
	b = &bucket{saved: map[string][]byte{}, coming: map[string][]byte{}}
	mux := http.NewServeMux()
	mux.Handle("/talep/{key}", b)
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	storage, err := files.New(server.URL, "us-east-1", "talep", "key", "secret")
	if err != nil {
		t.Fatal(err)
	}
	return b, storage, func(name string, content []byte) (file files.File, err error) {
		page := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var upload *files.Upload
			if upload, err = files.Receive(w, r, largest); err == nil {
				err = storage.Save(r.Context(), upload)
				file = upload.File
			}
			if left, _ := io.Copy(io.Discard, r.Body); left > 1<<10 {
				t.Errorf("%.20q: %d bytes are not read, so a browser would show no answer", name, left)
			}
		}))
		defer page.Close()
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		_ = form.WriteField("title", "Konu")
		part, _ := form.CreateFormFile("file", name)
		_, _ = part.Write(content)
		_ = form.Close()
		response, sendErr := http.Post(page.URL, form.FormDataContentType(), &body)
		if sendErr != nil {
			t.Fatal(sendErr)
		}
		_ = response.Body.Close()
		return file, err
	}
}

func TestSaveAndSend(t *testing.T) {
	b, storage, send := start(t)
	content := append([]byte("%PDF-1.7\n"), bytes.Repeat([]byte("0123456789abcdef"), largest/16-1)...)
	file, err := send("Sağlık raporu; \"son\".PDF", content)
	if err != nil {
		t.Fatal(err)
	}
	if file.Name != "Sağlık raporu; \"son\".pdf" || file.Kind != "application/pdf" || file.Size != int64(len(content)) || len(file.Key) < 20 {
		t.Errorf("the file is %+v", file)
	}

	recorder := httptest.NewRecorder()
	if err := storage.Send(recorder, httptest.NewRequest(http.MethodGet, "/", nil), file); err != nil {
		t.Fatal(err)
	}
	shown, values, err := mime.ParseMediaType(recorder.Header().Get("Content-Disposition"))
	if err != nil || shown != "attachment" || values["filename"] != file.Name || recorder.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("the headers are %v, %v", recorder.Header(), err)
	}
	if !bytes.Equal(recorder.Body.Bytes(), content) {
		t.Errorf("%d bytes came back, want the same %d", recorder.Body.Len(), len(content))
	}

	for range 2 {
		if err := storage.Delete(t.Context(), file.Key); err != nil {
			t.Error(err)
		}
	}
	recorder = httptest.NewRecorder()
	if err := storage.Send(recorder, httptest.NewRequest(http.MethodGet, "/", nil), file); err == nil || recorder.Body.Len() != 0 || len(b.saved) != 0 {
		t.Errorf("a file that is gone gives %q, %v", recorder.Body, err)
	}
}

func TestReceiveRefuses(t *testing.T) {
	b, _, send := start(t)
	jpeg := []byte("\xff\xd8\xff\xe0 0123456789abcdef")
	for _, one := range []struct {
		name    string
		content []byte
		want    string
		problem error
	}{
		{"foto.jpeg", jpeg, "foto.jpeg", nil},
		{"foto.PNG", jpeg, "foto.jpg", nil},
		{strings.Repeat("ş", 300) + ".jpg", jpeg, strings.Repeat("ş", 100) + ".jpg", nil},
		{"sayfa.html", []byte("<script>alert(1)</script>"), "", files.ErrKind},
		{"sayfa.pdf", []byte("<script>alert(1)</script>"), "", files.ErrKind},
		{"foto.jpg.exe", jpeg, "", files.ErrKind},
		{"bos.pdf", nil, "", files.ErrKind},
		{"", nil, "", files.ErrNone},
		{"büyük.pdf", append([]byte("%PDF-"), make([]byte, largest-4)...), "", files.ErrLarge},
		{"büyük.exe", make([]byte, largest), "", files.ErrKind},
	} {
		before := len(b.saved)
		file, err := send(one.name, one.content)
		if !errors.Is(err, one.problem) || one.problem == nil && file.Name != one.want {
			t.Errorf("%.20q gives %.20q, %v, want %.20q, %v", one.name, file.Name, err, one.want, one.problem)
		}
		if after := len(b.saved); (after > before) != (one.problem == nil) || len(b.coming) != 0 {
			t.Errorf("%.20q: the storage had %d files and has %d, and %d are not complete", one.name, before, after, len(b.coming))
		}
	}
}

func TestNew(t *testing.T) {
	for _, address := range []string{"", "depo:9000", "http://"} {
		if _, err := files.New(address, "", "talep", "key", "secret"); err == nil {
			t.Errorf("the address %q is accepted", address)
		}
	}
}
```
