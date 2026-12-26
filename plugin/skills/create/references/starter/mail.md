# The starter: mails

Only for a module that sends mails.

## `internal/mail/mail.go`

```go
// Package mail sends short texts over the mail server of the institution.
package mail

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"slices"
	"strings"
	"time"
)

// Server is the mail server that an administrator of KentOS connected. The fields come from the variables of the requirement.
type Server struct {
	// Host is empty if nobody connected a server.
	Host, Port string
	// User and Password are empty if the server needs no account.
	User, Password string
	// Encryption is "none", "starttls", or "tls".
	Encryption string
	// From is the address of the sender. A server accepts only its own ones.
	From string

	// roots replaces the certificates of the system in a test.
	roots *x509.CertPool
}

// IsConnected reports whether there is a server. Without one, the application goes on without mails.
func (s Server) IsConnected() bool { return s.Host != "" }

// Send can need a minute, so call it from a job and never while somebody waits for a page. A mail passes through servers of
// others, so the text says that something happened, and leads to a page. It contains nothing of the record.
func (s Server) Send(ctx context.Context, to, subject, text string) error {
	err := s.send(ctx, to, subject, text)
	if answer, ok := errors.AsType[*textproto.Error](err); ok {
		// The server often repeats the address of the receiver, which must not stand in a log. A status such as 5.1.1 can.
		status, _, _ := strings.Cut(answer.Msg, " ")
		if strings.Trim(status, "0123456789.") != "" {
			status = "…"
		}
		return errors.New(strings.Replace(err.Error(), answer.Error(), fmt.Sprint(answer.Code, " ", status), 1))
	}
	return err
}

func (s Server) send(ctx context.Context, to, subject, text string) error {
	from, err := mail.ParseAddress(s.From)
	if err != nil {
		return fmt.Errorf("read the address of the sender: %w", err)
	}
	receiver, err := mail.ParseAddress(to)
	if err != nil {
		return errors.New("the address of the receiver is wrong")
	}
	client, err := s.connect(ctx)
	if err != nil {
		return fmt.Errorf("connect to the mail server: %w", err)
	}
	defer func() { _ = client.Close() }()
	if s.User != "" {
		if err := client.Auth(&signIn{user: s.User, password: s.Password}); err != nil {
			return fmt.Errorf("sign in to the mail server: %w", err)
		}
	}
	if err := client.Mail(from.Address); err != nil {
		return fmt.Errorf("name the sender: %w", err)
	}
	if err := client.Rcpt(receiver.Address); err != nil {
		return fmt.Errorf("name the receiver: %w", err)
	}
	content, err := client.Data()
	if err != nil {
		return err
	}
	if err := write(content, from, receiver, subject, text); err != nil {
		return err
	}
	if err := content.Close(); err != nil {
		return err
	}
	// The server has the mail. Whether it heard the goodbye does not matter.
	_ = client.Quit()
	return nil
}

func write(w io.Writer, from, to *mail.Address, subject, text string) error {
	_, domain, _ := strings.Cut(from.Address, "@")
	_, err := fmt.Fprintf(w, "From: %s\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\nMessage-ID: <%s@%s>\r\nAuto-Submitted: auto-generated\r\n"+
		"MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n",
		from, to, mime.QEncoding.Encode("utf-8", subject), time.Now().Format(time.RFC1123Z), rand.Text(), domain)
	if err != nil {
		return err
	}
	lines := quotedprintable.NewWriter(w)
	if _, err := io.WriteString(lines, text); err != nil {
		return err
	}
	return lines.Close()
}

func (s Server) connect(ctx context.Context) (*smtp.Client, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	address, secure := net.JoinHostPort(s.Host, s.Port), &tls.Config{ServerName: s.Host, RootCAs: s.roots}
	var conn net.Conn
	var err error
	if s.Encryption == "tls" {
		conn, err = (&tls.Dialer{Config: secure}).DialContext(ctx, "tcp", address)
	} else {
		conn, err = (&net.Dialer{}).DialContext(ctx, "tcp", address)
	}
	if err != nil {
		return nil, err
	}
	_ = conn.SetDeadline(time.Now().Add(time.Minute))
	client, err := smtp.NewClient(conn, s.Host)
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	// Without an answer that encrypts, neither the password nor a mail goes out.
	if s.Encryption == "starttls" {
		if err := client.StartTLS(secure); err != nil {
			_ = client.Close()
			return nil, err
		}
	}
	return client, nil
}

// signIn knows both usual ways. The standard library knows no LOGIN, which is the only one of many Exchange servers, and
// refuses to sign in without encryption, which an administrator may choose for a server inside the institution.
type signIn struct {
	user, password string
	asked          int
}

func (s *signIn) Start(server *smtp.ServerInfo) (method string, answer []byte, err error) {
	switch {
	case slices.Contains(server.Auth, "PLAIN"):
		return "PLAIN", []byte("\x00" + s.user + "\x00" + s.password), nil
	case slices.Contains(server.Auth, "LOGIN"):
		return "LOGIN", nil, nil
	}
	return "", nil, errors.New("the server offers neither PLAIN nor LOGIN")
}

// Next answers LOGIN, which asks first for the name and then for the password.
func (s *signIn) Next(_ []byte, more bool) ([]byte, error) {
	s.asked++
	switch {
	case !more:
		return nil, nil
	case s.asked == 1:
		return []byte(s.user), nil
	case s.asked == 2:
		return []byte(s.password), nil
	}
	return nil, errors.New("the server asked an unknown question")
}
```

## `internal/mail/mail_test.go`

```go
package mail

import (
	"bufio"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"fmt"
	"io"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/http/httptest"
	"net/mail"
	"strings"
	"testing"
)

// fake plays a mail server for one connection.
type fake struct {
	// Encryption is what the server offers, and methods are the ways to sign in.
	encryption, methods string
	// refusal is the answer to every receiver, if there is one.
	refusal string
	secure  *tls.Config
}

// start returns the port of the server, and what it was told after the connection ended.
func (f fake) start(t *testing.T) (port string, told func() string) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	lines := make(chan string, 1)
	go func() {
		var heard strings.Builder
		defer func() { lines <- heard.String() }()
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer func() { _ = conn.Close() }()
		if f.encryption == "tls" {
			conn = tls.Server(conn, f.secure)
		}
		say := func(answer string) { _, _ = fmt.Fprint(conn, answer+"\r\n") }
		say("220 test")
		reader, inMail := bufio.NewReader(conn), false
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				return
			}
			heard.WriteString(line)
			command, _, _ := strings.Cut(strings.TrimSpace(line), " ")
			switch {
			case inMail && command != ".":
			case command == "EHLO":
				say("250-test")
				if f.encryption == "starttls" {
					say("250-STARTTLS")
				}
				say("250 AUTH " + f.methods)
			case command == "STARTTLS" && f.encryption != "starttls":
				say("502 unknown")
			case command == "STARTTLS":
				say("220 go on")
				conn, f.encryption = tls.Server(conn, f.secure), ""
				reader = bufio.NewReader(conn)
			case line == "AUTH LOGIN\r\n":
				for _, question := range []string{"Username:", "Password:"} {
					say("334 " + base64.StdEncoding.EncodeToString([]byte(question)))
					answer, _ := reader.ReadString('\n')
					text, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(answer))
					fmt.Fprintf(&heard, "%s=%s\n", question, text)
				}
				say("235 welcome")
			case command == "AUTH":
				say("235 welcome")
			case command == "RCPT" && f.refusal != "":
				say(f.refusal)
			case command == "DATA":
				inMail = true
				say("354 go on")
			case command == "QUIT":
				say("221 bye")
				return
			default:
				inMail = false
				say("250 ok")
			}
		}
	}()
	_, port, _ = net.SplitHostPort(listener.Addr().String())
	return port, func() string { return <-lines }
}

func TestSend(t *testing.T) {
	certified := httptest.NewTLSServer(nil)
	defer certified.Close()
	secure := &tls.Config{Certificates: certified.TLS.Certificates}
	roots := x509.NewCertPool()
	roots.AddCert(certified.Certificate())

	text := "Biriminizde bekleyen bir talep var.\n\nhttps://talep.example.org/requests/12?a=b " + strings.Repeat("uzun ", 300)
	for _, one := range []struct{ encryption, methods, user, want string }{
		{"none", "PLAIN", "", "MAIL FROM:<bilgi@example.org>"},
		{"none", "LOGIN", "ayşe", "Username:=ayşe\nPassword:=p@ss 1"},
		{"starttls", "LOGIN PLAIN", "ayşe", "AUTH PLAIN " + base64.StdEncoding.EncodeToString([]byte("\x00ayşe\x00p@ss 1"))},
		{"tls", "PLAIN", "ayşe", "AUTH PLAIN"},
	} {
		t.Run(one.encryption+" "+one.methods, func(t *testing.T) {
			port, told := fake{encryption: one.encryption, methods: one.methods, secure: secure}.start(t)
			server := Server{Host: "127.0.0.1", Port: port, User: one.user, Password: "p@ss 1", Encryption: one.encryption, From: "bilgi@example.org", roots: roots}
			if err := server.Send(t.Context(), "çağrı <cagri@example.org>", "Yeni talep: İzin", text); err != nil {
				t.Fatal(err)
			}
			heard := told()
			if !strings.Contains(heard, one.want) || one.user == "" && strings.Contains(heard, "AUTH") {
				t.Errorf("the server heard %q, want %q", heard, one.want)
			}
			_, content, _ := strings.Cut(heard, "DATA\r\n")
			message, err := mail.ReadMessage(strings.NewReader(content))
			if err != nil {
				t.Fatal(err)
			}
			subject, _ := new(mime.WordDecoder).DecodeHeader(message.Header.Get("Subject"))
			body, _ := io.ReadAll(quotedprintable.NewReader(message.Body))
			if subject != "Yeni talep: İzin" || !strings.HasPrefix(strings.ReplaceAll(string(body), "\r\n", "\n"), text) {
				t.Errorf("the mail is %q with %q", subject, body)
			}
		})
	}
}

// Neither a password nor a mail goes to a server that does not encrypt although it should, or that is another one.
func TestSendRefuses(t *testing.T) {
	certified := httptest.NewTLSServer(nil)
	defer certified.Close()
	secure := &tls.Config{Certificates: certified.TLS.Certificates}
	// Without the roots, the certificate comes from nobody whom the program knows.
	for name, one := range map[string]struct{ offered, wanted string }{
		"no STARTTLS":                      {"none", "starttls"},
		"wrong certificate after STARTTLS": {"starttls", "starttls"},
		"wrong certificate":                {"tls", "tls"},
	} {
		t.Run(name, func(t *testing.T) {
			port, told := fake{encryption: one.offered, methods: "PLAIN LOGIN", secure: secure}.start(t)
			server := Server{Host: "127.0.0.1", Port: port, User: "ayşe", Password: "p@ss 1", Encryption: one.wanted, From: "bilgi@example.org"}
			if err := server.Send(t.Context(), "a@example.org", "Konu", "Metin"); err == nil {
				t.Error("the mail was sent")
			}
			if heard := told(); strings.Contains(heard, "AUTH") || strings.Contains(heard, "MAIL") {
				t.Errorf("the server heard %q", heard)
			}
		})
	}
	for said, want := range map[string]string{
		"550 5.1.1 <yok@example.org>: unknown":    "name the receiver: 550 5.1.1",
		"550-<yok@example.org>\r\n550 is unknown": "name the receiver: 550 …",
	} {
		port, _ := fake{refusal: said}.start(t)
		server := Server{Host: "127.0.0.1", Port: port, Encryption: "none", From: "bilgi@example.org"}
		if err := server.Send(t.Context(), "yok@example.org", "Konu", "Metin"); err == nil || err.Error() != want {
			t.Errorf("the error is %v, want %s", err, want)
		}
	}
	if err := (Server{From: "bilgi@example.org"}).Send(t.Context(), "a@example.org\r\nBcc: b@example.org", "Konu", "Metin"); err == nil {
		t.Error("an address with a second line was accepted")
	}
}
```
