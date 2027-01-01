package services

import (
	. "ReviewService/api"
	clients "ReviewService/client"
	db "ReviewService/db/repositories"
	"ReviewService/dto"
	"ReviewService/models"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"time"
)

var (
	ErrInvalidReviewID = errors.New("invalid review ID")
	ErrReviewNotFound  = db.ErrReviewNotFound
	ErrNotReviewOwner  = errors.New("review belongs to another user")

	// Why a booking cannot be reviewed
	ErrBookingNotFound        = clients.ErrBookingNotFound
	ErrNotBookingOwner        = errors.New("booking belongs to another user")
	ErrBookingHotelMismatch   = errors.New("booking is for a different hotel")
	ErrBookingNotReviewable   = errors.New("only a confirmed booking can be reviewed")
	ErrStayNotFinished        = errors.New("a booking can be reviewed only after check-out")
	ErrBookingAlreadyReviewed = db.ErrBookingAlreadyReviewed
)

// Booking statuses whose guest may review the stay, once check-out has passed.
// PENDING, CANCELLED, EXPIRED, FAILED and REFUNDED bookings never had one.
var reviewableStatuses = map[string]bool{
	"CONFIRMED":   true,
	"CHECKED_IN":  true,
	"CHECKED_OUT": true,
	"COMPLETED":   true,
}

// BookingLookup fetches a booking from BookingService.
type BookingLookup interface {
	GetBooking(ctx context.Context, bookingID int64) (*clients.Booking, error)
}

type ReviewService interface {
	GetReviewById(ctx context.Context, id string) (*models.Review, error)
	// CreateReview checks the booking with BookingService first: it must be the
	// reviewer's, for that hotel, confirmed, and past check-out.
	CreateReview(ctx context.Context, payload *dto.CreateReviewRequestDTO) (*models.Review, error)
	// UpdateReview and DeleteReview act for userID and only on their own reviews.
	UpdateReview(ctx context.Context, id string, userID int64, payload *dto.UpdateReviewRequestDTO) (*models.Review, error)
	DeleteReview(ctx context.Context, id string, userID int64) error
	GetAllReviews() ([]*models.Review, error)
	GetReviewsByUserId(userId string) ([]*models.Review, error)
	GetReviewsByHotelId(ctx context.Context, hotelId string, authHeader string) ([]*models.ReviewWithUser, error)
	GetReviewsByBookingId(bookingId string) ([]*models.Review, error)
}

type ReviewServiceImpl struct {
	reviewRepository db.ReviewRepository
	bookings         BookingLookup
	now              func() time.Time
}

func NewReviewService(_reviewRepository db.ReviewRepository, bookings BookingLookup) ReviewService {
	return &ReviewServiceImpl{
		reviewRepository: _reviewRepository,
		bookings:         bookings,
		now:              time.Now,
	}
}

func (r *ReviewServiceImpl) GetReviewById(ctx context.Context, id string) (*models.Review, error) {
	slog.Debug("Fetching review in ReviewService")

	idInt, err := strconv.ParseInt(id, 10, 64)
	if err != nil {
		slog.ErrorContext(ctx, "Error parsing review ID", "err", err)
		return nil, fmt.Errorf("invalid review ID")
	}

	review, err := r.reviewRepository.GetByID(ctx, idInt)
	if err != nil {
		slog.ErrorContext(ctx, "Error fetching review", "err", err)
		return nil, err
	}
	return review, nil
}

func (r *ReviewServiceImpl) CreateReview(ctx context.Context, payload *dto.CreateReviewRequestDTO) (*models.Review, error) {
	slog.Debug("Creating review in ReviewService")

	// Validate rating range
	if payload.Rating < 1 || payload.Rating > 5 {
		return nil, fmt.Errorf("rating must be between 1 and 5")
	}

	if err := r.checkReviewable(ctx, payload); err != nil {
		return nil, err
	}

	// Call the repository to create the review
	review, err := r.reviewRepository.Create(payload.UserId, payload.BookingId, payload.HotelId, payload.Comment, payload.Rating)
	if err != nil {
		slog.ErrorContext(ctx, "Error creating review", "err", err)
		return nil, err
	}

	slog.Debug("Review created successfully", "value", review)
	return review, nil
}

// checkReviewable allows a review only of the reviewer's own stay at that hotel,
// confirmed and already checked out. One review per booking is enforced by
// the unique booking_id column, which also covers two requests at once.
func (r *ReviewServiceImpl) checkReviewable(ctx context.Context, payload *dto.CreateReviewRequestDTO) error {
	booking, err := r.bookings.GetBooking(ctx, payload.BookingId)
	if err != nil {
		if errors.Is(err, clients.ErrBookingNotFound) {
			return ErrBookingNotFound
		}
		return fmt.Errorf("check booking %d: %w", payload.BookingId, err)
	}
	switch {
	case booking.UserID != payload.UserId:
		return ErrNotBookingOwner
	case booking.HotelID != payload.HotelId:
		return ErrBookingHotelMismatch
	case !reviewableStatuses[booking.Status]:
		return ErrBookingNotReviewable
	case r.now().Before(booking.CheckOutDate):
		return ErrStayNotFinished
	}
	return nil
}

// ownedReviewID parses id and checks that the review exists and belongs to
// userID. It tells "not found" from "not yours" so the API can answer 404 or 403.
func (r *ReviewServiceImpl) ownedReviewID(ctx context.Context, id string, userID int64) (int64, error) {
	idInt, err := strconv.ParseInt(id, 10, 64)
	if err != nil || idInt <= 0 {
		return 0, ErrInvalidReviewID
	}
	review, err := r.reviewRepository.GetByID(ctx, idInt)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrReviewNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("load review %d for ownership check: %w", idInt, err)
	}
	if review.UserId != userID {
		return 0, ErrNotReviewOwner
	}
	return idInt, nil
}

func (r *ReviewServiceImpl) UpdateReview(ctx context.Context, id string, userID int64, payload *dto.UpdateReviewRequestDTO) (*models.Review, error) {
	slog.Debug("Updating review in ReviewService")

	idInt, err := r.ownedReviewID(ctx, id, userID)
	if err != nil {
		return nil, err
	}

	// Validate rating range
	if payload.Rating < 1 || payload.Rating > 5 {
		return nil, fmt.Errorf("rating must be between 1 and 5")
	}

	// Call the repository to update the review
	review, err := r.reviewRepository.Update(ctx, idInt, userID, payload.Comment, payload.Rating)
	if err != nil {
		slog.ErrorContext(ctx, "Error updating review", "err", err)
		return nil, err
	}

	slog.Debug("Review updated successfully", "value", review)
	return review, nil
}

func (r *ReviewServiceImpl) DeleteReview(ctx context.Context, id string, userID int64) error {
	slog.Debug("Deleting review in ReviewService")

	idInt, err := r.ownedReviewID(ctx, id, userID)
	if err != nil {
		return err
	}

	err = r.reviewRepository.Delete(ctx, idInt, userID)
	if err != nil {
		slog.ErrorContext(ctx, "Error deleting review", "err", err)
		return err
	}

	slog.Debug("Review deleted successfully")
	return nil
}

func (r *ReviewServiceImpl) GetAllReviews() ([]*models.Review, error) {
	slog.Debug("Fetching all reviews in ReviewService")

	reviews, err := r.reviewRepository.GetAll()
	if err != nil {
		slog.Error("Error fetching reviews", "err", err)
		return nil, err
	}
	return reviews, nil
}

func (r *ReviewServiceImpl) GetReviewsByUserId(userId string) ([]*models.Review, error) {
	slog.Debug("Fetching reviews by user ID in ReviewService")

	userIdInt, err := strconv.ParseInt(userId, 10, 64)
	if err != nil {
		slog.Error("Error parsing user ID", "err", err)
		return nil, fmt.Errorf("invalid user ID")
	}

	reviews, err := r.reviewRepository.GetByUserId(userIdInt)
	if err != nil {
		slog.Error("Error fetching reviews by user ID", "err", err)
		return nil, err
	}
	return reviews, nil
}

func (r *ReviewServiceImpl) GetReviewsByHotelId(ctx context.Context, hotelId string, authHeader string) ([]*models.ReviewWithUser, error) {
	slog.Debug("Fetching reviews by hotel ID in ReviewService")

	hotelIdInt, err := strconv.ParseInt(hotelId, 10, 64)
	if err != nil {
		slog.ErrorContext(ctx, "Error parsing hotel ID", "err", err)
		return nil, fmt.Errorf("invalid hotel ID")
	}

	reviews, err := r.reviewRepository.GetByHotelId(hotelIdInt)
	if err != nil {
		slog.ErrorContext(ctx, "Error fetching reviews by hotel ID", "err", err)
		return nil, err
	}
	// Extract userIds
	var userIds []int64
	seen := make(map[int64]bool)
	for _, rev := range reviews {
		if !seen[rev.UserId] {
			seen[rev.UserId] = true
			userIds = append(userIds, rev.UserId)
		}
	}
	slog.Debug("Extracted user IDs", "value", userIds)

	// Call the user service
	users, err := FetchUsersByIds(ctx, userIds, authHeader)
	if err != nil {
		return nil, err
	}

	// Map user info by ID
	userMap := make(map[int64]dto.UserDTO)
	for _, user := range users {
		userMap[user.Id] = user
	}

	// Combine responses into []*models.ReviewWithUser. Never nil, so a hotel
	// with no reviews answers [] rather than null.
	result := make([]*models.ReviewWithUser, 0, len(reviews))
	for _, rev := range reviews {
		u := userMap[rev.UserId]
		result = append(result, &models.ReviewWithUser{
			UserId:   rev.UserId,
			Username: u.UserName,
			Email:    u.Email,
			Comment:  rev.Comment,
			Rating:   rev.Rating,
			HotelId:  rev.HotelId,
		})
	}

	return result, nil
}

func (r *ReviewServiceImpl) GetReviewsByBookingId(bookingId string) ([]*models.Review, error) {
	slog.Debug("Fetching reviews by booking ID in ReviewService")

	bookingIdInt, err := strconv.ParseInt(bookingId, 10, 64)
	if err != nil {
		slog.Error("Error parsing booking ID", "err", err)
		return nil, fmt.Errorf("invalid booking ID")
	}

	reviews, err := r.reviewRepository.GetByBookingId(bookingIdInt)
	if err != nil {
		slog.Error("Error fetching reviews by booking ID", "err", err)
		return nil, err
	}
	return reviews, nil
}
