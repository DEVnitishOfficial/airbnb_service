package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"
)

func TestFetchUsersByIdsCallsTheConfiguredAuthService(t *testing.T) {
	var gotPath, gotAuth, gotToken string
	var gotIDs []int64
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth, gotToken = r.URL.Path, r.Header.Get("Authorization"), r.Header.Get("X-Internal-Token")
		_ = json.NewDecoder(r.Body).Decode(&gotIDs)
		_, _ = w.Write([]byte(`{"data":{"7":{"id":7}}}`))
	}))
	t.Cleanup(server.Close)

	previous := authServiceURL
	SetAuthServiceURL(server.URL)
	t.Cleanup(func() { SetAuthServiceURL(previous) })

	SetInternalToken("service-token")
	t.Cleanup(func() { SetInternalToken("") })

	users, err := FetchUsersByIds(context.Background(), []int64{7})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// The service authenticates as itself; no user token is involved, so the
	// lookup works for guests reading a hotel's reviews.
	if gotPath != "/getbulkinfobyids" || gotToken != "service-token" || gotAuth != "" || len(gotIDs) != 1 || gotIDs[0] != 7 {
		t.Fatalf("request: path=%q token=%q auth=%q ids=%v", gotPath, gotToken, gotAuth, gotIDs)
	}
	if len(users) != 1 {
		t.Fatalf("got %d users, want 1", len(users))
	}
}

// stalledAuthService accepts requests and never answers until the test ends.
func stalledAuthService(t *testing.T) {
	t.Helper()
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(server.Close)
	t.Cleanup(func() { close(release) }) // runs first, so Close does not wait forever

	previous := authServiceURL
	SetAuthServiceURL(server.URL)
	t.Cleanup(func() { SetAuthServiceURL(previous) })
}

func TestFetchUsersByIdsGivesUpOnAStalledAuthService(t *testing.T) {
	stalledAuthService(t)
	previous := authClient
	authClient = &http.Client{Timeout: 100 * time.Millisecond}
	t.Cleanup(func() { authClient = previous })

	start := time.Now()
	if _, err := FetchUsersByIds(context.Background(), []int64{7}); err == nil {
		t.Fatal("expected a timeout error")
	}
	if elapsed := time.Since(start); elapsed > 5*time.Second {
		t.Fatalf("took %v, the timeout did not apply", elapsed)
	}
}

func TestFetchUsersByIdsStopsWhenTheCallerGoesAway(t *testing.T) {
	stalledAuthService(t)
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	start := time.Now()
	_, err := FetchUsersByIds(ctx, []int64{7})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want the caller's context error", err)
	}
	if elapsed := time.Since(start); elapsed > 5*time.Second {
		t.Fatalf("took %v, cancellation did not reach the request", elapsed)
	}
}

func TestAuthClientHasATimeout(t *testing.T) {
	if authClient.Timeout != AuthRequestTimeout || AuthRequestTimeout <= 0 {
		t.Fatalf("auth client timeout = %v, want %v", authClient.Timeout, AuthRequestTimeout)
	}
}

func TestFetchUsersByIdsWithNoIdsMakesNoCall(t *testing.T) {
	called := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		w.WriteHeader(http.StatusBadRequest) // what the gateway answers for []
	}))
	t.Cleanup(server.Close)
	previous := authServiceURL
	SetAuthServiceURL(server.URL)
	t.Cleanup(func() { SetAuthServiceURL(previous) })

	users, err := FetchUsersByIds(context.Background(), nil)
	if err != nil || len(users) != 0 || called {
		t.Fatalf("users=%v err=%v called=%v, want none, no error, no call", users, err, called)
	}
}

func TestFetchUsersByIdsSplitsLargeListsIntoBatches(t *testing.T) {
	var batches []int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var ids []int64
		_ = json.NewDecoder(r.Body).Decode(&ids)
		if len(ids) == 0 || len(ids) > MaxIdsPerLookup {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		batches = append(batches, len(ids))
		data := map[string]map[string]int64{}
		for _, id := range ids {
			data[strconv.FormatInt(id, 10)] = map[string]int64{"id": id}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"data": data})
	}))
	t.Cleanup(server.Close)
	previous := authServiceURL
	SetAuthServiceURL(server.URL)
	t.Cleanup(func() { SetAuthServiceURL(previous) })

	ids := make([]int64, 250)
	for i := range ids {
		ids[i] = int64(i + 1)
	}
	users, err := FetchUsersByIds(context.Background(), ids)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(users) != 250 || len(batches) != 3 || batches[0] != 100 || batches[2] != 50 {
		t.Fatalf("got %d users in batches %v, want 250 in [100 100 50]", len(users), batches)
	}
}
