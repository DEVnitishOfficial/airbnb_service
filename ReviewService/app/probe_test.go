package app

import (
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
)

func serveReady(t *testing.T, status int) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/ready" {
			http.NotFound(w, r)
			return
		}
		w.WriteHeader(status)
	}))
	t.Cleanup(srv.Close)
	_, port, err := net.SplitHostPort(srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	return port
}

func TestProbeReady(t *testing.T) {
	port := serveReady(t, http.StatusOK)
	for _, addr := range []string{":" + port, port} {
		if err := ProbeReady(addr); err != nil {
			t.Errorf("ProbeReady(%q) = %v, want nil", addr, err)
		}
	}
	if err := ProbeReady(":" + serveReady(t, http.StatusServiceUnavailable)); err == nil {
		t.Error("ProbeReady accepted a 503")
	}
}
