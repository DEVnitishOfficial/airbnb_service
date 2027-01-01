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

// ReviewVersion is a pending review as the batch read it: its id and how many
// times it had been edited or deleted.
type ReviewVersion struct {
	ID      int64
	Version int64
}

// ReviewRepositoryAggRating is what the rating batch needs from the database.
// A review's is_synced is FALSE from the moment it is written, edited or
// deleted until a rating that includes that change has reached HotelService.
// It is the only record that the hotel needs an update, so it is cleared only
// after HotelService accepts the rating: a crash or timeout before that leaves
// the hotel pending for the next run.
type ReviewRepositoryAggRating interface {
	// HotelsWithUnsyncedReviews lists hotels with a review not yet reflected in
	// their rating.
	HotelsWithUnsyncedReviews(ctx context.Context) ([]int64, error)
	// PendingReviews lists the hotel's unsynced reviews with their versions.
	// Read them before computing the rating, so the rating includes them.
	PendingReviews(ctx context.Context, hotelID int64) ([]ReviewVersion, error)
	// ComputeHotelRating averages and counts the hotel's live reviews.
	ComputeHotelRating(ctx context.Context, hotelID int64) (HotelRating, error)
	// MarkSynced marks the reviews synced, skipping any whose version changed
	// since PendingReviews read it: that edit is not in the sent rating.
	MarkSynced(ctx context.Context, reviews []ReviewVersion) error
}
