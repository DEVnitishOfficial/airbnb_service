package middlewares

import (
	"AuthInGo/servicetoken"
	"crypto/subtle"
	"net/http"
)

// fromService reports whether the request carries the internal service token.
// With no token configured, no request does.
func fromService(internalToken string, r *http.Request) bool {
	sent := r.Header.Get(servicetoken.Header)
	return internalToken != "" && sent != "" && subtle.ConstantTimeCompare([]byte(sent), []byte(internalToken)) == 1
}

// ServiceOr sends a request carrying the internal service token to service,
// and every other request to other (usually the user checks). It lets a
// backend call a gateway endpoint on its own behalf, for example to show
// reviewers' names to a guest who has no token to forward. With no token
// configured, every request goes to other.
func ServiceOr(internalToken string, service, other http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if fromService(internalToken, r) {
			service.ServeHTTP(w, r)
			return
		}
		other.ServeHTTP(w, r)
	})
}
