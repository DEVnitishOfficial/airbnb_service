package router

import (
	clients "ReviewService/client"
	"ReviewService/controllers"
	db "ReviewService/db/repositories"
	"ReviewService/models"
	"ReviewService/services"
	"ReviewService/servicetoken"
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// fakeRepo is an in-memory ReviewRepository with the same owner rules as the
// SQL one: Update and Delete only match a live review owned by userId.
type fakeRepo struct {
	reviews map[int64]*models.Review
	nextID  int64
}

func newFakeRepo(seed ...*models.Review) *fakeRepo {
	f := &fakeRepo{reviews: map[int64]*models.Review{}, nextID: 100}
	for _, r := range seed {
		f.reviews[r.Id] = r
	}
	return f
}

func (f *fakeRepo) GetByID(_ context.Context, id int64) (*models.Review, error) {
	r, ok := f.reviews[id]
	if !ok {
		return nil, sql.ErrNoRows
	}
	return r, nil
}

func (f *fakeRepo) Create(userId, bookingId, hotelId int64, comment string, rating int) (*models.Review, error) {
	f.nextID++
	r := &models.Review{Id: f.nextID, UserId: userId, BookingId: bookingId, HotelId: hotelId, Comment: comment, Rating: rating}
	f.reviews[r.Id] = r
	return r, nil
}

func (f *fakeRepo) Update(_ context.Context, id, userId int64, comment string, rating int) (*models.Review, error) {
	r, ok := f.reviews[id]
	if !ok || r.UserId != userId {
		return nil, db.ErrReviewNotFound
	}
	r.Comment, r.Rating = comment, rating
	return r, nil
}

func (f *fakeRepo) Delete(_ context.Context, id, userId int64) error {
	r, ok := f.reviews[id]
	if !ok || r.UserId != userId {
		return db.ErrReviewNotFound
	}
	delete(f.reviews, id)
	return nil
}

func (f *fakeRepo) GetAll() ([]*models.Review, error)              { return nil, nil }
func (f *fakeRepo) GetByUserId(int64) ([]*models.Review, error)    { return nil, nil }
func (f *fakeRepo) GetByHotelId(int64) ([]*models.Review, error)   { return nil, nil }
func (f *fakeRepo) GetByBookingId(int64) ([]*models.Review, error) { return nil, nil }

// fakeBookings answers like BookingService's internal booking route.
type fakeBookings map[int64]*clients.Booking

func (f fakeBookings) GetBooking(_ context.Context, id int64) (*clients.Booking, error) {
	b, ok := f[id]
	if !ok {
		return nil, clients.ErrBookingNotFound
	}
	return b, nil
}

// Bookings of user 7 at hotel 4: 3 and 5 are finished stays, 6 is still pending.
func testBookings() fakeBookings {
	past := time.Now().Add(-48 * time.Hour)
	return fakeBookings{
		3: {ID: 3, UserID: 7, HotelID: 4, Status: "CONFIRMED", CheckOutDate: past},
		5: {ID: 5, UserID: 7, HotelID: 4, Status: "COMPLETED", CheckOutDate: past},
		6: {ID: 6, UserID: 7, HotelID: 4, Status: "PENDING", CheckOutDate: past},
	}
}

var testInternalToken = strings.Repeat("i", servicetoken.MinLength)

const (
	author   = "7"
	stranger = "8"
)

// newApp wires the real router, controller and service over the fake repo,
// with review 1 written by user 7.
func newApp() (http.Handler, *fakeRepo) {
	repo := newFakeRepo(&models.Review{Id: 1, UserId: 7, BookingId: 3, HotelId: 4, Comment: "nice", Rating: 4})
	rc := controllers.NewReviewController(services.NewReviewService(repo, testBookings()))
	return SetupRouter(testInternalToken, http.HandlerFunc(controllers.HealthHandler), NewReviewRouter(rc)), repo
}

func send(h http.Handler, method, target, userID, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(servicetoken.Header, testInternalToken)
	if userID != "" {
		req.Header.Set("X-User-ID", userID)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

const newReview = `{"userId": 999, "bookingId": 3, "hotelId": 4, "comment": "great stay", "rating": 5}`

func TestCreateUsesGatewayUserNotBody(t *testing.T) {
	app, repo := newApp()

	rec := send(app, http.MethodPost, "/reviews", author, newReview)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201; body %s", rec.Code, rec.Body)
	}
	created := repo.reviews[repo.nextID]
	if created == nil || created.UserId != 7 {
		t.Fatalf("review saved for user %v, want 7 (the gateway user, not the body's 999)", created)
	}
}

func TestWritesNeedAValidGatewayUser(t *testing.T) {
	writes := []struct{ method, target, body string }{
		{http.MethodPost, "/reviews", newReview},
		{http.MethodPut, "/reviews/1", `{"comment": "changed", "rating": 1}`},
		{http.MethodDelete, "/reviews/1", ""},
	}
	for _, id := range []string{"", "abc", "0", "-7", "7.5", "7 ", "9007199254740992"} {
		for _, wr := range writes {
			app, repo := newApp()
			rec := send(app, wr.method, wr.target, id, wr.body)
			if rec.Code != http.StatusUnauthorized {
				t.Errorf("%s %s with X-User-ID %q: status %d, want 401", wr.method, wr.target, id, rec.Code)
			}
			if r := repo.reviews[1]; r == nil || r.Comment != "nice" || len(repo.reviews) != 1 {
				t.Errorf("%s %s with X-User-ID %q changed the data", wr.method, wr.target, id)
			}
		}
	}
}

func TestOnlyTheAuthorCanEditOrDelete(t *testing.T) {
	cases := []struct {
		name, method, target, user, body string
		want                             int
	}{
		{"stranger edits", http.MethodPut, "/reviews/1", stranger, `{"comment": "spam", "rating": 1}`, http.StatusForbidden},
		{"stranger deletes", http.MethodDelete, "/reviews/1", stranger, "", http.StatusForbidden},
		{"edit missing review", http.MethodPut, "/reviews/42", author, `{"comment": "x", "rating": 1}`, http.StatusNotFound},
		{"delete missing review", http.MethodDelete, "/reviews/42", author, "", http.StatusNotFound},
		{"edit bad id", http.MethodPut, "/reviews/abc", author, `{"comment": "x", "rating": 1}`, http.StatusBadRequest},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, repo := newApp()
			if rec := send(app, tc.method, tc.target, tc.user, tc.body); rec.Code != tc.want {
				t.Fatalf("status = %d, want %d; body %s", rec.Code, tc.want, rec.Body)
			}
			if r := repo.reviews[1]; r == nil || r.Comment != "nice" {
				t.Fatal("review 1 was changed")
			}
		})
	}

	t.Run("author edits", func(t *testing.T) {
		app, repo := newApp()
		if rec := send(app, http.MethodPut, "/reviews/1", author, `{"comment": "even better", "rating": 5}`); rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body %s", rec.Code, rec.Body)
		}
		if repo.reviews[1].Comment != "even better" {
			t.Fatal("review was not updated")
		}
	})

	t.Run("author deletes", func(t *testing.T) {
		app, repo := newApp()
		if rec := send(app, http.MethodDelete, "/reviews/1", author, ""); rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body %s", rec.Code, rec.Body)
		}
		if _, ok := repo.reviews[1]; ok {
			t.Fatal("review was not deleted")
		}
	})
}

func TestReadsStayOpenWithoutGatewayUser(t *testing.T) {
	app, _ := newApp()
	if rec := send(app, http.MethodGet, "/reviews/1", "", ""); rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
}

func TestEveryReviewRouteNeedsTheInternalToken(t *testing.T) {
	app, _ := newApp()
	for _, rt := range []struct{ method, target string }{
		{http.MethodGet, "/reviews"},
		{http.MethodGet, "/reviews/1"},
		{http.MethodPost, "/reviews"},
		{http.MethodPut, "/reviews/1"},
		{http.MethodDelete, "/reviews/1"},
	} {
		// A direct caller can forge X-User-ID, but not the internal token
		req := httptest.NewRequest(rt.method, rt.target, strings.NewReader(newReview))
		req.Header.Set("X-User-ID", author)
		rec := httptest.NewRecorder()
		app.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s %s without the token: %d, want 401", rt.method, rt.target, rec.Code)
		}
	}
}

func TestPingAndProbesStayOpen(t *testing.T) {
	app, _ := newApp()
	for _, path := range []string{"/ping", "/health", "/ready"} {
		rec := httptest.NewRecorder()
		app.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("GET %s without the token: %d, want 200", path, rec.Code)
		}
	}
}

func TestCreateChecksTheBookingFirst(t *testing.T) {
	cases := []struct {
		name, user, body string
		want             int
	}{
		{"own finished stay", author, `{"bookingId": 5, "hotelId": 4, "comment": "great", "rating": 5}`, http.StatusCreated},
		{"unknown booking", author, `{"bookingId": 99, "hotelId": 4, "comment": "great", "rating": 5}`, http.StatusNotFound},
		{"someone else's booking", stranger, `{"bookingId": 5, "hotelId": 4, "comment": "great", "rating": 5}`, http.StatusForbidden},
		{"another hotel", author, `{"bookingId": 5, "hotelId": 8, "comment": "great", "rating": 5}`, http.StatusBadRequest},
		{"pending booking", author, `{"bookingId": 6, "hotelId": 4, "comment": "great", "rating": 5}`, http.StatusConflict},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			app, _ := newApp()
			rec := send(app, http.MethodPost, "/reviews", c.user, c.body)
			if rec.Code != c.want {
				t.Fatalf("status = %d, want %d; body %s", rec.Code, c.want, rec.Body)
			}
		})
	}
}

func TestCreateRejectsAnOutOfRangeBookingIdWithoutALookup(t *testing.T) {
	for _, id := range []string{"-5", "0", "2147483648"} {
		app, repo := newApp()
		before := len(repo.reviews)
		body := `{"bookingId": ` + id + `, "hotelId": 4, "comment": "great", "rating": 5}`
		rec := send(app, http.MethodPost, "/reviews", author, body)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("booking_id %s: status = %d, want 400; body %s", id, rec.Code, rec.Body)
		}
		if len(repo.reviews) != before {
			t.Fatalf("booking_id %s: a review was saved", id)
		}
	}
}
