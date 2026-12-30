package gateway

import (
	"strings"
	"testing"
)

func TestUpstreamsFromEnvUsesLocalDefaults(t *testing.T) {
	t.Setenv(HotelURLEnv, "")
	t.Setenv(BookingURLEnv, "")
	t.Setenv(ReviewURLEnv, "")

	u, err := UpstreamsFromEnv()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := Upstreams{Hotel: DefaultHotelURL, Booking: DefaultBookingURL, Review: DefaultReviewURL}
	if u != want {
		t.Fatalf("got %+v, want %+v", u, want)
	}
}

func TestUpstreamsFromEnvReadsEachService(t *testing.T) {
	t.Setenv(HotelURLEnv, "http://hotel-service:3001")
	t.Setenv(BookingURLEnv, "http://booking-service:3005")
	t.Setenv(ReviewURLEnv, "https://review.internal")

	u, err := UpstreamsFromEnv()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := Upstreams{
		Hotel:   "http://hotel-service:3001",
		Booking: "http://booking-service:3005",
		Review:  "https://review.internal",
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

func TestUpstreamsFromEnvRejectsBadURLs(t *testing.T) {
	cases := map[string]string{
		"no scheme":    "hotel-service:3001",
		"wrong scheme": "ftp://hotel-service",
		"no host":      "http://",
		"userinfo":     "http://someone@hotel-service",
		"query":        "http://hotel-service?x=1",
		"unparseable":  "http://[::1",
	}
	for name, value := range cases {
		t.Run(name, func(t *testing.T) {
			t.Setenv(HotelURLEnv, value)
			t.Setenv(BookingURLEnv, "")
			t.Setenv(ReviewURLEnv, "")

			_, err := UpstreamsFromEnv()
			if err == nil {
				t.Fatalf("%q was accepted", value)
			}
			if !strings.Contains(err.Error(), HotelURLEnv) {
				t.Fatalf("error %q does not name %s", err, HotelURLEnv)
			}
		})
	}
}
