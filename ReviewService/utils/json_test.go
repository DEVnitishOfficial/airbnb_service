package utils

import (
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestErrorEnvelope(t *testing.T) {
	rec := httptest.NewRecorder()
	WriteJsonErrorResponse(rec, 404, "Review not found", errors.New("no review 9"))
	want := `{"success":false,"message":"Review not found","error":{"code":"NOT_FOUND","details":"no review 9"}}`
	if got := strings.TrimSpace(rec.Body.String()); got != want {
		t.Fatalf("body = %s\nwant   %s", got, want)
	}
}

func TestServerErrorsDoNotLeakDetails(t *testing.T) {
	rec := httptest.NewRecorder()
	WriteJsonErrorResponse(rec, 500, "internal error", errors.New("dial tcp 10.0.0.5:3306: refused"))
	if body := rec.Body.String(); strings.Contains(body, "10.0.0.5") || !strings.Contains(body, `"code":"INTERNAL_ERROR"`) {
		t.Fatalf("body = %s", body)
	}
}
