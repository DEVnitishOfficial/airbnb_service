package gateway

import (
	"fmt"
	"net/url"
	"os"
)

// Upstreams are the base URLs of the services the gateway forwards to.
type Upstreams struct {
	Hotel   string
	Booking string
	Review  string
}

// Environment variables that set each upstream, and the local-development
// default used when one is unset. In Docker or production each is set to the
// service's own address (for example http://hotel-service:3001).
const (
	HotelURLEnv   = "HOTEL_SERVICE_URL"
	BookingURLEnv = "BOOKING_SERVICE_URL"
	ReviewURLEnv  = "REVIEW_SERVICE_URL"

	DefaultHotelURL   = "http://localhost:3001"
	DefaultBookingURL = "http://localhost:3005"
	DefaultReviewURL  = "http://localhost:8081"
)

// UpstreamsFromEnv reads each service's base URL, falling back to the local
// default, and rejects a value that isn't a usable http(s) base URL, so a typo
// stops the gateway at startup instead of failing every forwarded request.
func UpstreamsFromEnv() (Upstreams, error) {
	u := Upstreams{
		Hotel:   envOr(HotelURLEnv, DefaultHotelURL),
		Booking: envOr(BookingURLEnv, DefaultBookingURL),
		Review:  envOr(ReviewURLEnv, DefaultReviewURL),
	}
	for name, value := range map[string]string{
		HotelURLEnv:   u.Hotel,
		BookingURLEnv: u.Booking,
		ReviewURLEnv:  u.Review,
	} {
		if err := validateBaseURL(value); err != nil {
			return Upstreams{}, fmt.Errorf("%s: %w", name, err)
		}
	}
	return u, nil
}

func envOr(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}

func validateBaseURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("invalid URL %q: %w", raw, err)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("URL %q must start with http:// or https://", raw)
	}
	if u.Host == "" {
		return fmt.Errorf("URL %q has no host", raw)
	}
	if u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return fmt.Errorf("URL %q must be a plain base URL, without credentials, query or fragment", raw)
	}
	return nil
}
