package controllers

import (
	"ReviewService/models"
	"ReviewService/services"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

// hotelReviewsStub answers GetReviewsByHotelId and records the header it got.
type hotelReviewsStub struct {
	services.ReviewService
	gotAuth string
}

func (s *hotelReviewsStub) GetReviewsByHotelId(_ context.Context, _ string, authHeader string) ([]*models.ReviewWithUser, error) {
	s.gotAuth = authHeader
	return []*models.ReviewWithUser{}, nil
}

func TestGetReviewsByHotelIdForwardsButDoesNotLogTheToken(t *testing.T) {
	const token = "Bearer secret-jwt-value"
	stub := &hotelReviewsStub{}
	rc := NewReviewController(stub)

	req := httptest.NewRequest(http.MethodGet, "/reviews/hotel?hotelId=1", nil)
	req.Header.Set("Authorization", token)
	rec := httptest.NewRecorder()

	out := captureStdout(t, func() { rc.GetReviewsByHotelId(rec, req) })

	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	if stub.gotAuth != token {
		t.Errorf("forwarded %q, want %q", stub.gotAuth, token)
	}
	if strings.Contains(out, "secret-jwt-value") {
		t.Errorf("the token reached stdout: %q", out)
	}
}

// captureStdout runs fn and returns everything it printed.
func captureStdout(t *testing.T, fn func()) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	orig := os.Stdout
	os.Stdout = w
	defer func() { os.Stdout = orig }()

	fn()

	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	out, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

// A malformed ID is refused with 400 before anything is logged, so a value
// with a newline cannot forge a log line.
func TestIDQueryRejectsMalformedValuesWithoutLoggingThem(t *testing.T) {
	rc := NewReviewController(&hotelReviewsStub{})
	for _, raw := range []string{"1%0AFAKE%20log%20line", "abc", "0", "-3"} {
		req := httptest.NewRequest(http.MethodGet, "/reviews/hotel?hotelId="+raw, nil)
		rec := httptest.NewRecorder()
		out := captureStdout(t, func() { rc.GetReviewsByHotelId(rec, req) })
		if rec.Code != http.StatusBadRequest {
			t.Errorf("hotelId=%s: status %d, want 400", raw, rec.Code)
		}
		if strings.Contains(out, "FAKE") {
			t.Errorf("hotelId=%s reached the log: %q", raw, out)
		}
	}
}
