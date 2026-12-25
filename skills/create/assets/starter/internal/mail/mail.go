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
