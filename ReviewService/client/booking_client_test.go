package clients

import (
	"ReviewService/servicetoken"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestGetBookingReadsBookingService(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/internal/bookings/5" || r.Header.Get(servicetoken.Header) != "token" {
			t.Errorf("got %s with token %q", r.URL.Path, r.Header.Get(servicetoken.Header))
		}
		if _, err := w.Write([]byte(`{"success":true,"data":{"id":5,"userId":7,"hotelId":4,"status":"CONFIRMED",` +
			`"checkInDate":"2027-01-10T00:00:00.000Z","checkOutDate":"2027-01-12T00:00:00.000Z"}}`)); err != nil {
			t.Errorf("write booking fixture: %v", err)
		}
	}))
	defer srv.Close()

	b, err := NewBookingClient(srv.URL, "token").GetBooking(context.Background(), 5)
	if err != nil {
		t.Fatal(err)
	}
	want := Booking{ID: 5, UserID: 7, HotelID: 4, Status: "CONFIRMED",
		CheckInDate:  time.Date(2027, 1, 10, 0, 0, 0, 0, time.UTC),
		CheckOutDate: time.Date(2027, 1, 12, 0, 0, 0, 0, time.UTC)}
	if b.ID != want.ID || b.UserID != want.UserID || b.HotelID != want.HotelID || b.Status != want.Status ||
		!b.CheckInDate.Equal(want.CheckInDate) || !b.CheckOutDate.Equal(want.CheckOutDate) {
		t.Fatalf("got %+v, want %+v", *b, want)
	}
}

func TestGetBookingErrors(t *testing.T) {
	for code, want := range map[int]error{http.StatusNotFound: ErrBookingNotFound, http.StatusInternalServerError: nil} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(code)
		}))
		_, err := NewBookingClient(srv.URL, "token").GetBooking(context.Background(), 5)
		srv.Close()
		if err == nil {
			t.Fatalf("%d: no error", code)
		}
		if want != nil && !errors.Is(err, want) {
			t.Fatalf("%d: err = %v, want %v", code, err, want)
		}
		if want == nil && errors.Is(err, ErrBookingNotFound) {
			t.Fatalf("%d: a server error must not read as 'not found'", code)
		}
	}
}
