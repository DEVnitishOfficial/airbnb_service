package controllers

import (
	"ReviewService/dto"
	"ReviewService/requestctx"
	"ReviewService/services"
	"ReviewService/utils"
	"errors"
	"fmt"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

// idQuery reads a positive integer ID from the query string. On a missing or
// malformed value it writes a 400 and returns false. Handlers log the parsed
// number, never the raw text: a raw value could carry newlines and forge log lines.
func idQuery(w http.ResponseWriter, r *http.Request, name, label string) (int64, bool) {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		utils.WriteJsonErrorResponse(w, http.StatusBadRequest, label+" is required", fmt.Errorf("missing %s", name))
		return 0, false
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		utils.WriteJsonErrorResponse(w, http.StatusBadRequest, label+" must be a positive integer", fmt.Errorf("invalid %s", name))
		return 0, false
	}
	return id, true
}

type ReviewController struct {
	ReviewService services.ReviewService
}

func NewReviewController(_reviewService services.ReviewService) *ReviewController {
	return &ReviewController{
		ReviewService: _reviewService,
	}
}

func (rc *ReviewController) GetReviewById(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Fetching review by ID in ReviewController")

	reviewId := chi.URLParam(r, "id")
	if reviewId == "" {
		utils.WriteJsonErrorResponse(w, http.StatusBadRequest, "Review ID is required", fmt.Errorf("missing review ID"))
		return
	}

	review, err := rc.ReviewService.GetReviewById(r.Context(), reviewId)
	if err != nil {
		utils.WriteJsonErrorResponse(w, http.StatusInternalServerError, "Failed to fetch review", err)
		return
	}
	if review == nil {
		utils.WriteJsonErrorResponse(w, http.StatusNotFound, "Review not found", fmt.Errorf("review with ID %s not found", reviewId))
		return
	}
	utils.WriteJsonSuccessResponse(w, http.StatusOK, "Review fetched successfully", review)
	fmt.Println("Review fetched successfully:", review)
}

func (rc *ReviewController) CreateReview(w http.ResponseWriter, r *http.Request) {
	userID, ok := requestctx.UserID(r.Context())
	if !ok {
		utils.WriteJsonErrorResponse(w, http.StatusUnauthorized, "Unauthorized", errors.New("missing user identity"))
		return
	}
	payload := r.Context().Value("payload").(dto.CreateReviewRequestDTO)
	// The author is whoever the gateway authenticated, whatever the body says.
	payload.UserId = userID

	fmt.Println("Payload received:", payload)

	review, err := rc.ReviewService.CreateReview(r.Context(), &payload)

	if err != nil {
		writeCreateReviewError(w, err)
		return
	}

	utils.WriteJsonSuccessResponse(w, http.StatusCreated, "Review created successfully", review)
	fmt.Println("Review created successfully:", review)
}

func (rc *ReviewController) UpdateReview(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Updating review in ReviewController")

	reviewId := chi.URLParam(r, "id")
	if reviewId == "" {
		utils.WriteJsonErrorResponse(w, http.StatusBadRequest, "Review ID is required", fmt.Errorf("missing review ID"))
		return
	}

	userID, ok := requestctx.UserID(r.Context())
	if !ok {
		utils.WriteJsonErrorResponse(w, http.StatusUnauthorized, "Unauthorized", errors.New("missing user identity"))
		return
	}

	payload := r.Context().Value("payload").(dto.UpdateReviewRequestDTO)

	fmt.Println("Payload received:", payload)

	review, err := rc.ReviewService.UpdateReview(r.Context(), reviewId, userID, &payload)

	if err != nil {
		writeOwnedReviewError(w, "Failed to update review", err)
		return
	}

	utils.WriteJsonSuccessResponse(w, http.StatusOK, "Review updated successfully", review)
	fmt.Println("Review updated successfully:", review)
}

func (rc *ReviewController) DeleteReview(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Deleting review in ReviewController")

	reviewId := chi.URLParam(r, "id")
	if reviewId == "" {
		utils.WriteJsonErrorResponse(w, http.StatusBadRequest, "Review ID is required", fmt.Errorf("missing review ID"))
		return
	}

	userID, ok := requestctx.UserID(r.Context())
	if !ok {
		utils.WriteJsonErrorResponse(w, http.StatusUnauthorized, "Unauthorized", errors.New("missing user identity"))
		return
	}

	err := rc.ReviewService.DeleteReview(r.Context(), reviewId, userID)

	if err != nil {
		writeOwnedReviewError(w, "Failed to delete review", err)
		return
	}

	utils.WriteJsonSuccessResponse(w, http.StatusOK, "Review deleted successfully", nil)
	fmt.Println("Review deleted successfully")
}

func (rc *ReviewController) GetAllReviews(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Fetching all reviews in ReviewController")

	reviews, err := rc.ReviewService.GetAllReviews()
	if err != nil {
		utils.WriteJsonErrorResponse(w, http.StatusInternalServerError, "Failed to fetch reviews", err)
		return
	}

	utils.WriteJsonSuccessResponse(w, http.StatusOK, "Reviews fetched successfully", reviews)
	fmt.Println("Reviews fetched successfully, count:", len(reviews))
}

func (rc *ReviewController) GetReviewsByUserId(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Fetching reviews by user ID in ReviewController")

	id, ok := idQuery(w, r, "userId", "User ID")
	if !ok {
		return
	}
	userId := strconv.FormatInt(id, 10)

	reviews, err := rc.ReviewService.GetReviewsByUserId(userId)
	if err != nil {
		utils.WriteJsonErrorResponse(w, http.StatusInternalServerError, "Failed to fetch reviews by user ID", err)
		return
	}

	utils.WriteJsonSuccessResponse(w, http.StatusOK, "Reviews fetched successfully", reviews)
	fmt.Println("Reviews fetched successfully for user ID:", id, "count:", len(reviews))
}

func (rc *ReviewController) GetReviewsByHotelId(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Fetching reviews by hotel ID in ReviewController")

	// Forwarded to the auth service; never log it, it is the caller's credential.
	authHeader := r.Header.Get("Authorization")

	id, ok := idQuery(w, r, "hotelId", "Hotel ID")
	if !ok {
		return
	}
	hotelId := strconv.FormatInt(id, 10)

	reviews, err := rc.ReviewService.GetReviewsByHotelId(r.Context(), hotelId, authHeader)
	if err != nil {
		utils.WriteJsonErrorResponse(w, http.StatusInternalServerError, "Failed to fetch reviews by hotel ID", err)
		return
	}

	utils.WriteJsonSuccessResponse(w, http.StatusOK, "Reviews fetched successfully", reviews)
	fmt.Println("Reviews fetched successfully for hotel ID:", id, "count:", len(reviews))
}

func (rc *ReviewController) GetReviewsByBookingId(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Fetching reviews by booking ID in ReviewController")

	id, ok := idQuery(w, r, "bookingId", "Booking ID")
	if !ok {
		return
	}
	bookingId := strconv.FormatInt(id, 10)

	reviews, err := rc.ReviewService.GetReviewsByBookingId(bookingId)
	if err != nil {
		utils.WriteJsonErrorResponse(w, http.StatusInternalServerError, "Failed to fetch reviews by booking ID", err)
		return
	}

	utils.WriteJsonSuccessResponse(w, http.StatusOK, "Reviews fetched successfully", reviews)
	fmt.Println("Reviews fetched successfully for booking ID:", id, "count:", len(reviews))
}

// writeCreateReviewError maps why a review was refused to a status code.
func writeCreateReviewError(w http.ResponseWriter, err error) {
	const message = "Failed to create review"
	switch {
	case errors.Is(err, services.ErrBookingNotFound):
		utils.WriteJsonErrorResponse(w, http.StatusNotFound, message, err)
	case errors.Is(err, services.ErrNotBookingOwner):
		utils.WriteJsonErrorResponse(w, http.StatusForbidden, message, err)
	case errors.Is(err, services.ErrBookingHotelMismatch):
		utils.WriteJsonErrorResponse(w, http.StatusBadRequest, message, err)
	case errors.Is(err, services.ErrBookingNotReviewable),
		errors.Is(err, services.ErrStayNotFinished),
		errors.Is(err, services.ErrBookingAlreadyReviewed):
		utils.WriteJsonErrorResponse(w, http.StatusConflict, message, err)
	default:
		// BookingService or database details stay in the logs, not in the response.
		fmt.Println(message+":", err)
		utils.WriteJsonErrorResponse(w, http.StatusInternalServerError, message, errors.New("internal error"))
	}
}

// writeOwnedReviewError maps the errors of an edit or delete to a status code.
func writeOwnedReviewError(w http.ResponseWriter, message string, err error) {
	switch {
	case errors.Is(err, services.ErrInvalidReviewID):
		utils.WriteJsonErrorResponse(w, http.StatusBadRequest, message, err)
	case errors.Is(err, services.ErrReviewNotFound):
		utils.WriteJsonErrorResponse(w, http.StatusNotFound, message, err)
	case errors.Is(err, services.ErrNotReviewOwner):
		utils.WriteJsonErrorResponse(w, http.StatusForbidden, message, err)
	default:
		// Database details stay in the logs, not in the response.
		fmt.Println(message+":", err)
		utils.WriteJsonErrorResponse(w, http.StatusInternalServerError, message, errors.New("internal error"))
	}
}
