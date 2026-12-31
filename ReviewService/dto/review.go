package dto

type CreateReviewRequestDTO struct {
	// UserId comes from the gateway's X-User-ID header, never from the body.
	UserId int64 `json:"-"`
	// Positive and within BookingService's INT ids, so a bad id is a 400 here
	// rather than a failed lookup
	BookingId int64  `json:"bookingId" validate:"required,min=1,max=2147483647"`
	HotelId   int64  `json:"hotelId" validate:"required,min=1,max=2147483647"`
	Comment   string `json:"comment" validate:"required,min=1,max=1000"`
	Rating    int    `json:"rating" validate:"required,min=1,max=5"`
}

type UpdateReviewRequestDTO struct {
	Comment string `json:"comment" validate:"required,min=1,max=1000"`
	Rating  int    `json:"rating" validate:"required,min=1,max=5"`
}

type ReviewResponseDTO struct {
	Id        int64   `json:"id"`
	UserId    int64   `json:"userId"`
	BookingId int64   `json:"bookingId"`
	HotelId   int64   `json:"hotelId"`
	Comment   string  `json:"comment"`
	Rating    int     `json:"rating"`
	CreatedAt string  `json:"createdAt"`
	UpdatedAt string  `json:"updatedAt"`
	DeletedAt *string `json:"deletedAt,omitempty"`
	IsSynced  bool    `json:"isSynced"`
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
