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
