package dto

// MaxBulkUserIDs caps one bulk lookup, so a single request cannot walk the
// whole users table.
const MaxBulkUserIDs = 100

// PublicUserDto is what any signed-in user may see about another user: the
// name shown next to a review, never the email.
type PublicUserDto struct {
	ID       int64  `json:"id"`
	Username string `json:"username"`
}
