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
