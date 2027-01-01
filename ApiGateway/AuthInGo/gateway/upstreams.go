package gateway

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// Upstreams are the base URLs of the services the gateway forwards to.
type Upstreams struct {
	Hotel   string
	Booking string
	Review  string
	// Notification is called by the gateway itself (welcome mails), never proxied
	Notification string
}

// Environment variables that set each upstream, and the local-development
// default used when one is unset. In Docker or production each is set to the
// service's own address (for example https://hotel-service:3001).
const (
	HotelURLEnv        = "HOTEL_SERVICE_URL"
	BookingURLEnv      = "BOOKING_SERVICE_URL"
	ReviewURLEnv       = "REVIEW_SERVICE_URL"
	NotificationURLEnv = "NOTIFICATION_SERVICE_URL"

	// AllowPlaintextEnv, set to true, allows http:// upstreams on hosts other
	// than localhost. Forwarded requests carry the caller's JWT and the internal
	// token, so set it only where the network between services is private and
	// trusted (for example a Docker network on a single host).
	AllowPlaintextEnv = "ALLOW_PLAINTEXT_SERVICE_URLS"

	DefaultHotelURL        = "http://localhost:3001"
	DefaultBookingURL      = "http://localhost:3005"
	DefaultReviewURL       = "http://localhost:8081"
	DefaultNotificationURL = "http://localhost:3003"
)

// UpstreamsFromEnv reads each service's base URL, falling back to the local
// default, and rejects a value the gateway can't safely forward to, so a
// mistake stops the gateway at startup instead of breaking every request.
func UpstreamsFromEnv() (Upstreams, error) {
	allowPlaintext, err := strconv.ParseBool(envOr(AllowPlaintextEnv, "false"))
	if err != nil {
		return Upstreams{}, fmt.Errorf("%s must be true or false: %w", AllowPlaintextEnv, err)
	}

	var u Upstreams
	for _, f := range []struct {
		env, fallback string
		dst           *string
	}{
		{HotelURLEnv, DefaultHotelURL, &u.Hotel},
		{BookingURLEnv, DefaultBookingURL, &u.Booking},
		{ReviewURLEnv, DefaultReviewURL, &u.Review},
		{NotificationURLEnv, DefaultNotificationURL, &u.Notification},
	} {
		origin, err := parseOrigin(envOr(f.env, f.fallback), allowPlaintext)
		if err != nil {
			return Upstreams{}, fmt.Errorf("%s: %w", f.env, err)
		}
		*f.dst = origin
	}
	return u, nil
}

func envOr(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}

// parseOrigin accepts only scheme://host[:port], optionally with one trailing
// slash, which is dropped. The proxy appends the request path to the target,
// so a target path would be duplicated or produce "//" in forwarded paths.
func parseOrigin(raw string, allowPlaintext bool) (string, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("invalid URL %q: %w", raw, err)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", fmt.Errorf("URL %q must start with http:// or https://", raw)
	}
	if u.Host == "" {
		return "", fmt.Errorf("URL %q has no host", raw)
	}
	if u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("URL %q must be a plain base URL, without userinfo, query or fragment", raw)
	}
	if strings.TrimRight(u.Path, "/") != "" {
		return "", fmt.Errorf("URL %q must not have a path: give only scheme, host and port", raw)
	}
	if u.Scheme == "http" && !isLoopback(u.Hostname()) && !allowPlaintext {
		return "", fmt.Errorf("URL %q uses http:// on a non-local host, which would send tokens in cleartext; "+
			"use https:// or set %s=true on a trusted private network", raw, AllowPlaintextEnv)
	}
	return u.Scheme + "://" + u.Host, nil
}

// isLoopback reports whether host is this machine: localhost or a loopback IP.
func isLoopback(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
