package middlewares

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func limitedHandler(t *testing.T, perMinute, authPerMinute int, proxies string) (http.Handler, *RateLimits) {
	t.Helper()
	nets, err := ParseTrustedProxies(proxies)
	if err != nil {
		t.Fatal(err)
	}
	l, err := NewRateLimits(perMinute, authPerMinute, nets)
	if err != nil {
		t.Fatal(err)
	}
	return l.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})), l
}

func hit(h http.Handler, method, path, remote, xff string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, nil)
	req.RemoteAddr = remote
	if xff != "" {
		req.Header.Set("X-Forwarded-For", xff)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestSignInHasAStricterLimitThanOtherRoutes(t *testing.T) {
	h, _ := limitedHandler(t, 100, 3, "")
	for i := 0; i < 3; i++ {
		if rec := hit(h, http.MethodPost, "/signin", "1.2.3.4:5000", ""); rec.Code != http.StatusOK {
			t.Fatalf("sign-in %d: %d, want 200", i+1, rec.Code)
		}
	}
	rec := hit(h, http.MethodPost, "/signin", "1.2.3.4:5000", "")
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") != "20" {
		t.Fatalf("4th sign-in: %d, Retry-After %q; want 429 and 20", rec.Code, rec.Header().Get("Retry-After"))
	}
	// Browsing is not blocked by the sign-in limit
	if rec := hit(h, http.MethodGet, "/hotelService/api/v1/hotels", "1.2.3.4:5000", ""); rec.Code != http.StatusOK {
		t.Fatalf("other route after the sign-in limit: %d, want 200", rec.Code)
	}
}

func TestGeneralLimitIsPerClient(t *testing.T) {
	h, _ := limitedHandler(t, 2, 2, "")
	for i := 0; i < 2; i++ {
		hit(h, http.MethodGet, "/ping", "1.1.1.1:1", "")
	}
	if rec := hit(h, http.MethodGet, "/ping", "1.1.1.1:1", ""); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("3rd request: %d, want 429", rec.Code)
	}
	if rec := hit(h, http.MethodGet, "/ping", "2.2.2.2:1", ""); rec.Code != http.StatusOK {
		t.Fatalf("another client: %d, want 200", rec.Code)
	}
}

func TestForwardedForIsBelievedOnlyFromATrustedProxy(t *testing.T) {
	h, _ := limitedHandler(t, 1, 1, "10.0.0.0/8")

	// Through the proxy: each real client has its own budget
	if rec := hit(h, http.MethodGet, "/ping", "10.0.0.2:1", "203.0.113.7"); rec.Code != http.StatusOK {
		t.Fatalf("client A: %d", rec.Code)
	}
	if rec := hit(h, http.MethodGet, "/ping", "10.0.0.2:1", "203.0.113.8"); rec.Code != http.StatusOK {
		t.Fatalf("client B behind the same proxy: %d, want 200", rec.Code)
	}
	// A client cannot dodge its limit by writing its own X-Forwarded-For entry:
	// only the hop the proxy appended (the rightmost) counts.
	if rec := hit(h, http.MethodGet, "/ping", "10.0.0.2:1", "198.51.100.1, 203.0.113.7"); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("spoofed left entry: %d, want 429 (still client A)", rec.Code)
	}
	// Not from a trusted proxy: the header is ignored and the peer is the client
	if rec := hit(h, http.MethodGet, "/ping", "198.51.100.9:1", "1.1.1.1"); rec.Code != http.StatusOK {
		t.Fatalf("direct client: %d", rec.Code)
	}
	if rec := hit(h, http.MethodGet, "/ping", "198.51.100.9:1", "2.2.2.2"); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("direct client changing X-Forwarded-For: %d, want 429", rec.Code)
	}
}

func TestIdleClientsAreForgotten(t *testing.T) {
	now := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	s := newLimiterSet(10, func() time.Time { return now })
	s.allow("1.1.1.1")
	now = now.Add(visitorIdleTTL + time.Minute)
	s.allow("2.2.2.2") // triggers the sweep
	if _, ok := s.visitors["1.1.1.1"]; ok || len(s.visitors) != 1 {
		t.Fatalf("visitors = %d, want only the recent client", len(s.visitors))
	}
}

func TestRateLimitConfigRejectsBadValues(t *testing.T) {
	t.Setenv("RATE_LIMIT_PER_MINUTE", "0")
	if _, err := RateLimitsFromEnv(); err == nil {
		t.Fatal("RATE_LIMIT_PER_MINUTE=0 accepted")
	}
	t.Setenv("RATE_LIMIT_PER_MINUTE", "")
	t.Setenv("TRUSTED_PROXIES", "10.0.0.0/8, not-an-ip")
	if _, err := RateLimitsFromEnv(); err == nil {
		t.Fatal("bad TRUSTED_PROXIES accepted")
	}
}

func TestServiceCallsAreNotCounted(t *testing.T) {
	h, l := limitedHandler(t, 1, 1, "")
	l.ExemptServices("service-secret")
	send := func(token string) int {
		req := httptest.NewRequest(http.MethodPost, "/getbulkinfobyids", nil)
		req.RemoteAddr = "10.0.0.5:4000"
		if token != "" {
			req.Header.Set("X-Internal-Token", token)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec.Code
	}
	for i := 0; i < 5; i++ {
		if code := send("service-secret"); code != http.StatusOK {
			t.Fatalf("service call %d: %d, want 200", i+1, code)
		}
	}
	// A wrong token is an ordinary client: it is counted, and limited
	if code := send("guess"); code != http.StatusOK {
		t.Fatalf("first call with a wrong token: %d, want 200", code)
	}
	if code := send("guess"); code != http.StatusTooManyRequests {
		t.Fatalf("second call with a wrong token: %d, want 429", code)
	}
}
