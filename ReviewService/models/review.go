package models

type Review struct {
	Id        int64   `json:"id"`
	UserId    int64   `json:"userId"`
	BookingId int64   `json:"bookingId"`
	HotelId   int64   `json:"hotelId"`
	Comment   string  `json:"comment"`
	Rating    int     `json:"rating"`
	CreatedAt string  `json:"createdAt"`
	UpdatedAt string  `json:"updatedAt"`
	DeletedAt *string `json:"deletedAt"`
	IsSynced  bool    `json:"isSynced"`
}

// ReviewWithUser is a review as anyone signed in may see it, with the
// reviewer's name but never their email address.
type ReviewWithUser struct {
	UserId   int64  `json:"userId"`
	Username string `json:"username"`
	Email    string `json:"-"`
	Comment  string `json:"comment"`
	Rating   int    `json:"rating"`
	HotelId  int64  `json:"hotelId"`
}
