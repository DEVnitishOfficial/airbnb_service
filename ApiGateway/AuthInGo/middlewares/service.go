package middlewares

import (
	"AuthInGo/servicetoken"
	"crypto/subtle"
	"net/http"
)

// ServiceOr sends a request carrying the internal service token to service,
// and every other request to other (usually the user checks). It lets a
// backend call a gateway endpoint on its own behalf, for example to show
// reviewers' names to a guest who has no token to forward. With no token
// configured, every request goes to other.
func ServiceOr(internalToken string, service, other http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sent := r.Header.Get(servicetoken.Header)
		if internalToken != "" && sent != "" && subtle.ConstantTimeCompare([]byte(sent), []byte(internalToken)) == 1 {
			service.ServeHTTP(w, r)
			return
		}
		other.ServeHTTP(w, r)
	})
}
