package store

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

// The values that OWASP recommends for Argon2id. The stored text contains them, so they can change later.
const (
	hashMemory = 19 * 1024 // KiB
	hashPasses = 2
)

// nobody has the form of a stored password, but fits none.
const nobody = "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"

// hash returns what the database stores instead of the password.
func (s *Store) hash(ctx context.Context, password string) (string, error) {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt) // It never fails.
	key, err := s.derive(ctx, password, salt, hashMemory, hashPasses)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=1$%s$%s", argon2.Version, hashMemory, hashPasses,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key)), err
}

// matches compares a password with a stored one.
func (s *Store) matches(ctx context.Context, password, stored string) (bool, error) {
	parts := strings.Split(stored, "$")
	if len(parts) != 6 {
		return false, errors.New("the stored password has an unknown form")
	}
	var memory, passes uint32
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=1", &memory, &passes); err != nil {
		return false, fmt.Errorf("read the stored password: %w", err)
	}
	salt, saltErr := base64.RawStdEncoding.DecodeString(parts[4])
	want, wantErr := base64.RawStdEncoding.DecodeString(parts[5])
	if err := errors.Join(saltErr, wantErr); err != nil {
		return false, fmt.Errorf("read the stored password: %w", err)
	}
	key, err := s.derive(ctx, password, salt, memory, passes)
	return err == nil && subtle.ConstantTimeCompare(key, want) == 1, err
}

func (s *Store) derive(ctx context.Context, password string, salt []byte, memory, passes uint32) ([]byte, error) {
	select {
	case s.hashing <- struct{}{}:
		defer func() { <-s.hashing }()
		return argon2.IDKey([]byte(password), salt, passes, memory, 1, 32), nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// oneTime returns a password that is easy to type, such as "K7QX-2MPA-V3ZD-RT6B".
func oneTime() string {
	text := rand.Text()
	return strings.Join([]string{text[:4], text[4:8], text[8:12], text[12:16]}, "-")
}
