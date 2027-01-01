package utils

import (
	"AuthInGo/logging"
	"AuthInGo/requestctx"
	"AuthInGo/servicetoken"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// proxyThrough sends req through ProxyToService and returns the headers the
// backend received.
func proxyThrough(t *testing.T, req *http.Request) http.Header {
	t.Helper()
	return proxyThroughWithToken(t, req, "")
}

func proxyThroughWithToken(t *testing.T, req *http.Request, internalToken string) http.Header {
	t.Helper()
	var got http.Header
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r.Header.Clone()
	}))
	t.Cleanup(backend.Close)

	ProxyToService(backend.URL, "/svc", internalToken)(httptest.NewRecorder(), req)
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

func TestClientEmailIsReplacedByTokenEmail(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/svc/x", nil)
	req.Header.Set("X-User-Email", "victim@example.com")
	req = req.WithContext(requestctx.WithUser(req.Context(), "7", "u@example.com"))

	if got := proxyThrough(t, req).Values("X-User-Email"); len(got) != 1 || got[0] != "u@example.com" {
		t.Fatalf("backend X-User-Email = %v, want [u@example.com]", got)
	}

	anon := httptest.NewRequest(http.MethodGet, "/svc/x", nil)
	anon.Header.Set("X-User-Email", "victim@example.com")
	if got := proxyThrough(t, anon).Values("X-User-Email"); len(got) != 0 {
		t.Fatalf("backend X-User-Email without a token user = %v, want none", got)
	}
}

func TestInternalTokenIsSetForOwnServices(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/svc/things", nil)
	req.Header.Set(servicetoken.Header, "forged-by-client")

	got := proxyThroughWithToken(t, req, "the-real-internal-token")
	if v := got.Values(servicetoken.Header); len(v) != 1 || v[0] != "the-real-internal-token" {
		t.Fatalf("backend %s = %v, want only the gateway's token", servicetoken.Header, v)
	}
}

func TestInternalTokenNeverReachesThirdParties(t *testing.T) {
	// A third-party target is proxied with no token: a client-sent value is
	// dropped and nothing is added.
	req := httptest.NewRequest(http.MethodGet, "/svc/things", nil)
	req.Header.Set(servicetoken.Header, "forged-by-client")

	if v := proxyThrough(t, req).Values(servicetoken.Header); len(v) != 0 {
		t.Fatalf("backend %s = %v, want none", servicetoken.Header, v)
	}
}

// The correlation id the gateway put on the request reaches the service, so
// its log lines can be matched with the gateway's.
func TestCorrelationIDReachesTheService(t *testing.T) {
	var got http.Header
	backend := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { got = r.Header.Clone() }))
	t.Cleanup(backend.Close)

	h := logging.Correlation(ProxyToService(backend.URL, "/svc", "token"))
	req := httptest.NewRequest(http.MethodGet, "/svc/things", nil)
	req.Header.Set(logging.CorrelationHeader, "trace-0001")
	h.ServeHTTP(httptest.NewRecorder(), req)

	if v := got.Get(logging.CorrelationHeader); v != "trace-0001" {
		t.Fatalf("backend %s = %q, want trace-0001", logging.CorrelationHeader, v)
	}
}

func TestAnUnreachableServiceAnswers502WithoutDetails(t *testing.T) {
	down := httptest.NewServer(http.NotFoundHandler())
	down.Close() // nothing listens at its address any more

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/hotelService/api/v1/hotels", nil)
	logging.Correlation(ProxyToService(down.URL, "/hotelService", "")).ServeHTTP(rec, req)

	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status %d, want 502", rec.Code)
	}
	var body ErrorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || body.Success || body.Error.Details != "" {
		t.Fatalf("body %q", rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "127.0.0.1") {
		t.Fatalf("502 leaks the upstream address: %s", rec.Body.String())
	}
}

func TestASlowServiceAnswers504BeforeTheServerTimeout(t *testing.T) {
	old := upstreamTimeout
	upstreamTimeout = 50 * time.Millisecond
	t.Cleanup(func() { upstreamTimeout = old })

	release := make(chan struct{})
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(func() { close(release); slow.Close() })

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/bookingService/api/v1/booking", nil)
	start := time.Now()
	logging.Correlation(ProxyToService(slow.URL, "/bookingService", "")).ServeHTTP(rec, req)

	if rec.Code != http.StatusGatewayTimeout {
		t.Fatalf("status %d, want 504", rec.Code)
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Fatalf("took %v, the deadline did not apply", took)
	}
	var body ErrorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil || body.Success || body.Error.Code != "UNAVAILABLE" || body.Error.Details != "" {
		t.Fatalf("body %q", rec.Body.String())
	}
}
