package db

import (
	"context"
)

// HotelRating is a hotel's rating computed from all its live reviews.
type HotelRating struct {
	HotelID int64
	Average float64 // 0 when the hotel has no live reviews
	Count   int64
}

// ReviewRepositoryAggRating is what the rating batch needs from the database.
// A review's is_synced is FALSE from the moment it is written, edited or
// deleted until its hotel's rating has been recomputed and sent.
type ReviewRepositoryAggRating interface {
	// HotelsWithUnsyncedReviews lists hotels with a review not yet reflected in
	// their rating.
	HotelsWithUnsyncedReviews(ctx context.Context) ([]int64, error)
	// ClaimHotel marks the hotel's reviews synced. Claim before computing: a
	// review written after the claim flags the hotel again for the next run.
	ClaimHotel(ctx context.Context, hotelID int64) error
	// FlagHotel marks the hotel for another run after its rating failed to send.
	FlagHotel(ctx context.Context, hotelID int64) error
	// ComputeHotelRating averages and counts the hotel's live reviews.
	ComputeHotelRating(ctx context.Context, hotelID int64) (HotelRating, error)
}
