package db

import (
	"context"
	"database/sql"
	"fmt"
)

type reviewRepositoryImpl struct {
	db *sql.DB
}

// NewReviewRepositoryAggRating creates the rating batch's repository.
func NewReviewRepositoryAggRating(db *sql.DB) ReviewRepositoryAggRating {
	return &reviewRepositoryImpl{db: db}
}

func (r *reviewRepositoryImpl) HotelsWithUnsyncedReviews(ctx context.Context) ([]int64, error) {
	rows, err := r.db.QueryContext(ctx, "SELECT DISTINCT hotel_id FROM reviews WHERE is_synced = FALSE")
	if err != nil {
		return nil, fmt.Errorf("query hotels with unsynced reviews: %w", err)
	}
	defer func() { _ = rows.Close() }()
	var hotels []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, fmt.Errorf("scan hotel id: %w", err)
		}
		hotels = append(hotels, id)
	}
	return hotels, rows.Err()
}

func (r *reviewRepositoryImpl) ClaimHotel(ctx context.Context, hotelID int64) error {
	_, err := r.db.ExecContext(ctx, "UPDATE reviews SET is_synced = TRUE WHERE hotel_id = ? AND is_synced = FALSE", hotelID)
	return err
}

func (r *reviewRepositoryImpl) FlagHotel(ctx context.Context, hotelID int64) error {
	// One flagged review is enough: the next run recomputes the whole hotel
	_, err := r.db.ExecContext(ctx, "UPDATE reviews SET is_synced = FALSE WHERE hotel_id = ? LIMIT 1", hotelID)
	return err
}

func (r *reviewRepositoryImpl) ComputeHotelRating(ctx context.Context, hotelID int64) (HotelRating, error) {
	rating := HotelRating{HotelID: hotelID}
	err := r.db.QueryRowContext(ctx,
		"SELECT COALESCE(AVG(rating), 0), COUNT(*) FROM reviews WHERE hotel_id = ? AND deleted_at IS NULL",
		hotelID).Scan(&rating.Average, &rating.Count)
	if err != nil {
		return rating, fmt.Errorf("compute rating of hotel %d: %w", hotelID, err)
	}
	return rating, nil
}
