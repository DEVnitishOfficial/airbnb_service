package middlewares

import (
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

func TestParseCORSOriginsAcceptsPlainOrigins(t *testing.T) {
	got, err := ParseCORSOrigins(" https://App.Example.com , http://localhost:5173/,http://127.0.0.1:3000,, ")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := []string{"https://app.example.com", "http://localhost:5173", "http://127.0.0.1:3000"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestParseCORSOriginsEmptyMeansNone(t *testing.T) {
	for _, raw := range []string{"", " ", ","} {
		got, err := ParseCORSOrigins(raw)
		if err != nil || len(got) != 0 {
			t.Errorf("%q: got %v, %v; want no origins", raw, got, err)
		}
	}
}

func TestParseCORSOriginsRejectsUnsafeOrMalformed(t *testing.T) {
	for _, raw := range []string{
		"*",
		"https://*.example.com",
		"http://app.example.com", // plaintext off localhost
		"ftp://example.com",
		"example.com",
		"https://example.com/app",
		"https://example.com?x=1",
		"https://user@example.com",
		"https://ok.example.com,*",
	} {
		if _, err := ParseCORSOrigins(raw); err == nil {
			t.Errorf("%q: expected an error", raw)
		}
	}
}

func TestCORSFromEnvReportsTheVariable(t *testing.T) {
	t.Setenv(CORSOriginsEnv, "*")
	if _, err := CORSFromEnv(); err == nil || !strings.Contains(err.Error(), CORSOriginsEnv) {
		t.Fatalf("got %v, want an error naming %s", err, CORSOriginsEnv)
	}
}

// teapotHandler marks that a request reached the application.
var teapotHandler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusTeapot)
})

func TestCORSAllowsListedOriginOnly(t *testing.T) {
	h := NewCORS([]string{"https://app.example.com"})(teapotHandler)

	req := httptest.NewRequest(http.MethodGet, "/ping", nil)
	req.Header.Set("Origin", "https://app.example.com")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "https://app.example.com" {
		t.Errorf("listed origin: Allow-Origin %q", got)
	}
	if got := rec.Header().Get("Access-Control-Allow-Credentials"); got != "" {
		t.Errorf("credentials must stay off, got %q", got)
	}

	req = httptest.NewRequest(http.MethodGet, "/ping", nil)
	req.Header.Set("Origin", "https://evil.example.com")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("unlisted origin: Allow-Origin %q, want none", got)
	}
}

func TestCORSAnswersPreflightWithoutReachingTheApp(t *testing.T) {
	h := NewCORS([]string{"https://app.example.com"})(teapotHandler)

	req := httptest.NewRequest(http.MethodOptions, "/signin", nil)
	req.Header.Set("Origin", "https://app.example.com")
	req.Header.Set("Access-Control-Request-Method", http.MethodPost)
	req.Header.Set("Access-Control-Request-Headers", "authorization, content-type")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code == http.StatusTeapot {
		t.Fatal("preflight reached the application")
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "https://app.example.com" {
		t.Errorf("Allow-Origin %q", got)
	}
	if got := rec.Header().Get("Access-Control-Allow-Methods"); !strings.Contains(got, http.MethodPost) {
		t.Errorf("Allow-Methods %q, want POST", got)
	}
	if got := strings.ToLower(rec.Header().Get("Access-Control-Allow-Headers")); !strings.Contains(got, "authorization") {
		t.Errorf("Allow-Headers %q, want authorization", got)
	}
}

func TestCORSWithNoOriginsChangesNothing(t *testing.T) {
	h := NewCORS(nil)(teapotHandler)

	req := httptest.NewRequest(http.MethodGet, "/ping", nil)
	req.Header.Set("Origin", "https://app.example.com")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusTeapot {
		t.Errorf("status %d, want the app's answer", rec.Code)
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("Allow-Origin %q, want none", got)
	}
}
