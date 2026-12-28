package middlewares

import (
	"AuthInGo/requestctx"
	"AuthInGo/token"
	"log"
	"net/http"
	"strconv"
	"strings"
)

// TokenParser verifies an access token and returns its claims.
type TokenParser interface {
	Parse(tokenString string) (*token.Claims, error)
}

// RoleChecker answers role questions for a user. In the app it is the user
// role repository, built once on the shared database pool.
type RoleChecker interface {
	HasAllRoles(userID int64, roleNames []string) (bool, error)
	HasAnyRole(userID int64, roleNames []string) (bool, error)
}

// Authenticator holds what the auth and role middlewares need. It is built
// once at startup, so every request reuses the same validated secret and the
// same database pool instead of creating its own.
type Authenticator struct {
	tokens TokenParser
	roles  RoleChecker
}

func NewAuthenticator(tokens TokenParser, roles RoleChecker) *Authenticator {
	return &Authenticator{tokens: tokens, roles: roles}
}

// Authenticate rejects a request with 401 unless it carries a valid, unexpired
// "Authorization: Bearer <token>" header, and puts the user on the context.
func (a *Authenticator) Authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader := r.Header.Get("Authorization")
		if authHeader == "" {
			http.Error(w, "Authorization header is required", http.StatusUnauthorized)
			return
		}

		tokenString, found := strings.CutPrefix(authHeader, "Bearer ")
		if !found || tokenString == "" {
			http.Error(w, "Authorization header must be: Bearer <token>", http.StatusUnauthorized)
			return
		}

		claims, err := a.tokens.Parse(tokenString)
		if err != nil {
			http.Error(w, "Invalid or expired token", http.StatusUnauthorized)
			return
		}

		ctx := requestctx.WithUser(r.Context(), strconv.FormatInt(claims.UserID, 10), claims.Email)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// roleCheck runs one role query for the authenticated user and lets the
// request through only if it returns true. Both role middlewares share it.
func (a *Authenticator) roleCheck(check func(userID int64) (bool, error)) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			userIDStr, ok := requestctx.UserID(r.Context())
			if !ok {
				http.Error(w, "Authentication required", http.StatusUnauthorized)
				return
			}
			userID, err := strconv.ParseInt(userIDStr, 10, 64)
			if err != nil {
				http.Error(w, "Authentication required", http.StatusUnauthorized)
				return
			}

			allowed, err := check(userID)
			if err != nil {
				// Log the cause, but never send database errors to the client.
				log.Printf("role check failed for user %d: %v", userID, err)
				http.Error(w, "Internal server error", http.StatusInternalServerError)
				return
			}
			if !allowed {
				http.Error(w, "Forbidden: you do not have the required role", http.StatusForbidden)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

// RequireAllRoles lets a request through only if the user has every role.
// Use it after Authenticate.
func (a *Authenticator) RequireAllRoles(roles ...string) func(http.Handler) http.Handler {
	return a.roleCheck(func(userID int64) (bool, error) {
		return a.roles.HasAllRoles(userID, roles)
	})
}

// RequireAnyRole lets a request through if the user has at least one role.
// Use it after Authenticate.
func (a *Authenticator) RequireAnyRole(roles ...string) func(http.Handler) http.Handler {
	return a.roleCheck(func(userID int64) (bool, error) {
		return a.roles.HasAnyRole(userID, roles)
	})
}
