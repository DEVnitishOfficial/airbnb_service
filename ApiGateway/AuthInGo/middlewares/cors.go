package middlewares

import (
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/go-chi/cors"
)

// CORSOriginsEnv lists the browser origins allowed to call the gateway, comma
// separated, for example "https://app.example.com,http://localhost:5173".
// Unset or empty, the gateway sends no CORS headers and browsers only allow
// same-origin calls.
const CORSOriginsEnv = "CORS_ALLOWED_ORIGINS"

// corsMaxAgeSeconds is how long a browser may cache a preflight answer.
const corsMaxAgeSeconds = 600

// CORSFromEnv builds the CORS middleware from CORS_ALLOWED_ORIGINS. A malformed
// origin is an error, so a typo stops the gateway at startup instead of
// silently blocking the frontend.
func CORSFromEnv() (func(http.Handler) http.Handler, error) {
	origins, err := ParseCORSOrigins(os.Getenv(CORSOriginsEnv))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", CORSOriginsEnv, err)
	}
	return NewCORS(origins), nil
}

// NewCORS allows exactly the given origins. With none, it changes nothing.
//
// Credentials stay off: the API authenticates with a bearer token in the
// Authorization header, not cookies, so browsers never need to attach cookies.
func NewCORS(origins []string) func(http.Handler) http.Handler {
	if len(origins) == 0 {
		return func(next http.Handler) http.Handler { return next }
	}
	return cors.Handler(cors.Options{
		AllowedOrigins: origins,
		AllowedMethods: []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete},
		AllowedHeaders: []string{"Authorization", "Content-Type", "X-Correlation-ID"},
		// Lets the frontend read the id, to show it with an error or report it
		ExposedHeaders:   []string{"X-Correlation-ID"},
		AllowCredentials: false,
		MaxAge:           corsMaxAgeSeconds,
	})
}

// ParseCORSOrigins splits a comma-separated list and checks each entry is a
// plain origin: scheme://host[:port], https unless the host is this machine.
// "*" is refused: the allow-list is the point.
func ParseCORSOrigins(raw string) ([]string, error) {
	var origins []string
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		origin, err := parseCORSOrigin(part)
		if err != nil {
			return nil, err
		}
		origins = append(origins, origin)
	}
	return origins, nil
}

func parseCORSOrigin(raw string) (string, error) {
	if raw == "*" {
		return "", fmt.Errorf("%q is not allowed: list each frontend origin", raw)
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("invalid origin %q: %w", raw, err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("origin %q must start with http:// or https://", raw)
	}
	if u.Host == "" || strings.Contains(u.Host, "*") {
		return "", fmt.Errorf("origin %q must name one host", raw)
	}
	if u.User != nil || u.RawQuery != "" || u.Fragment != "" || strings.TrimRight(u.Path, "/") != "" {
		return "", fmt.Errorf("origin %q must be only scheme, host and port, like https://app.example.com", raw)
	}
	if scheme == "http" && !isLocalHost(u.Hostname()) {
		return "", fmt.Errorf("origin %q uses http:// on a non-local host; a frontend served over http would "+
			"expose its users' tokens, so serve it over https", raw)
	}
	// Browsers send the Origin header in lowercase, without a trailing slash.
	return scheme + "://" + strings.ToLower(u.Host), nil
}

// isLocalHost reports whether host is this machine: localhost or a loopback IP.
func isLocalHost(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
