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

func (r *reviewRepositoryImpl) PendingReviews(ctx context.Context, hotelID int64) ([]ReviewVersion, error) {
	rows, err := r.db.QueryContext(ctx, "SELECT id, sync_version FROM reviews WHERE hotel_id = ? AND is_synced = FALSE", hotelID)
	if err != nil {
		return nil, fmt.Errorf("query pending reviews of hotel %d: %w", hotelID, err)
	}
	defer func() { _ = rows.Close() }()
	var pending []ReviewVersion
	for rows.Next() {
		var v ReviewVersion
		if err := rows.Scan(&v.ID, &v.Version); err != nil {
			return nil, fmt.Errorf("scan pending review: %w", err)
		}
		pending = append(pending, v)
	}
	return pending, rows.Err()
}

func (r *reviewRepositoryImpl) MarkSynced(ctx context.Context, reviews []ReviewVersion) (err error) {
	if len(reviews) == 0 {
		return nil
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin mark synced: %w", err)
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback()
		}
	}()
	stmt, err := tx.PrepareContext(ctx, "UPDATE reviews SET is_synced = TRUE WHERE id = ? AND sync_version = ? AND is_synced = FALSE")
	if err != nil {
		return fmt.Errorf("prepare mark synced: %w", err)
	}
	defer func() { _ = stmt.Close() }()
	for _, v := range reviews {
		if _, err = stmt.ExecContext(ctx, v.ID, v.Version); err != nil {
			return fmt.Errorf("mark review %d synced: %w", v.ID, err)
		}
	}
	if err = tx.Commit(); err != nil {
		return fmt.Errorf("commit mark synced: %w", err)
	}
	return nil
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
