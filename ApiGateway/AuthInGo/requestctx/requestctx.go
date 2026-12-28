// Package requestctx stores the authenticated user on a request context.
//
// The keys are an unexported type, so no other package can write a value
// under the same key and pretend to be the authenticated user.
package requestctx

import "context"

type key int

const (
	userIDKey key = iota
	emailKey
)

// WithUser returns a copy of ctx that carries the authenticated user.
func WithUser(ctx context.Context, userID string, email string) context.Context {
	ctx = context.WithValue(ctx, userIDKey, userID)
	return context.WithValue(ctx, emailKey, email)
}

// UserID returns the authenticated user's id, or false if the request was
// not authenticated.
func UserID(ctx context.Context) (string, bool) {
	id, ok := ctx.Value(userIDKey).(string)
	return id, ok && id != ""
}

// Email returns the authenticated user's email, or false if the request was
// not authenticated.
func Email(ctx context.Context) (string, bool) {
	email, ok := ctx.Value(emailKey).(string)
	return email, ok && email != ""
}
