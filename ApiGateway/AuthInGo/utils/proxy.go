package utils

import (
	"AuthInGo/requestctx"
	"AuthInGo/servicetoken"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"time"
)

// UpstreamTimeout bounds one proxied call, from dialing the service to the
// last byte of its answer. The server's WriteTimeout is set 2s above it:
// past WriteTimeout, Go closes the client's connection without a response,
// while the service may still finish the work. With this deadline the
// gateway gives up first and answers 504 in the usual envelope.
const UpstreamTimeout = 8 * time.Second

// upstreamTimeout is UpstreamTimeout, shortened by tests.
var upstreamTimeout = UpstreamTimeout

// ProxyToService forwards requests to targetBaseUrl with pathPrefix removed.
// internalToken is the shared service token: pass it only for our own
// services, and "" for a third-party target, which must never receive it.
func ProxyToService(targetBaseUrl string, pathPrefix string, internalToken string) http.HandlerFunc {

	target, err := url.Parse(targetBaseUrl)

	if err != nil {
		slog.Error("Error parsing target URL", "err", err)
		return nil
	}

	proxy := httputil.NewSingleHostReverseProxy(target)

	originalDirector := proxy.Director

	proxy.Director = func(r *http.Request) {
		originalDirector(r)

		r.URL.Host = target.Host
		r.URL.Path = target.Path + strings.TrimPrefix(r.URL.Path, pathPrefix) // here target.Path is usually empty unless targetBaseUrl has some path

		r.Host = target.Host

		// Services trust X-User-ID as the caller's identity, so a value sent
		// by the client is always dropped; only the verified token sets it.
		r.Header.Del("X-User-ID")
		if userId, ok := requestctx.UserID(r.Context()); ok {
			r.Header.Set("X-User-ID", userId)
		}
		// The same for the email the token was issued to (BookingService
		// mails the booking's status to it)
		r.Header.Del("X-User-Email")
		if email, ok := requestctx.Email(r.Context()); ok {
			r.Header.Set("X-User-Email", email)
		}

		// Services accept a request only with the internal token. A client's
		// copy is always dropped, and the real one is added only for our own
		// services, so the secret never leaves the system.
		r.Header.Del(servicetoken.Header)
		if internalToken != "" {
			r.Header.Set(servicetoken.Header, internalToken)
		}

	}

	// A service that can't be reached answers 502 in the usual envelope. The
	// cause goes to the request's access log line, with its correlation id,
	// and never to the client.
	proxy.ErrorHandler = func(w http.ResponseWriter, _ *http.Request, err error) {
		if errors.Is(err, context.DeadlineExceeded) {
			// The service may still complete the request, for example
			// create a booking, so the client must not assume it failed.
			_ = WriteJSONErrorResponse(w, http.StatusGatewayTimeout, "service timed out; the request may still complete", err)
			return
		}
		_ = WriteJSONErrorResponse(w, http.StatusBadGateway, "service unavailable", err)
	}

	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), upstreamTimeout)
		defer cancel()
		proxy.ServeHTTP(w, r.WithContext(ctx))
	}

}
