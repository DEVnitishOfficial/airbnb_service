package db_test

import (
	client "ReviewService/client"
	repo "ReviewService/db/repositories"
	"ReviewService/services"
	"context"
	"database/sql"
	"encoding/json"
	"testing"
)

// fakeHotels stands in for HotelService. Every hotel starts with no ratings.
// onUpdate, if set, runs after HotelService has accepted an update.
type fakeHotels struct {
	gets, updates map[int64]int
	onUpdate      func()
}

func newFakeHotels() *fakeHotels {
	return &fakeHotels{gets: map[int64]int{}, updates: map[int64]int{}}
}

func (f *fakeHotels) GetHotelRating(_ context.Context, hotelID int64) (*client.HotelRating, error) {
	f.gets[hotelID]++
	return &client.HotelRating{Rating: json.Number("0"), RatingCount: 0}, nil
}

func (f *fakeHotels) UpdateHotelRating(_ context.Context, hotelID int64, _ float64, _ int64) error {
	f.updates[hotelID]++
	if f.onUpdate != nil {
		f.onUpdate()
	}
	return nil
}

// seedReviews adds one review per hotel, created a minute ago so it falls
// before the batch cutoff.
func seedReviews(t *testing.T, db *sql.DB, hotelIDs ...int64) {
	t.Helper()
	r := repo.NewReviewRepository(db)
	for i, h := range hotelIDs {
		if _, err := r.Create(author, int64(100+i), h, "ok", 4); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec("UPDATE reviews SET created_at = NOW() - INTERVAL 1 MINUTE"); err != nil {
		t.Fatal(err)
	}
}

func unsynced(t *testing.T, db *sql.DB, hotelID int64) int {
	t.Helper()
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM reviews WHERE hotel_id = ? AND is_synced = FALSE", hotelID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// The run's deadline ending right after HotelService accepted an update must
// not stop the reviews being marked synced; otherwise the next run counts them
// a second time.
func TestRatingRunEndingAfterTheUpdateStillMarksReviewsSynced(t *testing.T) {
	db := newTestDB(t)
	seedReviews(t, db, 1)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)

	runCtx, endRun := context.WithCancel(context.Background())
	hotels.onUpdate = endRun // the run's time runs out right here
	if err := p.ProcessPendingRatings(runCtx); err != nil {
		t.Fatalf("run: %v", err)
	}
	if n := unsynced(t, db, 1); n != 0 {
		t.Fatalf("%d reviews left unsynced after HotelService counted them", n)
	}

	hotels.onUpdate = nil
	if err := p.ProcessPendingRatings(context.Background()); err != nil {
		t.Fatalf("second run: %v", err)
	}
	if n := hotels.updates[1]; n != 1 {
		t.Fatalf("hotel 1 updated %d times, want once: its reviews were counted again", n)
	}
}

// Once the run is out of time it starts no new hotel; the rest wait for the
// next run, untouched.
func TestRatingRunOutOfTimeStartsNoNewHotel(t *testing.T) {
	db := newTestDB(t)
	seedReviews(t, db, 1, 2)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)

	runCtx, endRun := context.WithCancel(context.Background())
	hotels.onUpdate = endRun // out of time after the first hotel
	if err := p.ProcessPendingRatings(runCtx); err != nil {
		t.Fatalf("run: %v", err)
	}

	if len(hotels.updates) != 1 {
		t.Fatalf("updated %d hotels, want 1", len(hotels.updates))
	}
	var done, left int64 = 1, 2
	if _, ok := hotels.updates[2]; ok {
		done, left = 2, 1
	}
	if hotels.gets[left] != 0 {
		t.Errorf("hotel %d was started after the run ran out of time", left)
	}
	if unsynced(t, db, done) != 0 || unsynced(t, db, left) != 1 {
		t.Errorf("synced state: hotel %d unsynced=%d (want 0), hotel %d unsynced=%d (want 1)",
			done, unsynced(t, db, done), left, unsynced(t, db, left))
	}
}
