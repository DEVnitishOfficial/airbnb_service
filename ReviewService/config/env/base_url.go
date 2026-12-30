package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// AllowPlaintextEnv, set to true, allows http:// to hosts other than localhost.
// Calls to other services carry the internal token or the caller's JWT, so set
// it only where the network between services is private and trusted (for
// example a Docker network on a single host).
const AllowPlaintextEnv = "ALLOW_PLAINTEXT_SERVICE_URLS"

// GetBaseURL reads the base URL of another service from key, falling back to
// the local-development default when it is unset or empty. A value that isn't
// a plain http(s) URL is an error, so a typo stops the service at startup
// instead of failing every call. http:// is accepted for localhost, and for
// other hosts only with AllowPlaintextEnv=true. The result has no trailing slash.
func GetBaseURL(key string, fallback string) (string, error) {
	raw := fallback
	if v, ok := os.LookupEnv(key); ok && v != "" {
		raw = v
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("%s: invalid URL %q: %w", key, raw, err)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", fmt.Errorf("%s: URL %q must start with http:// or https://", key, raw)
	}
	if u.Host == "" {
		return "", fmt.Errorf("%s: URL %q has no host", key, raw)
	}
	if u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("%s: URL %q must be a plain base URL, without userinfo, query or fragment", key, raw)
	}
	if u.Scheme == "http" && !isLoopback(u.Hostname()) {
		allow, err := allowPlaintext()
		if err != nil {
			return "", err
		}
		if !allow {
			return "", fmt.Errorf("%s: URL %q uses http:// on a non-local host, which would send tokens in cleartext; "+
				"use https:// or set %s=true on a trusted private network", key, raw, AllowPlaintextEnv)
		}
	}
	return strings.TrimRight(raw, "/"), nil
}

// allowPlaintext reads AllowPlaintextEnv; unset or empty means false.
func allowPlaintext() (bool, error) {
	v := os.Getenv(AllowPlaintextEnv)
	if v == "" {
		return false, nil
	}
	allow, err := strconv.ParseBool(v)
	if err != nil {
		return false, fmt.Errorf("%s must be true or false: %w", AllowPlaintextEnv, err)
	}
	return allow, nil
}

// isLoopback reports whether host is this machine: localhost or a loopback IP.
func isLoopback(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
