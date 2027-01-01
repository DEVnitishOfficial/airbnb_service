package logging

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()
	var buf bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(contextHandler{slog.NewJSONHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug})}))
	t.Cleanup(func() { slog.SetDefault(prev) })
	return &buf
}

func TestCorrelationKeepsAValidIDAndPassesItOn(t *testing.T) {
	logs := captureLog(t)
	var seenHeader, seenCtx string
	h := Correlation(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenHeader, seenCtx = r.Header.Get(CorrelationHeader), CorrelationID(r.Context())
		w.WriteHeader(http.StatusCreated)
	}))
	req := httptest.NewRequest(http.MethodPost, "/bookings", nil)
	req.Header.Set(CorrelationHeader, "abc-123-def")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if seenHeader != "abc-123-def" || seenCtx != "abc-123-def" || rec.Header().Get(CorrelationHeader) != "abc-123-def" {
		t.Fatalf("header %q ctx %q response %q", seenHeader, seenCtx, rec.Header().Get(CorrelationHeader))
	}
	var line map[string]any
	if err := json.Unmarshal(logs.Bytes(), &line); err != nil {
		t.Fatalf("log line is not JSON: %q", logs.String())
	}
	if line["correlationId"] != "abc-123-def" || line["status"] != float64(201) || line["path"] != "/bookings" {
		t.Fatalf("log line %v", line)
	}
}

func TestCorrelationReplacesAMissingOrUnsafeID(t *testing.T) {
	captureLog(t)
	for _, sent := range []string{"", "short", "has space in it", strings.Repeat("a", 65), "new\nline-injected"} {
		var got string
		h := Correlation(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { got = CorrelationID(r.Context()) }))
		req := httptest.NewRequest(http.MethodGet, "/ping", nil)
		req.Header.Set(CorrelationHeader, sent)
		h.ServeHTTP(httptest.NewRecorder(), req)
		if got == sent || !validID.MatchString(got) {
			t.Errorf("sent %q: got id %q, want a fresh valid one", sent, got)
		}
	}
}

func TestForwardSetsTheIDOnAnOutgoingCall(t *testing.T) {
	out, _ := http.NewRequestWithContext(WithCorrelationID(t.Context(), "abc-123-def"), http.MethodGet, "http://hotel/x", nil)
	Forward(out)
	if out.Header.Get(CorrelationHeader) != "abc-123-def" {
		t.Fatalf("outgoing header %q", out.Header.Get(CorrelationHeader))
	}
}

func logLines(t *testing.T, buf *bytes.Buffer) []map[string]any {
	t.Helper()
	var lines []map[string]any
	for _, raw := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		var line map[string]any
		if err := json.Unmarshal([]byte(raw), &line); err != nil {
			t.Fatalf("log line is not JSON: %q", raw)
		}
		lines = append(lines, line)
	}
	return lines
}

func TestAFailedRequestLogsItsCauseWithTheID(t *testing.T) {
	logs := captureLog(t)
	h := Correlation(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		slog.ErrorContext(r.Context(), "update failed", "err", "deadlock")
		RecordError(w, errors.New("db: deadlock\nforged line"))
		w.WriteHeader(http.StatusInternalServerError)
	}))
	req := httptest.NewRequest(http.MethodPut, "/permissions/1", nil)
	req.Header.Set(CorrelationHeader, "trace-0001")
	h.ServeHTTP(httptest.NewRecorder(), req)

	lines := logLines(t, logs)
	if len(lines) != 2 {
		t.Fatalf("want 2 log lines, got %d: %s", len(lines), logs)
	}
	for _, line := range lines {
		if line["correlationId"] != "trace-0001" {
			t.Errorf("line without the correlation id: %v", line)
		}
	}
	access := lines[1]
	if access["level"] != "ERROR" || access["err"] != "db: deadlockforged line" {
		t.Fatalf("access line %v", access)
	}
}

func TestRecordErrorIgnoresAPlainWriter(t *testing.T) {
	RecordError(httptest.NewRecorder(), errors.New("boom")) // must not panic
}
