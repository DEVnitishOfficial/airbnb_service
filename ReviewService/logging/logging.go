// Package logging sets up JSON logs and carries a correlation id through a
// request: from the caller (or generated here), into every log line about
// the request, and on to the services it calls.
package logging

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5/middleware"
)

// CorrelationHeader carries the id between the browser, the gateway and the services.
const CorrelationHeader = "X-Correlation-ID"

// An id from outside is kept only if it looks like one: short, and without
// characters that could break a log line or a header.
var validID = regexp.MustCompile(`^[A-Za-z0-9._:-]{8,64}$`)

type ctxKey struct{}

// Setup makes JSON on stdout the default log output, for slog and the log
// package alike. LOG_LEVEL picks the least severe level written: debug, info
// (default), warn or error.
func Setup() {
	var level slog.Level
	switch strings.ToLower(strings.TrimSpace(os.Getenv("LOG_LEVEL"))) {
	case "debug":
		level = slog.LevelDebug
	case "warn":
		level = slog.LevelWarn
	case "error":
		level = slog.LevelError
	default:
		level = slog.LevelInfo
	}
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: level})))
}

// WithCorrelationID returns ctx carrying id.
func WithCorrelationID(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, ctxKey{}, id)
}

// CorrelationID is the id ctx carries, or "".
func CorrelationID(ctx context.Context) string {
	id, _ := ctx.Value(ctxKey{}).(string)
	return id
}

// Forward copies the request context's correlation id onto an outgoing call.
func Forward(req *http.Request) {
	if id := CorrelationID(req.Context()); id != "" {
		req.Header.Set(CorrelationHeader, id)
	}
}

func newID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// Correlation keeps the caller's correlation id or makes one, puts it on the
// request (so a proxied request carries it on), the response and the context,
// and writes one log line per request. Probes are logged at debug level, so
// Docker's health checks do not flood the log.
func Correlation(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get(CorrelationHeader)
		if !validID.MatchString(id) {
			id = newID()
		}
		r.Header.Set(CorrelationHeader, id)
		w.Header().Set(CorrelationHeader, id)
		r = r.WithContext(WithCorrelationID(r.Context(), id))

		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		start := time.Now()
		next.ServeHTTP(ww, r)

		status := ww.Status()
		if status == 0 {
			status = http.StatusOK
		}
		level := slog.LevelInfo
		switch {
		case r.URL.Path == "/health" || r.URL.Path == "/ready":
			level = slog.LevelDebug
		case status >= 500:
			level = slog.LevelError
		}
		slog.Log(r.Context(), level, "request",
			"correlationId", id,
			"method", r.Method,
			"path", r.URL.Path,
			"status", status,
			"durationMs", time.Since(start).Milliseconds(),
		)
	})
}
