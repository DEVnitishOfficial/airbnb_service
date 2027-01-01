package services

import (
	clients "ReviewService/client"
	db "ReviewService/db/repositories"
	"ReviewService/dto"
	"ReviewService/models"
	"context"
	"errors"
	"testing"
	"time"
)

type stubRepo struct {
	db.ReviewRepository // only Create and GetByHotelId are used
	created             int
	createErr           error
	byHotel             []*models.Review
}

func (s *stubRepo) GetByHotelId(int64) ([]*models.Review, error) {
	return s.byHotel, nil
}

func (s *stubRepo) Create(userId, bookingId, hotelId int64, comment string, rating int) (*models.Review, error) {
	if s.createErr != nil {
		return nil, s.createErr
	}
	s.created++
	return &models.Review{Id: 1, UserId: userId, BookingId: bookingId, HotelId: hotelId}, nil
}

type stubBookings struct {
	booking *clients.Booking
	err     error
}

func (s stubBookings) GetBooking(context.Context, int64) (*clients.Booking, error) {
	return s.booking, s.err
}

var checkOut = time.Date(2027, 1, 12, 0, 0, 0, 0, time.UTC)

func newService(repo *stubRepo, bookings BookingLookup, now time.Time) *ReviewServiceImpl {
	s := NewReviewService(repo, bookings).(*ReviewServiceImpl)
	s.now = func() time.Time { return now }
	return s
}

func review() *dto.CreateReviewRequestDTO {
	return &dto.CreateReviewRequestDTO{UserId: 7, BookingId: 3, HotelId: 4, Comment: "great", Rating: 5}
}

func confirmed() *clients.Booking {
	return &clients.Booking{ID: 3, UserID: 7, HotelID: 4, Status: "CONFIRMED", CheckOutDate: checkOut}
}

func TestReviewAllowedFromCheckOutOn(t *testing.T) {
	cases := []struct {
		name string
		now  time.Time
		want error
	}{
		{"a second before check-out", checkOut.Add(-time.Second), ErrStayNotFinished},
		{"at check-out", checkOut, nil},
		{"a week later", checkOut.Add(7 * 24 * time.Hour), nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			repo := &stubRepo{}
			_, err := newService(repo, stubBookings{booking: confirmed()}, c.now).CreateReview(context.Background(), review())
			if !errors.Is(err, c.want) {
				t.Fatalf("err = %v, want %v", err, c.want)
			}
			if wantCreated := c.want == nil; (repo.created == 1) != wantCreated {
				t.Fatalf("created %d reviews, want created=%v", repo.created, wantCreated)
			}
		})
	}
}

func TestOnlyStaysThatHappenedCanBeReviewed(t *testing.T) {
	after := checkOut.Add(time.Hour)
	for status, ok := range map[string]bool{
		"CONFIRMED": true, "CHECKED_IN": true, "CHECKED_OUT": true, "COMPLETED": true,
		"PENDING": false, "CANCELLED": false, "EXPIRED": false, "FAILED": false, "REFUNDED": false,
	} {
		b := confirmed()
		b.Status = status
		_, err := newService(&stubRepo{}, stubBookings{booking: b}, after).CreateReview(context.Background(), review())
		if ok && err != nil {
			t.Errorf("%s: err = %v, want the review allowed", status, err)
		}
		if !ok && !errors.Is(err, ErrBookingNotReviewable) {
			t.Errorf("%s: err = %v, want ErrBookingNotReviewable", status, err)
		}
	}
}

func TestBookingServiceFailureCreatesNothing(t *testing.T) {
	repo := &stubRepo{}
	down := errors.New("connection refused")

	_, err := newService(repo, stubBookings{err: down}, checkOut).CreateReview(context.Background(), review())

	if !errors.Is(err, down) || repo.created != 0 {
		t.Fatalf("err = %v, created %d; want the lookup error and no review", err, repo.created)
	}
}

func TestSecondReviewOfABookingIsAConflict(t *testing.T) {
	repo := &stubRepo{createErr: db.ErrBookingAlreadyReviewed}

	_, err := newService(repo, stubBookings{booking: confirmed()}, checkOut).CreateReview(context.Background(), review())

	if !errors.Is(err, ErrBookingAlreadyReviewed) {
		t.Fatalf("err = %v, want ErrBookingAlreadyReviewed", err)
	}
}

// A hotel with no reviews answers an empty list, without asking the auth
// service for users (it rejects an empty id list, which used to become a 500).
func TestHotelWithNoReviewsAnswersAnEmptyList(t *testing.T) {
	s := newService(&stubRepo{}, stubBookings{}, checkOut)
	got, err := s.GetReviewsByHotelId(context.Background(), "4", "")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got == nil || len(got) != 0 {
		t.Fatalf("got %#v, want an empty, non-nil list", got)
	}
}
