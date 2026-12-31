package dto

type CreateReviewRequestDTO struct {
	// UserId comes from the gateway's X-User-ID header, never from the body.
	UserId int64 `json:"-"`
	// Positive and within BookingService's INT ids, so a bad id is a 400 here
	// rather than a failed lookup
	BookingId int64  `json:"booking_id" validate:"required,min=1,max=2147483647"`
	HotelId   int64  `json:"hotel_id" validate:"required,min=1,max=2147483647"`
	Comment   string `json:"comment" validate:"required,min=1,max=1000"`
	Rating    int    `json:"rating" validate:"required,min=1,max=5"`
}

type UpdateReviewRequestDTO struct {
	Comment string `json:"comment" validate:"required,min=1,max=1000"`
	Rating  int    `json:"rating" validate:"required,min=1,max=5"`
}

type ReviewResponseDTO struct {
	Id        int64   `json:"id"`
	UserId    int64   `json:"user_id"`
	BookingId int64   `json:"booking_id"`
	HotelId   int64   `json:"hotel_id"`
	Comment   string  `json:"comment"`
	Rating    int     `json:"rating"`
	CreatedAt string  `json:"created_at"`
	UpdatedAt string  `json:"updated_at"`
	DeletedAt *string `json:"deleted_at,omitempty"`
	IsSynced  bool    `json:"is_synced"`
}

// UserDTO is what the auth service returns about a reviewer. It has no
// password field: the gateway never sends one, and a field that can only hold a
// secret should not exist here.
type UserDTO struct {
	Id        int64  `json:"id"`
	UserName  string `json:"username"`
	Email     string `json:"email"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}
