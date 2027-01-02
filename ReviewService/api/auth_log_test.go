package api

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestFetchUsersByIdsDoesNotLogTheToken(t *testing.T) {
	const token = "secret-service-token-value"
	SetInternalToken(token)
	t.Cleanup(func() { SetInternalToken("") })
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"data":{"7":{"id":7,"username":"alice"}}}`))
	}))
	t.Cleanup(server.Close)

	previous := authServiceURL
	SetAuthServiceURL(server.URL)
	t.Cleanup(func() { SetAuthServiceURL(previous) })

	var err error
	out := captureStdout(t, func() {
		_, err = FetchUsersByIds(context.Background(), []int64{7})
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if strings.Contains(out, token) {
		t.Errorf("the token reached stdout: %q", out)
	}
}

// captureStdout runs fn and returns everything it printed.
func captureStdout(t *testing.T, fn func()) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	orig := os.Stdout
	os.Stdout = w
	defer func() { os.Stdout = orig }()

	fn()

	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	out, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}
