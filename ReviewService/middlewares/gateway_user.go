package middlewares

import (
	"ReviewService/requestctx"
	"ReviewService/utils"
	"errors"
	"net/http"
	"strconv"
)

// UserIDHeader is set by the API gateway from the verified JWT. The gateway
// overwrites any value a client sends, so it is the only trusted source of
// the caller's identity. User IDs in request bodies are never trusted.
const UserIDHeader = "X-User-ID"

// MaxUserID is the largest ID accepted, 2^53-1. User IDs travel as JSON
// numbers between services, and JavaScript loses precision above this, so
// the limit matches BookingService's check.
const MaxUserID = 1<<53 - 1

var errNoUser = errors.New("missing or invalid " + UserIDHeader)

// RequireGatewayUser rejects requests without a valid X-User-ID and puts the
// caller's ID in the request context.
func RequireGatewayUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.Header.Get(UserIDHeader), 10, 64)
		if err != nil || id <= 0 || id > MaxUserID {
			utils.WriteJsonErrorResponse(w, http.StatusUnauthorized, "Unauthorized", errNoUser)
			return
		}
		next.ServeHTTP(w, r.WithContext(requestctx.WithUserID(r.Context(), id)))
	})
}
