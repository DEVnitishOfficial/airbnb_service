package services

import (
	client "ReviewService/client"
	repositories "ReviewService/db/repositories"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"time"
)

type ReviewBatchProcessor interface {
	ProcessPendingRatings(ctx context.Context) error
}

// HotelRatingClient sets a hotel's rating in HotelService.
// *client.HotelClient implements it.
type HotelRatingClient interface {
	UpdateHotelRating(ctx context.Context, hotelID int64, rating float64, count int64) error
}

// applyTimeout bounds one hotel's claim, recompute and update (the update
// itself is limited by the client's 10s timeout).
const applyTimeout = 20 * time.Second

type ReviewBatchProcessorImpl struct {
	repo        repositories.ReviewRepositoryAggRating
	hotelClient HotelRatingClient
	db          *sql.DB
	lockName    string
}

func NewReviewBatchProcessor(db *sql.DB, repo repositories.ReviewRepositoryAggRating, hotelClient HotelRatingClient) *ReviewBatchProcessorImpl {
	return &ReviewBatchProcessorImpl{
		repo:        repo,
		hotelClient: hotelClient,
		db:          db,
		lockName:    "process_pending_ratings",
	}
}

// ProcessPendingRatings recomputes the rating of every hotel whose reviews
// changed and sends it to HotelService. One instance runs at a time.
func (s *ReviewBatchProcessorImpl) ProcessPendingRatings(ctx context.Context) error {
	// GET_LOCK belongs to the connection that took it, and RELEASE_LOCK only
	// works on that connection. The pool hands out any connection per query, so
	// both run on one connection held for the whole run. If it dies, MySQL
	// drops the lock with it.
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return fmt.Errorf("get connection for the run lock: %w", err)
	}
	defer func() { _ = conn.Close() }()

	var got sql.NullInt64
	// Waits up to 1s for the lock, then leaves this run to the instance holding it
	if err := conn.QueryRowContext(ctx, "SELECT GET_LOCK(?, 1)", s.lockName).Scan(&got); err != nil {
		return fmt.Errorf("GET_LOCK: %w", err)
	}
	if !got.Valid || got.Int64 != 1 {
		log.Println("ProcessPendingRatings: another instance is already running")
		return nil
	}
	// Not ctx: the lock must be released even when the run's time is up
	defer func() {
		if _, err := conn.ExecContext(context.Background(), "SELECT RELEASE_LOCK(?)", s.lockName); err != nil {
			log.Printf("ProcessPendingRatings: release lock: %v", err)
		}
	}()

	hotels, err := s.repo.HotelsWithUnsyncedReviews(ctx)
	if err != nil {
		return fmt.Errorf("list hotels with unsynced reviews: %w", err)
	}
	if len(hotels) == 0 {
		log.Println("No unsynced reviews found")
		return nil
	}

	for i, hotelID := range hotels {
		// Out of time: leave the rest for the next run rather than start a
		// hotel this run might not finish.
		if err := ctx.Err(); err != nil {
			log.Printf("ProcessPendingRatings: stopping early, %d hotels left for the next run: %v", len(hotels)-i, err)
			break
		}
		rating, err := s.syncHotel(ctx, hotelID)
		if err != nil {
			log.Printf("sync rating of hotel %d: %v", hotelID, err)
			continue
		}
		log.Printf("Hotel %d rating set to %.2f from %d reviews", hotelID, rating.Average, rating.Count)
	}
	return nil
}

// syncHotel claims the hotel's changed reviews, recomputes its rating from all
// its live reviews and sends it. The rating is computed whole, not added to,
// so sending it twice changes nothing: no review is ever counted twice.
// Once claimed, a hotel finishes on its own deadline, which the run's deadline
// cannot cut short; a failure flags it again for the next run.
func (s *ReviewBatchProcessorImpl) syncHotel(ctx context.Context, hotelID int64) (repositories.HotelRating, error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), applyTimeout)
	defer cancel()

	if err := s.repo.ClaimHotel(ctx, hotelID); err != nil {
		return repositories.HotelRating{}, fmt.Errorf("claim reviews: %w", err)
	}
	rating, err := s.repo.ComputeHotelRating(ctx, hotelID)
	if err == nil {
		err = s.hotelClient.UpdateHotelRating(ctx, hotelID, rating.Average, rating.Count)
	}
	// A deleted hotel stays deleted: flagging it would retry it on every run
	if err != nil && !errors.Is(err, client.ErrHotelNotFound) {
		if flagErr := s.repo.FlagHotel(ctx, hotelID); flagErr != nil {
			err = errors.Join(err, fmt.Errorf("flag hotel for the next run: %w", flagErr))
		}
	}
	if err != nil {
		return rating, err
	}
	return rating, nil
}
