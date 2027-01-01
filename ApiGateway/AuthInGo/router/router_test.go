package router

import (
	"AuthInGo/controllers"
	"AuthInGo/gateway"
	"AuthInGo/middlewares"
	"AuthInGo/token"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
)

// These tests walk every route on the real router, so a route added later
// without auth fails here instead of shipping open.

// publicRoutes may be called without a token. Anything else must return 401.
var publicRoutes = map[string]bool{
	"GET /ping":         true,
	"GET /health":       true, // probes
	"GET /ready":        true,
	"GET /openapi.yaml": true, // the API document
	"POST /signup":      true,
	"POST /signin":      true,
	// Guests browse hotels, room types and reviews (gateway.Guest)
	"GET /hotelService/api/v1/hotels/allhotel":                 true,
	"GET /hotelService/api/v1/hotels/search":                   true,
	"GET /hotelService/api/v1/hotels/id/{id}":                  true,
	"GET /hotelService/api/v1/room-categories/hotel/{hotelId}": true,
	"GET /hotelService/api/v1/room-categories/{id}":            true,
	"POST /hotelService/api/v1/rooms/available":                true,
	"GET /reviewService/reviews/hotel":                         true,
}

// adminOnly routes must return 403 to a signed-in user without the admin role.
var adminOnly = []string{
	"GET /alluser",
	"GET /permission/getbyid/{id}",
	"GET /permission/getbyname/{name}",
	"GET /permission/getall",
	"POST /permission/create",
	"DELETE /permission/deletebyid/{id}",
	"PUT /permission/updatebyid/{id}",
	"GET /role/getall",
	"POST /role/create",
	"GET /rolepermission/getall",
	"GET /userrole/getallusersandtheirroles",
	"POST /userrole/{userId}/assignrole/{roleId}",
}

// selfOrAdmin routes must return 403 when a user asks about someone else.
var selfOrAdmin = []string{
	"GET /getbyid?id={other}",
	"GET /userrole/getbyuserid/{other}",
	"GET /userrole/{other}/hasrole/admin",
	"GET /userrole/{other}/hasallroles",
	"GET /userrole/{other}/hasanyrole",
}

const signedInUserID = 5

// userOnlyRoles is a RoleChecker for someone with the "user" role and nothing
// else.
type userOnlyRoles struct{}

func (userOnlyRoles) HasAnyRole(_ int64, roles []string) (bool, error) {
	return slices.Contains(roles, "user"), nil
}

func (userOnlyRoles) HasAllRoles(_ int64, roles []string) (bool, error) {
	for _, r := range roles {
		if r != "user" {
			return false, nil
		}
	}
	return true, nil
}

// newTestRouter builds the real router. Controllers have no services because
// every request in these tests must be stopped before it reaches a handler.
func newTestRouter(t *testing.T) (*chi.Mux, string) {
	t.Helper()
	return newTestRouterWithCORS(t, nil, 1000)
}

// newTestRouterWithCORS is newTestRouter with the given browser origins allowed
// and the given per-client limit (requests a minute, for every route).
func newTestRouterWithCORS(t *testing.T, origins []string, perMinute int) (*chi.Mux, string) {
	t.Helper()
	tokens, err := token.NewManager(strings.Repeat("k", token.MinSecretLength), time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	userToken, err := tokens.Issue(signedInUserID, "user@example.com")
	if err != nil {
		t.Fatal(err)
	}
	auth := middlewares.NewAuthenticator(tokens, userOnlyRoles{})
	limits, err := middlewares.NewRateLimits(perMinute, perMinute, nil)
	if err != nil {
		t.Fatal(err)
	}
	mux := SetUpRouter(middlewares.NewCORS(origins), limits.Middleware, http.HandlerFunc(controllers.HealthHandler), auth, "", gateway.DefaultServices(gateway.Upstreams{Hotel: gateway.DefaultHotelURL, Booking: gateway.DefaultBookingURL, Review: gateway.DefaultReviewURL}),
		NewUserRouter(*controllers.NewUserController(nil), auth, ""),
		NewRoleRouter(*controllers.NewRoleController(nil), auth),
		NewPermissionRouter(*controllers.NewPermissionController(nil), auth),
		NewRolePermissionRouter(*controllers.NewRolePermissionController(nil), auth),
		NewUserRoleRouter(*controllers.NewUserRoleController(nil), auth),
	)
	return mux, userToken
}

var ipCounter atomic.Int64

// reachedHandler is the status send reports when a request got past every
// middleware to a handler. The handlers have no services, so they panic.
const reachedHandler = -1

// send makes a request from a fresh client IP each time, so the per-IP rate
// limiter never answers instead of the auth middleware.
func send(mux http.Handler, method, path, bearer string) (code int) {
	req := httptest.NewRequest(method, path, nil)
	n := ipCounter.Add(1)
	req.RemoteAddr = fmt.Sprintf("10.%d.%d.%d:1234", (n>>16)&255, (n>>8)&255, n&255)
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	defer func() {
		if recover() != nil {
			code = reachedHandler
		}
	}()
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec.Code
}

// describe turns a send result into words for a failure message.
func describe(code int) string {
	if code == reachedHandler {
		return "reached the handler"
	}
	return fmt.Sprintf("status %d", code)
}

// concretePath fills route parameters and wildcards with sample values.
func concretePath(pattern string) string {
	parts := strings.Split(pattern, "/")
	for i, p := range parts {
		if strings.HasPrefix(p, "{") || p == "*" {
			parts[i] = "1"
		}
	}
	return strings.Join(parts, "/")
}

func TestEveryNonPublicRouteRequiresAToken(t *testing.T) {
	mux, _ := newTestRouter(t)
	checked := 0
	err := chi.Walk(mux, func(method, route string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		key := method + " " + route
		if publicRoutes[key] || publicRoutes["* "+route] {
			return nil
		}
		checked++
		if code := send(mux, method, concretePath(route), ""); code != http.StatusUnauthorized {
			t.Errorf("%s without a token: %s, want 401", key, describe(code))
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if checked < 30 {
		t.Fatalf("only %d routes checked; did route registration change?", checked)
	}
}

func TestAdminOnlyRoutesRejectAPlainUser(t *testing.T) {
	mux, userToken := newTestRouter(t)
	for _, route := range adminOnly {
		method, path, _ := strings.Cut(route, " ")
		if code := send(mux, method, concretePath(path), userToken); code != http.StatusForbidden {
			t.Errorf("%s as a plain user: %s, want 403", route, describe(code))
		}
	}
}

func TestSelfOrAdminRoutesRejectOtherUsers(t *testing.T) {
	mux, userToken := newTestRouter(t)
	other := fmt.Sprint(signedInUserID + 1)
	for _, route := range selfOrAdmin {
		method, path, _ := strings.Cut(route, " ")
		path = strings.ReplaceAll(path, "{other}", other)
		if code := send(mux, method, path, userToken); code != http.StatusForbidden {
			t.Errorf("%s as user %d: %s, want 403", path, signedInUserID, describe(code))
		}
	}
}

// Preflights run before the rate limiter: a browser sends one before most
// calls, so they must not use up the client's budget, and a 429 must still
// carry CORS headers or the frontend can't read it.
func TestCORSRunsBeforeTheRateLimiter(t *testing.T) {
	const origin = "https://app.example.com"
	mux, _ := newTestRouterWithCORS(t, []string{origin}, 5)

	request := func(method string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "/ping", nil)
		req.RemoteAddr = "192.0.2.77:1234" // one client for the whole test
		req.Header.Set("Origin", origin)
		if method == http.MethodOptions {
			req.Header.Set("Access-Control-Request-Method", http.MethodGet)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}

	for i := 0; i < 20; i++ {
		if rec := request(http.MethodOptions); rec.Code == http.StatusTooManyRequests {
			t.Fatalf("preflight %d was rate limited", i+1)
		}
	}

	var limited *httptest.ResponseRecorder
	for i := 0; i < 20 && limited == nil; i++ {
		if rec := request(http.MethodGet); rec.Code == http.StatusTooManyRequests {
			limited = rec
		}
	}
	if limited == nil {
		t.Fatal("expected the rate limiter to answer 429 eventually")
	}
	if got := limited.Header().Get("Access-Control-Allow-Origin"); got != origin {
		t.Errorf("429 Allow-Origin %q, want %q", got, origin)
	}
}

// Probes sit outside the rate limiter: Docker polls /ready from one address,
// and a low client limit must not make a healthy gateway look unhealthy.
func TestProbesAreNotRateLimited(t *testing.T) {
	mux, _ := newTestRouterWithCORS(t, nil, 2)

	request := func(path string) int {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.RemoteAddr = "192.0.2.88:1234" // one client for the whole test
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec.Code
	}

	limited := false
	for i := 0; i < 10 && !limited; i++ {
		limited = request("/ping") == http.StatusTooManyRequests
	}
	if !limited {
		t.Fatal("expected /ping to be rate limited after the budget ran out")
	}
	for _, path := range []string{"/health", "/ready"} {
		for i := 0; i < 10; i++ {
			if code := request(path); code != http.StatusOK {
				t.Fatalf("%s call %d: status %d, want 200", path, i+1, code)
			}
		}
	}
}
