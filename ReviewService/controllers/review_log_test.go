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

// hotelReviewsStub answers GetReviewsByHotelId.
type hotelReviewsStub struct {
	services.ReviewService
}

func (s *hotelReviewsStub) GetReviewsByHotelId(context.Context, string) ([]*models.ReviewWithUser, error) {
	return []*models.ReviewWithUser{}, nil
}

// Reviews are public: a guest with no token gets them.
func TestGuestsCanReadAHotelsReviews(t *testing.T) {
	rc := NewReviewController(&hotelReviewsStub{})
	rec := httptest.NewRecorder()
	rc.GetReviewsByHotelId(rec, httptest.NewRequest(http.MethodGet, "/reviews/hotel?hotelId=1", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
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
