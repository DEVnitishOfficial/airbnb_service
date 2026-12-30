package services

import (
	. "ReviewService/api"
	db "ReviewService/db/repositories"
	"ReviewService/dto"
	"ReviewService/models"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strconv"
)

var (
	ErrInvalidReviewID = errors.New("invalid review ID")
	ErrReviewNotFound  = db.ErrReviewNotFound
	ErrNotReviewOwner  = errors.New("review belongs to another user")
)

type ReviewService interface {
	GetReviewById(ctx context.Context, id string) (*models.Review, error)
	CreateReview(payload *dto.CreateReviewRequestDTO) (*models.Review, error)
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
}

func NewReviewService(_reviewRepository db.ReviewRepository) ReviewService {
	return &ReviewServiceImpl{
		reviewRepository: _reviewRepository,
	}
}

func (r *ReviewServiceImpl) GetReviewById(ctx context.Context, id string) (*models.Review, error) {
	fmt.Println("Fetching review in ReviewService")

	idInt, err := strconv.ParseInt(id, 10, 64)
	if err != nil {
		fmt.Println("Error parsing review ID:", err)
		return nil, fmt.Errorf("invalid review ID")
	}

	review, err := r.reviewRepository.GetByID(ctx, idInt)
	if err != nil {
		fmt.Println("Error fetching review:", err)
		return nil, err
	}
	return review, nil
}

func (r *ReviewServiceImpl) CreateReview(payload *dto.CreateReviewRequestDTO) (*models.Review, error) {
	fmt.Println("Creating review in ReviewService")

	// Validate rating range
	if payload.Rating < 1 || payload.Rating > 5 {
		return nil, fmt.Errorf("rating must be between 1 and 5")
	}

	// Call the repository to create the review
	review, err := r.reviewRepository.Create(payload.UserId, payload.BookingId, payload.HotelId, payload.Comment, payload.Rating)
	if err != nil {
		fmt.Println("Error creating review:", err)
		return nil, err
	}

	fmt.Println("Review created successfully:", review)
	return review, nil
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
	fmt.Println("Updating review in ReviewService")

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
		fmt.Println("Error updating review:", err)
		return nil, err
	}

	fmt.Println("Review updated successfully:", review)
	return review, nil
}

func (r *ReviewServiceImpl) DeleteReview(ctx context.Context, id string, userID int64) error {
	fmt.Println("Deleting review in ReviewService")

	idInt, err := r.ownedReviewID(ctx, id, userID)
	if err != nil {
		return err
	}

	err = r.reviewRepository.Delete(ctx, idInt, userID)
	if err != nil {
		fmt.Println("Error deleting review:", err)
		return err
	}

	fmt.Println("Review deleted successfully")
	return nil
}

func (r *ReviewServiceImpl) GetAllReviews() ([]*models.Review, error) {
	fmt.Println("Fetching all reviews in ReviewService")

	reviews, err := r.reviewRepository.GetAll()
	if err != nil {
		fmt.Println("Error fetching reviews:", err)
		return nil, err
	}
	return reviews, nil
}

func (r *ReviewServiceImpl) GetReviewsByUserId(userId string) ([]*models.Review, error) {
	fmt.Println("Fetching reviews by user ID in ReviewService")

	userIdInt, err := strconv.ParseInt(userId, 10, 64)
	if err != nil {
		fmt.Println("Error parsing user ID:", err)
		return nil, fmt.Errorf("invalid user ID")
	}

	reviews, err := r.reviewRepository.GetByUserId(userIdInt)
	if err != nil {
		fmt.Println("Error fetching reviews by user ID:", err)
		return nil, err
	}
	return reviews, nil
}

func (r *ReviewServiceImpl) GetReviewsByHotelId(ctx context.Context, hotelId string, authHeader string) ([]*models.ReviewWithUser, error) {
	fmt.Println("Fetching reviews by hotel ID in ReviewService")

	hotelIdInt, err := strconv.ParseInt(hotelId, 10, 64)
	if err != nil {
		fmt.Println("Error parsing hotel ID:", err)
		return nil, fmt.Errorf("invalid hotel ID")
	}

	reviews, err := r.reviewRepository.GetByHotelId(hotelIdInt)
	if err != nil {
		fmt.Println("Error fetching reviews by hotel ID:", err)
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
	fmt.Println("Extracted user IDs:", userIds)

	// Call the user service
	users, err := FetchUsersByIds(ctx, userIds, authHeader)
	if err != nil {
		return nil, err
	}

	fmt.Println("Fetched users:", users)

	// Map user info by ID
	userMap := make(map[int64]dto.UserDTO)
	for _, user := range users {
		userMap[user.Id] = user
	}

	// Combine responses into []*models.ReviewWithUser
	var result []*models.ReviewWithUser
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
	fmt.Println("Fetching reviews by booking ID in ReviewService")

	bookingIdInt, err := strconv.ParseInt(bookingId, 10, 64)
	if err != nil {
		fmt.Println("Error parsing booking ID:", err)
		return nil, fmt.Errorf("invalid booking ID")
	}

	reviews, err := r.reviewRepository.GetByBookingId(bookingIdInt)
	if err != nil {
		fmt.Println("Error fetching reviews by booking ID:", err)
		return nil, err
	}
	return reviews, nil
}
