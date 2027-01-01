package middlewares

import (
	"AuthInGo/requestctx"
	"AuthInGo/token"
	"AuthInGo/utils"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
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
			utils.WriteError(w, http.StatusUnauthorized, "Authorization header is required")
			return
		}

		tokenString, found := strings.CutPrefix(authHeader, "Bearer ")
		if !found || tokenString == "" {
			utils.WriteError(w, http.StatusUnauthorized, "Authorization header must be: Bearer <token>")
			return
		}

		claims, err := a.tokens.Parse(tokenString)
		if err != nil {
			utils.WriteError(w, http.StatusUnauthorized, "Invalid or expired token")
			return
		}

		ctx := requestctx.WithUser(r.Context(), strconv.FormatInt(claims.UserID, 10), claims.Email)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// AuthenticateIfPresent lets a request with no Authorization header through
// as a guest, and checks a sent token exactly like Authenticate: a bad or
// expired token is a 401, never a silent downgrade to guest.
func (a *Authenticator) AuthenticateIfPresent(next http.Handler) http.Handler {
	authenticated := a.Authenticate(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") == "" {
			next.ServeHTTP(w, r)
			return
		}
		authenticated.ServeHTTP(w, r)
	})
}

// roleCheck runs one role query for the authenticated user and lets the
// request through only if it returns true. Both role middlewares share it.
func (a *Authenticator) roleCheck(check func(userID int64) (bool, error)) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			userIDStr, ok := requestctx.UserID(r.Context())
			if !ok {
				utils.WriteError(w, http.StatusUnauthorized, "Authentication required")
				return
			}
			userID, err := strconv.ParseInt(userIDStr, 10, 64)
			if err != nil {
				utils.WriteError(w, http.StatusUnauthorized, "Authentication required")
				return
			}

			allowed, err := check(userID)
			if err != nil {
				// Log the cause, but never send database errors to the client.
				log.Printf("role check failed for user %d: %v", userID, err)
				utils.WriteError(w, http.StatusInternalServerError, "Internal server error")
				return
			}
			if !allowed {
				utils.WriteError(w, http.StatusForbidden, "Forbidden: you do not have the required role")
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

// TargetID reads the id of the user a request is about, such as a query or
// URL parameter. It returns "" when the request names no user.
type TargetID func(r *http.Request) string

// QueryParam reads the target user id from a query parameter (?id=7).
func QueryParam(name string) TargetID {
	return func(r *http.Request) string { return r.URL.Query().Get(name) }
}

// URLParam reads the target user id from a chi route parameter (/users/{id}).
func URLParam(name string) TargetID {
	return func(r *http.Request) string { return chi.URLParam(r, name) }
}

// RequireSelfOrAnyRole lets users act on their own record, and requires one
// of roles to act on anyone else's. Use it after Authenticate.
func (a *Authenticator) RequireSelfOrAnyRole(target TargetID, roles ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		roleGate := a.RequireAnyRole(roles...)(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			self, ok := requestctx.UserID(r.Context())
			if !ok {
				utils.WriteError(w, http.StatusUnauthorized, "Authentication required")
				return
			}
			if isSameUser(self, target(r)) {
				next.ServeHTTP(w, r)
				return
			}
			roleGate.ServeHTTP(w, r)
		})
	}
}

// isSameUser compares ids as numbers, so "007" and "7" match and anything
// that is not a positive integer never matches.
func isSameUser(self, target string) bool {
	selfID, err := strconv.ParseInt(self, 10, 64)
	if err != nil || selfID <= 0 {
		return false
	}
	targetID, err := strconv.ParseInt(target, 10, 64)
	return err == nil && targetID == selfID
}
