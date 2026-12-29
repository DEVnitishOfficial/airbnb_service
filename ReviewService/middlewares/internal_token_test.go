package middlewares

import (
	"ReviewService/servicetoken"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRequireInternalToken(t *testing.T) {
	token := strings.Repeat("t", servicetoken.MinLength)
	reached := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTeapot)
	})

	cases := []struct {
		name     string
		expected string
		sent     *string
		want     int
	}{
		{"the right token", token, &token, http.StatusTeapot},
		{"no token", token, nil, http.StatusUnauthorized},
		{"a wrong token", token, ptr(strings.Repeat("w", servicetoken.MinLength)), http.StatusUnauthorized},
		{"a prefix of the token", token, ptr(token[:len(token)-1]), http.StatusUnauthorized},
		{"nothing configured, empty header", "", ptr(""), http.StatusUnauthorized},
		{"a short token configured and sent", "short", ptr("short"), http.StatusUnauthorized},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/reviews", nil)
			if tc.sent != nil {
				req.Header.Set(servicetoken.Header, *tc.sent)
			}
			rec := httptest.NewRecorder()
			RequireInternalToken(tc.expected)(reached).ServeHTTP(rec, req)
			if rec.Code != tc.want {
				t.Fatalf("status = %d, want %d", rec.Code, tc.want)
			}
		})
	}
}

func ptr(s string) *string { return &s }
