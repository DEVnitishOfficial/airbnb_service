package utils

import (
	"AuthInGo/requestctx"
	"net/http"
	"net/http/httptest"
	"testing"
)

// proxyThrough sends req through ProxyToService and returns the headers the
// backend received.
func proxyThrough(t *testing.T, req *http.Request) http.Header {
	t.Helper()
	var got http.Header
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r.Header.Clone()
	}))
	t.Cleanup(backend.Close)

	ProxyToService(backend.URL, "/svc")(httptest.NewRecorder(), req)
	if got == nil {
		t.Fatal("backend was not called")
	}
	return got
}

func TestClientUserIDIsReplacedByTokenUser(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/svc/things", nil)
	req.Header.Set("X-User-ID", "999")
	req = req.WithContext(requestctx.WithUser(req.Context(), "7", "u@example.com"))

	if got := proxyThrough(t, req).Values("X-User-ID"); len(got) != 1 || got[0] != "7" {
		t.Fatalf("backend X-User-ID = %v, want [7]", got)
	}
}

func TestClientUserIDIsDroppedWithoutTokenUser(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/svc/things", nil)
	req.Header.Set("X-User-ID", "999")
	req.Header.Add("X-User-ID", "1000")

	if got := proxyThrough(t, req).Values("X-User-ID"); len(got) != 0 {
		t.Fatalf("backend X-User-ID = %v, want none", got)
	}
}
