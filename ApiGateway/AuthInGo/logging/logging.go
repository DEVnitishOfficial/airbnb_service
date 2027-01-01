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
// (default), warn or error. Call it after the .env file is loaded, or a
// LOG_LEVEL set only there is missed.
//
// A *Context log call made with a request's context (slog.ErrorContext(ctx,
// ...)) gets the request's correlationId, so a failure deep in a request can
// be matched to it. Lines from the log package (log.Fatal at startup) are
// written at error level, so no LOG_LEVEL hides them.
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
	slog.SetDefault(slog.New(contextHandler{slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: level})}))
	slog.SetLogLoggerLevel(slog.LevelError)
}

// contextHandler adds the correlation id a record's context carries.
type contextHandler struct{ slog.Handler }

func (h contextHandler) Handle(ctx context.Context, r slog.Record) error {
	if id := CorrelationID(ctx); id != "" {
		r.AddAttrs(slog.String("correlationId", id))
	}
	return h.Handler.Handle(ctx, r)
}

func (h contextHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return contextHandler{h.Handler.WithAttrs(attrs)}
}

func (h contextHandler) WithGroup(name string) slog.Handler {
	return contextHandler{h.Handler.WithGroup(name)}
}

// oneLine drops line breaks, so a value from a request can't start a forged
// log line in a log reader that splits on them.
func oneLine(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(s, "\n", ""), "\r", "")
}

// recordingWriter remembers why a request failed, for its access log line.
type recordingWriter struct {
	middleware.WrapResponseWriter
	err error
}

// RecordError notes err as the reason the request failed; the request's
// access log line then carries it. Handlers call it where they answer 5xx, so
// every failed request has one error-level line with its correlation id and
// cause, whichever layer the error came from. It does nothing for a w that
// did not come through Correlation, or for a nil err.
func RecordError(w http.ResponseWriter, err error) {
	if rw, ok := w.(*recordingWriter); ok && err != nil && rw.err == nil {
		rw.err = err
	}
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

		ww := &recordingWriter{WrapResponseWriter: middleware.NewWrapResponseWriter(w, r.ProtoMajor)}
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
		attrs := []any{
			"method", oneLine(r.Method),
			"path", oneLine(r.URL.Path),
			"status", status,
			"durationMs", time.Since(start).Milliseconds(),
		}
		if ww.err != nil {
			attrs = append(attrs, "err", oneLine(ww.err.Error()))
		}
		// The context handler adds the correlation id.
		slog.Log(r.Context(), level, "request", attrs...)
	})
}
