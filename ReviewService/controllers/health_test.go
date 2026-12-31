package controllers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakePinger struct{ err error }

func (f fakePinger) PingContext(context.Context) error { return f.err }

func TestHealthAnswersWithoutTheDatabase(t *testing.T) {
	rec := httptest.NewRecorder()
	HealthHandler(rec, httptest.NewRequest(http.MethodGet, "/health", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
}

func TestReadyReportsTheDatabase(t *testing.T) {
	tests := []struct {
		name   string
		err    error
		status int
		check  string
	}{
		{"database answers", nil, http.StatusOK, `"database":"ok"`},
		{"database down", errors.New("dial tcp 10.0.0.7:3306: connection refused"), http.StatusServiceUnavailable, `"database":"failed"`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			ReadyHandler(fakePinger{tt.err})(rec, httptest.NewRequest(http.MethodGet, "/ready", nil))
			if rec.Code != tt.status {
				t.Fatalf("status = %d, want %d", rec.Code, tt.status)
			}
			body := rec.Body.String()
			if !strings.Contains(body, tt.check) {
				t.Errorf("body %s lacks %s", body, tt.check)
			}
			if strings.Contains(body, "10.0.0.7") {
				t.Errorf("body leaks the error: %s", body)
			}
		})
	}
}
