package config

import (
	"fmt"
	"net/url"
	"os"
	"strings"
)

// GetBaseURL reads the base URL of another service from key, falling back to
// the local-development default when it is unset or empty. A value that isn't
// a plain http(s) URL is an error, so a typo stops the service at startup
// instead of failing every call. The result has no trailing slash.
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
	return strings.TrimRight(raw, "/"), nil
}
