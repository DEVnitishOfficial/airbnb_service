package middlewares

import (
	"AuthInGo/utils"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/time/rate"
)

// Defaults for the per-client limits. One page of the frontend makes several
// calls, so the general limit is generous; signing in and up are where guessing
// passwords or mass-creating accounts happens, so they are strict.
const (
	DefaultRateLimitPerMinute     = 100
	DefaultAuthRateLimitPerMinute = 10
	// A client not seen for this long is forgotten, so the map does not grow forever
	visitorIdleTTL = 10 * time.Minute
)

// Routes that get the strict limit as well as the general one
var authRoutes = map[string]bool{
	http.MethodPost + " /signin": true,
	http.MethodPost + " /signup": true,
}

// limiterSet holds one token bucket per client IP.
type limiterSet struct {
	mu        sync.Mutex
	perMinute int
	visitors  map[string]*visitor
	lastSweep time.Time
	now       func() time.Time
}

type visitor struct {
	limiter  *rate.Limiter
	lastSeen time.Time
}

func newLimiterSet(perMinute int, now func() time.Time) *limiterSet {
	return &limiterSet{perMinute: perMinute, visitors: map[string]*visitor{}, now: now, lastSweep: now()}
}

// allow takes one request from the client's bucket: perMinute requests a
// minute, refilled evenly, with a burst of the whole minute's allowance.
func (s *limiterSet) allow(ip string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	if now.Sub(s.lastSweep) > visitorIdleTTL {
		for key, v := range s.visitors {
			if now.Sub(v.lastSeen) > visitorIdleTTL {
				delete(s.visitors, key)
			}
		}
		s.lastSweep = now
	}
	v, ok := s.visitors[ip]
	if !ok {
		v = &visitor{limiter: rate.NewLimiter(rate.Every(time.Minute/time.Duration(s.perMinute)), s.perMinute)}
		s.visitors[ip] = v
	}
	v.lastSeen = now
	return v.limiter.AllowN(now, 1)
}

// retryAfter is how long until one more request is allowed, in whole seconds.
func (s *limiterSet) retryAfter() string {
	return strconv.Itoa(int(math.Ceil(60 / float64(s.perMinute))))
}

// RateLimits limits each client's requests: a general limit on every route and
// a strict one on sign-in and sign-up.
type RateLimits struct {
	general *limiterSet
	auth    *limiterSet
	// Proxies whose X-Forwarded-For is believed. Empty: the client is always the
	// direct peer, which is right when the gateway is reached directly.
	trustedProxies []*net.IPNet
	// Requests carrying this token come from our own services, not visitors
	serviceToken string
}

// ExemptServices lets requests that carry the internal service token through
// without counting them. They come from our own services on behalf of many
// visitors (ReviewService looking up reviewers' names for every hotel page),
// so a per-address limit would make unrelated visitors share one budget.
// Each visitor's own request is still limited where it enters the system.
func (l *RateLimits) ExemptServices(token string) {
	l.serviceToken = token
}

// NewRateLimits builds the limits; perMinute and authPerMinute must be positive.
func NewRateLimits(perMinute, authPerMinute int, trustedProxies []*net.IPNet) (*RateLimits, error) {
	if perMinute <= 0 || authPerMinute <= 0 {
		return nil, errors.New("rate limits must be positive")
	}
	return &RateLimits{
		general:        newLimiterSet(perMinute, time.Now),
		auth:           newLimiterSet(authPerMinute, time.Now),
		trustedProxies: trustedProxies,
	}, nil
}

// RateLimitsFromEnv reads RATE_LIMIT_PER_MINUTE, AUTH_RATE_LIMIT_PER_MINUTE and
// TRUSTED_PROXIES (comma-separated IPs or CIDRs of the proxies in front of the
// gateway). A malformed value is an error, so a typo stops startup.
func RateLimitsFromEnv() (*RateLimits, error) {
	perMinute, err := positiveIntEnv("RATE_LIMIT_PER_MINUTE", DefaultRateLimitPerMinute)
	if err != nil {
		return nil, err
	}
	authPerMinute, err := positiveIntEnv("AUTH_RATE_LIMIT_PER_MINUTE", DefaultAuthRateLimitPerMinute)
	if err != nil {
		return nil, err
	}
	proxies, err := ParseTrustedProxies(os.Getenv("TRUSTED_PROXIES"))
	if err != nil {
		return nil, err
	}
	return NewRateLimits(perMinute, authPerMinute, proxies)
}

func positiveIntEnv(key string, fallback int) (int, error) {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%s must be a positive whole number, got %q", key, raw)
	}
	return n, nil
}

// ParseTrustedProxies parses a comma-separated list of IPs and CIDRs.
func ParseTrustedProxies(raw string) ([]*net.IPNet, error) {
	var nets []*net.IPNet
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if !strings.Contains(part, "/") {
			ip := net.ParseIP(part)
			if ip == nil {
				return nil, fmt.Errorf("TRUSTED_PROXIES: %q is not an IP or CIDR", part)
			}
			bits := 32
			if ip.To4() == nil {
				bits = 128
			}
			part = fmt.Sprintf("%s/%d", ip, bits)
		}
		_, n, err := net.ParseCIDR(part)
		if err != nil {
			return nil, fmt.Errorf("TRUSTED_PROXIES: %q is not an IP or CIDR", part)
		}
		nets = append(nets, n)
	}
	return nets, nil
}

func (l *RateLimits) trusted(ip net.IP) bool {
	for _, n := range l.trustedProxies {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

// clientIP is the direct peer, unless that peer is a trusted proxy: then it is
// the nearest address in X-Forwarded-For that is not a trusted proxy. Entries
// further left can be written by the client, so they are never believed.
func (l *RateLimits) clientIP(r *http.Request) (string, error) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return "", err
	}
	peer := net.ParseIP(host)
	if peer == nil || !l.trusted(peer) {
		return host, nil
	}
	hops := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
	for i := len(hops) - 1; i >= 0; i-- {
		ip := net.ParseIP(strings.TrimSpace(hops[i]))
		if ip == nil {
			break
		}
		if !l.trusted(ip) {
			return ip.String(), nil
		}
	}
	return host, nil
}

// Middleware rejects a request over the client's limit with 429 and Retry-After.
func (l *RateLimits) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if fromService(l.serviceToken, r) {
			next.ServeHTTP(w, r)
			return
		}
		ip, err := l.clientIP(r)
		if err != nil {
			utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Unable to determine client address", err)
			return
		}
		limited := l.general
		ok := l.general.allow(ip)
		if ok && authRoutes[r.Method+" "+r.URL.Path] {
			limited = l.auth
			ok = l.auth.allow(ip)
		}
		if !ok {
			w.Header().Set("Retry-After", limited.retryAfter())
			utils.WriteJSONErrorResponse(w, http.StatusTooManyRequests, "Too many requests", errors.New("rate limit exceeded"))
			return
		}
		next.ServeHTTP(w, r)
	})
}
