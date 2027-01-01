package notify

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestSendPostsTheMailWithTheInternalToken(t *testing.T) {
	var got Mail
	var token string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/api/v1/emails" {
			t.Errorf("got %s %s", r.Method, r.URL.Path)
		}
		token = r.Header.Get("X-Internal-Token")
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()

	m := Mail{To: "ann@example.com", Subject: "Hi", TemplateID: "welcome", Params: map[string]any{"name": "Ann"}}
	if err := NewClient(srv.URL, "secret").Send(context.Background(), m); err != nil {
		t.Fatal(err)
	}
	if token != "secret" || got.To != "ann@example.com" || got.TemplateID != "welcome" || got.Params["name"] != "Ann" {
		t.Fatalf("token %q, mail %+v", token, got)
	}
}

func TestSendReportsARefusal(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
	}))
	defer srv.Close()
	if err := NewClient(srv.URL, "secret").Send(context.Background(), Mail{}); err == nil {
		t.Fatal("a 400 was reported as success")
	}
}

func TestSendWelcomeDoesNotWaitForNotificationService(t *testing.T) {
	release := make(chan struct{})
	received := make(chan Mail, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var m Mail
		_ = json.NewDecoder(r.Body).Decode(&m)
		received <- m
		<-release
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()
	defer close(release)

	start := time.Now()
	NewClient(srv.URL, "secret").SendWelcome("ann@example.com", "Ann")
	if d := time.Since(start); d > 100*time.Millisecond {
		t.Fatalf("SendWelcome blocked for %v", d)
	}
	select {
	case m := <-received:
		if m.TemplateID != "welcome" || m.Params["name"] != "Ann" {
			t.Fatalf("mail %+v", m)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("the welcome mail was never sent")
	}
}

func TestSendNeverFollowsARedirect(t *testing.T) {
	var leaked bool
	elsewhere := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		leaked = r.Header.Get("X-Internal-Token") != ""
		w.WriteHeader(http.StatusAccepted)
	}))
	defer elsewhere.Close()
	redirecting := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, elsewhere.URL+"/api/v1/emails", http.StatusTemporaryRedirect)
	}))
	defer redirecting.Close()

	err := NewClient(redirecting.URL, "secret").Send(context.Background(), Mail{To: "a@example.com", TemplateID: "welcome"})
	if err == nil {
		t.Fatal("a redirect counted as a queued mail")
	}
	if leaked {
		t.Fatal("the internal token followed the redirect")
	}
}
