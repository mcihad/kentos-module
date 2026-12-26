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
