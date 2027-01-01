package db_test

import (
	client "ReviewService/client"
	repo "ReviewService/db/repositories"
	"ReviewService/services"
	"context"
	"database/sql"
	"errors"
	"math"
	"testing"
)

// sentRating is what HotelService last received for a hotel.
type sentRating struct {
	rating float64
	count  int64
}

// fakeHotels stands in for HotelService. beforeUpdate, if set, runs while an
// update is in flight, before HotelService decides; onUpdate, if set, runs
// after it has accepted one; fail, if set, rejects updates.
type fakeHotels struct {
	updates      map[int64]int
	last         map[int64]sentRating
	beforeUpdate func()
	onUpdate     func()
	fail         error
}

func newFakeHotels() *fakeHotels {
	return &fakeHotels{updates: map[int64]int{}, last: map[int64]sentRating{}}
}

func (f *fakeHotels) UpdateHotelRating(_ context.Context, hotelID int64, rating float64, count int64) error {
	if f.beforeUpdate != nil {
		f.beforeUpdate()
	}
	if f.fail != nil {
		return f.fail
	}
	f.updates[hotelID]++
	f.last[hotelID] = sentRating{rating, count}
	if f.onUpdate != nil {
		f.onUpdate()
	}
	return nil
}

// seedReview adds a review of hotelID with the given rating and returns its id.
func seedReview(t *testing.T, db *sql.DB, bookingID, hotelID int64, rating int) int64 {
	t.Helper()
	r, err := repo.NewReviewRepository(db).Create(author, bookingID, hotelID, "ok", rating)
	if err != nil {
		t.Fatal(err)
	}
	return r.Id
}

func unsynced(t *testing.T, db *sql.DB, hotelID int64) int {
	t.Helper()
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM reviews WHERE hotel_id = ? AND is_synced = FALSE", hotelID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func run(t *testing.T, p *services.ReviewBatchProcessorImpl) {
	t.Helper()
	if err := p.ProcessPendingRatings(context.Background()); err != nil {
		t.Fatalf("run: %v", err)
	}
}

func wantSent(t *testing.T, hotels *fakeHotels, hotelID int64, rating float64, count int64) {
	t.Helper()
	got := hotels.last[hotelID]
	if math.Abs(got.rating-rating) > 1e-9 || got.count != count {
		t.Fatalf("hotel %d sent rating=%v count=%d, want rating=%v count=%d", hotelID, got.rating, got.count, rating, count)
	}
}

// The rating is computed from all of the hotel's live reviews, and follows
// edits and deletions.
func TestRatingFollowsNewEditedAndDeletedReviews(t *testing.T) {
	db := newTestDB(t)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)
	reviews := repo.NewReviewRepository(db)

	first := seedReview(t, db, 100, 1, 4)
	seedReview(t, db, 101, 1, 2)
	run(t, p)
	wantSent(t, hotels, 1, 3, 2)

	if _, err := reviews.Update(context.Background(), first, 7, "better", 5); err != nil {
		t.Fatal(err)
	}
	run(t, p)
	wantSent(t, hotels, 1, 3.5, 2)

	if err := reviews.Delete(context.Background(), first, 7); err != nil {
		t.Fatal(err)
	}
	run(t, p)
	wantSent(t, hotels, 1, 2, 1)
}

// The run's deadline ending right after HotelService accepted an update must
// not leave the reviews to be sent again.
func TestRatingRunEndingAfterTheUpdateStillMarksReviewsSynced(t *testing.T) {
	db := newTestDB(t)
	seedReview(t, db, 100, 1, 4)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)

	runCtx, endRun := context.WithCancel(context.Background())
	hotels.onUpdate = endRun // the run's time runs out right here
	if err := p.ProcessPendingRatings(runCtx); err != nil {
		t.Fatalf("run: %v", err)
	}
	if n := unsynced(t, db, 1); n != 0 {
		t.Fatalf("%d reviews left unsynced after HotelService got the rating", n)
	}

	hotels.onUpdate = nil
	run(t, p)
	if n := hotels.updates[1]; n != 1 {
		t.Fatalf("hotel 1 updated %d times, want once", n)
	}
}

// A rating HotelService did not accept is sent again on the next run, and
// still counts each review once.
func TestFailedUpdateIsRetriedWithoutDoubleCounting(t *testing.T) {
	db := newTestDB(t)
	seedReview(t, db, 100, 1, 4)
	seedReview(t, db, 101, 1, 5)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)

	hotels.fail = errors.New("hotel service down")
	run(t, p)
	if n := unsynced(t, db, 1); n != 2 {
		t.Fatalf("%d of 2 reviews pending after a failed update, want 2", n)
	}

	hotels.fail = nil
	run(t, p)
	wantSent(t, hotels, 1, 4.5, 2)
	if n := unsynced(t, db, 1); n != 0 {
		t.Fatalf("%d reviews left unsynced after a successful retry", n)
	}
}

// A hotel HotelService no longer has (deleted) is not retried on every run.
func TestDeletedHotelIsNotRetried(t *testing.T) {
	db := newTestDB(t)
	seedReview(t, db, 100, 1, 4)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)

	hotels.fail = client.ErrHotelNotFound
	run(t, p)
	if n := unsynced(t, db, 1); n != 0 {
		t.Fatalf("deleted hotel left flagged (%d unsynced reviews): it would be retried every run", n)
	}
}

// Once the run is out of time it starts no new hotel; the rest wait for the
// next run, untouched.
func TestRatingRunOutOfTimeStartsNoNewHotel(t *testing.T) {
	db := newTestDB(t)
	seedReview(t, db, 100, 1, 4)
	seedReview(t, db, 101, 2, 4)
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
	if unsynced(t, db, done) != 0 || unsynced(t, db, left) != 1 {
		t.Errorf("synced state: hotel %d unsynced=%d (want 0), hotel %d unsynced=%d (want 1)",
			done, unsynced(t, db, done), left, unsynced(t, db, left))
	}
}

func lockIsFree(t *testing.T, db *sql.DB) bool {
	t.Helper()
	var free sql.NullInt64
	if err := db.QueryRow("SELECT IS_FREE_LOCK('process_pending_ratings')").Scan(&free); err != nil {
		t.Fatal(err)
	}
	return free.Valid && free.Int64 == 1
}

// While another instance holds the run lock this run does nothing, and a run
// releases the lock when it ends, even with many pooled connections.
func TestRunLockExcludesOtherInstancesAndIsReleased(t *testing.T) {
	db := newTestDB(t)
	seedReview(t, db, 100, 1, 4)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)

	other, err := db.Conn(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	var got int
	if err := other.QueryRowContext(context.Background(), "SELECT GET_LOCK('process_pending_ratings', 0)").Scan(&got); err != nil || got != 1 {
		t.Fatalf("take lock: %d %v", got, err)
	}
	run(t, p)
	if len(hotels.updates) != 0 {
		t.Fatal("run went ahead while another instance held the lock")
	}
	if _, err := other.ExecContext(context.Background(), "SELECT RELEASE_LOCK('process_pending_ratings')"); err != nil {
		t.Fatal(err)
	}
	_ = other.Close()

	// Take every idle pooled connection while the run is going. A release
	// sent on any connection but the one holding the lock then misses it.
	var held []*sql.Conn
	hotels.onUpdate = func() {
		for i := 0; i < 5; i++ {
			c, err := db.Conn(context.Background())
			if err != nil {
				t.Error(err)
				return
			}
			held = append(held, c)
		}
	}
	defer func() {
		for _, c := range held {
			_ = c.Close()
		}
	}()
	run(t, p)
	if hotels.updates[1] != 1 {
		t.Fatalf("hotel 1 updated %d times after the lock was free, want once", hotels.updates[1])
	}
	if !lockIsFree(t, db) {
		t.Fatal("run lock still held after the run ended")
	}
}

// Until HotelService accepts the rating, the reviews stay pending: they are the
// only record that the hotel needs an update. A process that dies mid-send, or
// an update that runs out of time, must leave them for the next run.
func TestReviewsStayPendingUntilHotelServiceAccepts(t *testing.T) {
	db := newTestDB(t)
	seedReview(t, db, 100, 1, 4)
	seedReview(t, db, 101, 1, 5)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)

	hotels.beforeUpdate = func() {
		if n := unsynced(t, db, 1); n != 2 {
			t.Errorf("%d of 2 reviews pending while the update is in flight, want 2", n)
		}
	}
	hotels.fail = context.DeadlineExceeded
	run(t, p)
	if n := unsynced(t, db, 1); n != 2 {
		t.Fatalf("%d of 2 reviews pending after the update timed out, want 2", n)
	}

	hotels.beforeUpdate, hotels.fail = nil, nil
	run(t, p)
	wantSent(t, hotels, 1, 4.5, 2)
	if n := unsynced(t, db, 1); n != 0 {
		t.Fatalf("%d reviews pending after HotelService accepted the rating", n)
	}
}

// A review edited while its hotel's rating is being sent is not in that
// rating, so it stays pending and the next run sends the new rating.
func TestReviewEditedDuringTheSendStaysPending(t *testing.T) {
	db := newTestDB(t)
	first := seedReview(t, db, 100, 1, 4)
	seedReview(t, db, 101, 1, 2)
	hotels := newFakeHotels()
	p := services.NewReviewBatchProcessor(db, repo.NewReviewRepositoryAggRating(db), hotels)
	reviews := repo.NewReviewRepository(db)

	hotels.beforeUpdate = func() {
		hotels.beforeUpdate = nil
		if _, err := reviews.Update(context.Background(), first, author, "better", 5); err != nil {
			t.Error(err)
		}
	}
	run(t, p)
	wantSent(t, hotels, 1, 3, 2) // computed before the edit
	if n := unsynced(t, db, 1); n != 1 {
		t.Fatalf("%d reviews pending after an edit during the send, want 1", n)
	}

	run(t, p)
	wantSent(t, hotels, 1, 3.5, 2)
	if n := unsynced(t, db, 1); n != 0 {
		t.Fatalf("%d reviews pending after the follow-up run", n)
	}
}
