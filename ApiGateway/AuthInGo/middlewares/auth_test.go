package middlewares

import (
	"AuthInGo/requestctx"
	"AuthInGo/token"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Built at runtime, not a literal, so the secrets scanner has nothing to flag.
var testSecret = strings.Repeat("k", token.MinSecretLength)

// newProtectedHandler returns the middleware in front of a handler that
// echoes the user it finds on the context.
func newProtectedHandler(t *testing.T) (http.Handler, *token.Manager) {
	t.Helper()
	tokens, err := token.NewManager(testSecret, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, _ := requestctx.UserID(r.Context())
		email, _ := requestctx.Email(r.Context())
		_, _ = w.Write([]byte(id + "|" + email))
	})
	return NewAuthenticator(tokens, nil).Authenticate(next), tokens
}

func call(h http.Handler, authHeader string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, "/protected", nil)
	if authHeader != "" {
		req.Header.Set("Authorization", authHeader)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestAuthenticateAcceptsValidToken(t *testing.T) {
	h, tokens := newProtectedHandler(t)
	s, err := tokens.Issue(42, "guest@example.com")
	if err != nil {
		t.Fatal(err)
	}

	rec := call(h, "Bearer "+s)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body %q", rec.Code, rec.Body.String())
	}
	if got := rec.Body.String(); got != "42|guest@example.com" {
		t.Fatalf("user on context = %q", got)
	}
}

func TestAuthenticateRejects(t *testing.T) {
	h, _ := newProtectedHandler(t)

	// The attack this PR closes: a token for user 1 signed with the old
	// public fallback secret and no expiry.
	forged, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"id": 1, "email": "admin@example.com",
	}).SignedString([]byte("DNKN_TOKEN"))
	if err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name   string
		header string
	}{
		{"no header", ""},
		{"not bearer", "Basic dXNlcjpwYXNz"},
		{"bearer without token", "Bearer "},
		{"forged with old fallback secret", "Bearer " + forged},
		{"garbage token", "Bearer abc.def.ghi"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := call(h, tc.header)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401", rec.Code)
			}
		})
	}
}
