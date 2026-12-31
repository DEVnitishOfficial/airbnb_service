package middlewares

import (
	"ReviewService/servicetoken"
	"ReviewService/utils"
	"crypto/sha256"
	"crypto/subtle"
	"net/http"
)

// RequireInternalToken rejects any request without the shared internal token
// with 401. The gateway adds the token to every request it forwards, so a
// request without it reached this service's port directly and its X-User-ID
// cannot be trusted. With no usable token configured, nothing gets through.
func RequireInternalToken(expected string) func(http.Handler) http.Handler {
	configured := servicetoken.Validate(expected) == nil
	// Comparing fixed-length digests in constant time leaks neither the
	// token's length nor how many leading bytes a guess got right.
	want := sha256.Sum256([]byte(expected))

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			got := sha256.Sum256([]byte(r.Header.Get(servicetoken.Header)))
			if !configured || subtle.ConstantTimeCompare(got[:], want[:]) != 1 {
				utils.WriteJsonErrorResponse(w, http.StatusUnauthorized, "Unauthorized", nil)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
