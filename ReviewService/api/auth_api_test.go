package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestFetchUsersByIdsCallsTheConfiguredAuthService(t *testing.T) {
	var gotPath, gotAuth string
	var gotIDs []int64
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth = r.URL.Path, r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&gotIDs)
		_, _ = w.Write([]byte(`{"data":{"7":{"id":7}}}`))
	}))
	t.Cleanup(server.Close)

	previous := authServiceURL
	SetAuthServiceURL(server.URL)
	t.Cleanup(func() { SetAuthServiceURL(previous) })

	users, err := FetchUsersByIds([]int64{7}, "Bearer abc")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if gotPath != "/getbulkinfobyids" || gotAuth != "Bearer abc" || len(gotIDs) != 1 || gotIDs[0] != 7 {
		t.Fatalf("request: path=%q auth=%q ids=%v", gotPath, gotAuth, gotIDs)
	}
	if len(users) != 1 {
		t.Fatalf("got %d users, want 1", len(users))
	}
}
