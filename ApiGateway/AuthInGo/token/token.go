// Package token issues and verifies the access tokens (JWTs) the gateway
// hands out at sign-in and checks on every protected request.
package token

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	// Issuer is written into every token and required when one is verified,
	// so a token minted by some other system with the same secret is refused.
	Issuer = "airbnb-auth"

	// MinSecretLength is 32 bytes (256 bits): RFC 7518 section 3.2 says an
	// HS256 key must be at least as long as the hash output.
	MinSecretLength = 32

	// DefaultTTL is how long an access token stays valid when JWT_TTL is unset.
	DefaultTTL = time.Hour
)

var (
	ErrMissingSecret = errors.New("JWT_SECRET is not set")
	ErrWeakSecret    = fmt.Errorf("JWT_SECRET must be at least %d bytes", MinSecretLength)
	ErrInvalidTTL    = errors.New("JWT_TTL must be a positive duration such as 15m or 1h")
	ErrInvalidToken  = errors.New("invalid token")
)

// signingMethod is the only algorithm this service signs with or accepts.
var signingMethod = jwt.SigningMethodHS256

// Claims is the payload of an access token.
type Claims struct {
	UserID int64  `json:"id"`
	Email  string `json:"email"`
	jwt.RegisteredClaims
}

// Manager signs and verifies access tokens with one shared secret.
type Manager struct {
	secret []byte
	ttl    time.Duration
	now    func() time.Time
}

// NewManager refuses an empty or short secret and a non-positive lifetime,
// so a misconfigured service fails at startup instead of running unsafely.
func NewManager(secret string, ttl time.Duration) (*Manager, error) {
	if secret == "" {
		return nil, ErrMissingSecret
	}
	if len(secret) < MinSecretLength {
		return nil, ErrWeakSecret
	}
	if ttl <= 0 {
		return nil, ErrInvalidTTL
	}
	return &Manager{secret: []byte(secret), ttl: ttl, now: time.Now}, nil
}

// NewManagerFromEnv reads JWT_SECRET (required) and JWT_TTL (optional, a Go
// duration such as "15m"; DefaultTTL when unset).
func NewManagerFromEnv() (*Manager, error) {
	ttl := DefaultTTL
	if raw, ok := os.LookupEnv("JWT_TTL"); ok {
		parsed, err := time.ParseDuration(raw)
		if err != nil {
			return nil, ErrInvalidTTL
		}
		ttl = parsed
	}
	return NewManager(os.Getenv("JWT_SECRET"), ttl)
}

// Issue returns a signed token for the user that expires after the TTL.
func (m *Manager) Issue(userID int64, email string) (string, error) {
	now := m.now()
	claims := Claims{
		UserID: userID,
		Email:  email,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    Issuer,
			Subject:   strconv.FormatInt(userID, 10),
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(m.ttl)),
		},
	}
	return jwt.NewWithClaims(signingMethod, claims).SignedString(m.secret)
}

// Parse verifies the signature, algorithm, issuer and time claims and returns
// the claims. Every failure wraps ErrInvalidToken, so callers check a single
// error with errors.Is and never need to tell the client why it failed.
func (m *Manager) Parse(tokenString string) (*Claims, error) {
	claims := &Claims{}
	_, err := jwt.ParseWithClaims(
		tokenString,
		claims,
		func(*jwt.Token) (any, error) { return m.secret, nil },
		jwt.WithValidMethods([]string{signingMethod.Alg()}),
		jwt.WithIssuer(Issuer),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
		jwt.WithTimeFunc(m.now),
	)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidToken, err)
	}
	if claims.UserID <= 0 || claims.Email == "" {
		return nil, ErrInvalidToken
	}
	return claims, nil
}
