// Package requestctx carries the caller's identity through a request.
package requestctx

import "context"

type key int

const userIDKey key = iota

// WithUserID returns a copy of ctx that carries the caller's user ID.
func WithUserID(ctx context.Context, id int64) context.Context {
	return context.WithValue(ctx, userIDKey, id)
}

// UserID returns the caller's user ID, if one was set.
func UserID(ctx context.Context) (int64, bool) {
	id, ok := ctx.Value(userIDKey).(int64)
	return id, ok
}
