package gateway

import (
	"AuthInGo/utils"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// clearUpstreamEnv starts each test from the defaults.
func clearUpstreamEnv(t *testing.T) {
	t.Helper()
	for _, k := range []string{HotelURLEnv, BookingURLEnv, ReviewURLEnv, NotificationURLEnv, AllowPlaintextEnv} {
		t.Setenv(k, "")
	}
}

func TestUpstreamsFromEnvUsesLocalDefaults(t *testing.T) {
	clearUpstreamEnv(t)

	u, err := UpstreamsFromEnv()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := Upstreams{Hotel: DefaultHotelURL, Booking: DefaultBookingURL, Review: DefaultReviewURL, Notification: DefaultNotificationURL}
	if u != want {
		t.Fatalf("got %+v, want %+v", u, want)
	}
}

func TestUpstreamsFromEnvReadsEachService(t *testing.T) {
	clearUpstreamEnv(t)
	t.Setenv(HotelURLEnv, "https://hotel-service:3001")
	t.Setenv(BookingURLEnv, "https://booking-service:3005/")
	t.Setenv(ReviewURLEnv, "https://review.internal")
	t.Setenv(NotificationURLEnv, "https://notification-service:3003")

	u, err := UpstreamsFromEnv()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := Upstreams{
		Hotel:        "https://hotel-service:3001",
		Booking:      "https://booking-service:3005", // trailing slash dropped
		Review:       "https://review.internal",
		Notification: "https://notification-service:3003",
	}
	if u != want {
		t.Fatalf("got %+v, want %+v", u, want)
	}

	// Each service's routes forward to its own upstream
	targets := map[string]string{}
	for _, svc := range DefaultServices(u) {
		targets[svc.Prefix] = svc.Target
	}
	if targets["/hotelService"] != want.Hotel || targets["/bookingService"] != want.Booking || targets["/reviewService"] != want.Review {
		t.Fatalf("routes forward to the wrong upstreams: %v", targets)
	}
}

func TestPlaintextToARemoteHostNeedsAnExplicitOptIn(t *testing.T) {
	clearUpstreamEnv(t)
	t.Setenv(HotelURLEnv, "http://hotel-service:3001")

	_, err := UpstreamsFromEnv()
	if err == nil || !strings.Contains(err.Error(), AllowPlaintextEnv) {
		t.Fatalf("http:// to a remote host was accepted without %s (err: %v)", AllowPlaintextEnv, err)
	}

	t.Setenv(AllowPlaintextEnv, "true")
	u, err := UpstreamsFromEnv()
	if err != nil || u.Hotel != "http://hotel-service:3001" {
		t.Fatalf("with %s=true: got %q, %v", AllowPlaintextEnv, u.Hotel, err)
	}
}

func TestPlaintextToThisMachineIsAllowed(t *testing.T) {
	for _, value := range []string{"http://localhost:3001", "http://127.0.0.1:3001", "http://[::1]:3001"} {
		t.Run(value, func(t *testing.T) {
			clearUpstreamEnv(t)
			t.Setenv(HotelURLEnv, value)
			if _, err := UpstreamsFromEnv(); err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}
}

func TestUpstreamsFromEnvRejectsBadValues(t *testing.T) {
	cases := map[string]string{
		"no scheme":    "hotel-service:3001",
		"wrong scheme": "ftp://hotel-service",
		"no host":      "http://",
		"userinfo":     "https://someone@hotel-service",
		"query":        "https://hotel-service?x=1",
		"base path":    "https://hotel-service/api/v1",
		"unparseable":  "http://[::1",
	}
	for name, value := range cases {
		t.Run(name, func(t *testing.T) {
			clearUpstreamEnv(t)
			t.Setenv(HotelURLEnv, value)

			_, err := UpstreamsFromEnv()
			if err == nil {
				t.Fatalf("%q was accepted", value)
			}
			if !strings.Contains(err.Error(), HotelURLEnv) {
				t.Fatalf("error %q does not name %s", err, HotelURLEnv)
			}
		})
	}

	t.Run("bad opt-in value", func(t *testing.T) {
		clearUpstreamEnv(t)
		t.Setenv(AllowPlaintextEnv, "yes please")
		if _, err := UpstreamsFromEnv(); err == nil {
			t.Fatal("a non-boolean opt-in was accepted")
		}
	})
}

// The configured URL goes through the real proxy: the service must receive the
// request path exactly once, with no "//", whether or not the URL ends in "/".
func TestConfiguredUpstreamForwardsTheExactPath(t *testing.T) {
	for _, suffix := range []string{"", "/"} {
		t.Run("suffix "+suffix, func(t *testing.T) {
			var gotPath string
			backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				gotPath = r.URL.Path
			}))
			t.Cleanup(backend.Close)

			clearUpstreamEnv(t)
			t.Setenv(HotelURLEnv, backend.URL+suffix) // httptest serves on 127.0.0.1
			u, err := UpstreamsFromEnv()
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}

			req := httptest.NewRequest(http.MethodGet, "/hotelService/api/v1/hotels/search", nil)
			utils.ProxyToService(u.Hotel, "/hotelService", "")(httptest.NewRecorder(), req)

			if gotPath != "/api/v1/hotels/search" {
				t.Fatalf("service received path %q, want /api/v1/hotels/search", gotPath)
			}
		})
	}
}
