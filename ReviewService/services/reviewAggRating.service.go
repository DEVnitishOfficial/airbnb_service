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

// HotelRatingClient reads and sets a hotel's rating in HotelService.
// *client.HotelClient implements it.
type HotelRatingClient interface {
	GetHotelRating(ctx context.Context, hotelID int64) (*client.HotelRating, error)
	UpdateHotelRating(ctx context.Context, hotelID int64, rating float64, count int64) error
}

// applyTimeout bounds applying one hotel's new rating: the HotelService update
// (itself limited by the client's 10s timeout) and marking its reviews synced.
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

func (s *ReviewBatchProcessorImpl) ProcessPendingRatings(ctx context.Context) error {
	// acquire MySQL lock
	// here got is a placeholder which either hold 0 or 1 after successful application level lock in a distributed system
	var got sql.NullInt64
	if err := s.db.QueryRowContext(ctx, "SELECT GET_LOCK(?, 1)", s.lockName).Scan(&got); err != nil { // 1 means waiting for 1sec to aquire lock then refuse
		return fmt.Errorf("GET_LOCK error: %w", err) // GET_LOCK is an advisory or application which applied on instance of a db connection
	}
	if !got.Valid || got.Int64 != 1 {
		log.Println("ProcessPendingRatings: another instance is already running")
		return nil
	}
	// when the surrounding function here ProcessPendingRatings completes their execution then lock will be release
	// here we have used context.Background because we want to release lock at any cost
	// if we use ctx then if ctx timeout expires before releasing lock then lock will not be released and deadlock situation may occur
	// so to avoid this situation we have used context.Background()
	defer s.db.ExecContext(context.Background(), "SELECT RELEASE_LOCK(?)", s.lockName)

	// here cutoff decides which reviews are eligible for processing
	// inclusion : reviews which are created before or at cutoff time with is_synced = false will be included in this batch
	// exclusion : reviews which are created after cutoff time will not included in this batch
	cutoff := time.Now().UTC().Format("2006-01-02 15:04:05")
	log.Printf("🕒 Running batch with cutoff=%s\n", cutoff)

	// it fetches all unapplied aggregates i.e reviews which are not synced with hotel service yet
	aggs, err := s.repo.FetchUnappliedAggregates(ctx, cutoff)
	if err != nil {
		return fmt.Errorf("fetch unapplied aggregates: %w", err)
	}
	if len(aggs) == 0 {
		log.Println("No unapplied reviews found")
		return nil
	}

	for i, a := range aggs {
		// Out of time: leave the rest for the next run rather than start a
		// hotel this run might not finish.
		if err := ctx.Err(); err != nil {
			log.Printf("ProcessPendingRatings: stopping early, %d hotels left for the next run: %v", len(aggs)-i, err)
			break
		}

		hotelData, err := s.hotelClient.GetHotelRating(ctx, a.HotelID)
		if err != nil {
			log.Printf("hotel fetch failed for %d: %v", a.HotelID, err)
			continue
		}

		oldAvg, _ := hotelData.Rating.Float64()
		oldCnt := hotelData.RatingCount
		newCount := oldCnt + a.Count
		// weighted average calculation
		// newAvg = (oldAvg * oldCnt + a.Sum) / newCount
		// where a.Sum is the sum of new ratings, a.Count is the count of new ratings
		// and newCount = oldCnt + a.Count
		// This ensures that larger counts have more influence on the new average.
		newAvg := ((oldAvg * float64(oldCnt)) + a.Sum) / float64(newCount)

		if err := s.applyRating(ctx, a.HotelID, newAvg, newCount, cutoff); err != nil {
			log.Printf("apply rating for hotel %d: %v", a.HotelID, err)
			continue
		}

		log.Printf("✅ Processed hotel %d: added %d ratings (sum=%.2f) → new_count=%d new_avg=%.2f",
			a.HotelID, a.Count, a.Sum, newCount, newAvg)
	}
	return nil
}

// applyRating sends the new rating to HotelService, then marks the hotel's
// reviews as synced. Once the update is sent, the two steps belong together:
// if HotelService counted the reviews but they were not marked synced, the next
// run would count them again. So they run on their own deadline, which the
// run's deadline cannot cut short.
func (s *ReviewBatchProcessorImpl) applyRating(ctx context.Context, hotelID int64, rating float64, count int64, cutoff string) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), applyTimeout)
	defer cancel()

	if err := s.hotelClient.UpdateHotelRating(ctx, hotelID, rating, count); err != nil {
		return fmt.Errorf("update hotel rating: %w", err)
	}

	tx, err := s.repo.BeginTx(ctx)
	if err != nil {
		return fmt.Errorf("hotel updated, but begin tx to mark reviews synced: %w", err)
	}
	if err := s.repo.MarkReviewsAsSynced(ctx, tx, hotelID, cutoff); err != nil {
		if rbErr := tx.Rollback(); rbErr != nil {
			err = errors.Join(err, fmt.Errorf("rollback: %w", rbErr))
		}
		return fmt.Errorf("hotel updated, but mark reviews synced: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("hotel updated, but commit synced reviews: %w", err)
	}
	return nil
}
