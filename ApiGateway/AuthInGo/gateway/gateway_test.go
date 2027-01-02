package gateway

import (
	"AuthInGo/middlewares"
	"AuthInGo/servicetoken"
	"AuthInGo/token"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	plainUserID = 1
	adminUserID = 2
)

var internalToken = strings.Repeat("i", servicetoken.MinLength)

// rolesByUser gives user 1 the "user" role and user 2 "user" and "admin".
type rolesByUser struct{}

func (rolesByUser) roles(id int64) []string {
	if id == adminUserID {
		return []string{"user", "admin"}
	}
	return []string{"user"}
}

func (r rolesByUser) HasAnyRole(id int64, want []string) (bool, error) {
	for _, role := range want {
		if slices.Contains(r.roles(id), role) {
			return true, nil
		}
	}
	return false, nil
}

func (r rolesByUser) HasAllRoles(id int64, want []string) (bool, error) {
	for _, role := range want {
		if !slices.Contains(r.roles(id), role) {
			return false, nil
		}
	}
	return true, nil
}

// backend records every request that reaches it.
type backend struct {
	mu     sync.Mutex
	hits   []*http.Request
	bodies [][]byte
}

func (b *backend) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	b.mu.Lock()
	b.hits = append(b.hits, r.Clone(r.Context()))
	b.bodies = append(b.bodies, body)
	b.mu.Unlock()
	w.WriteHeader(http.StatusTeapot) // distinctive, so tests know the backend answered
}

func (b *backend) count() int {
	b.mu.Lock()
	defer b.mu.Unlock()
	return len(b.hits)
}

func (b *backend) last() *http.Request {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.hits[len(b.hits)-1]
}

type fixture struct {
	gateway    http.Handler
	hotel      *backend
	booking    *backend
	userToken  string
	adminToken string
}

// newFixture points the real hotel route list at a fake backend.
func newFixture(t *testing.T) *fixture {
	t.Helper()
	tokens, err := token.NewManager(strings.Repeat("k", token.MinSecretLength), time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	userToken, err := tokens.Issue(plainUserID, "user@example.com")
	if err != nil {
		t.Fatalf("issue user token: %v", err)
	}
	adminToken, err := tokens.Issue(adminUserID, "admin@example.com")
	if err != nil {
		t.Fatalf("issue admin token: %v", err)
	}

	hotel := &backend{}
	server := httptest.NewServer(hotel)
	t.Cleanup(server.Close)

	services := DefaultServices(Upstreams{Hotel: DefaultHotelURL, Booking: DefaultBookingURL, Review: DefaultReviewURL})
	if services[0].Prefix != "/hotelService" {
		t.Fatalf("expected hotel service first, got %s", services[0].Prefix)
	}
	services[0].Target = server.URL

	booking := &backend{}
	bookingServer := httptest.NewServer(booking)
	t.Cleanup(bookingServer.Close)
	if services[1].Prefix != "/bookingService" {
		t.Fatalf("expected booking service second, got %s", services[1].Prefix)
	}
	services[1].Target = bookingServer.URL

	auth := middlewares.NewAuthenticator(tokens, rolesByUser{})
	return &fixture{
		gateway:    NewGatewayRouter(auth, services, internalToken),
		hotel:      hotel,
		booking:    booking,
		userToken:  userToken,
		adminToken: adminToken,
	}
}

func (f *fixture) send(method, target, bearer string) int {
	req := httptest.NewRequest(method, target, nil)
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	f.gateway.ServeHTTP(rec, req)
	return rec.Code
}

func TestAllowedRouteIsForwardedWithPrefixStripped(t *testing.T) {
	f := newFixture(t)

	code := f.send(http.MethodGet, "/hotelService/api/v1/hotels/search?city=goa", f.userToken)

	if code != http.StatusTeapot {
		t.Fatalf("status = %d, want the backend's 418", code)
	}
	got := f.hotel.last()
	if got.Method != http.MethodGet || got.URL.Path != "/api/v1/hotels/search" || got.URL.RawQuery != "city=goa" {
		t.Fatalf("backend got %s %s?%s", got.Method, got.URL.Path, got.URL.RawQuery)
	}
	if id := got.Header.Get("X-User-ID"); id != "1" {
		t.Fatalf("X-User-ID = %q, want 1", id)
	}
	if tok := got.Header.Get(servicetoken.Header); tok != internalToken {
		t.Fatalf("%s = %q, want the gateway's internal token", servicetoken.Header, tok)
	}
}

func TestInternalRoutesAreNotExposed(t *testing.T) {
	f := newFixture(t)
	internal := []struct{ method, path string }{
		{http.MethodPost, "/api/v1/rooms/release"},
		{http.MethodPut, "/api/v1/rooms/update-booking-ids"},
		{http.MethodPost, "/api/v1/room-scheduler/start"},
		{http.MethodPut, "/api/v1/hotels/4/rating"},
		{http.MethodGet, "/api/v1/ping"},
		{http.MethodGet, "/api/v1/ping/health"},
		{http.MethodGet, "/api/v1/not-a-route"},
	}
	for _, rt := range internal {
		// Even an admin cannot reach them: they are not on the list at all.
		if code := f.send(rt.method, "/hotelService"+rt.path, f.adminToken); code != http.StatusNotFound {
			t.Errorf("%s %s as admin: status %d, want 404", rt.method, rt.path, code)
		}
	}
	// BookingService lets other services read a booking (ReviewService checks a
	// review is for the reviewer's own stay); no end user may.
	if code := f.send(http.MethodGet, "/bookingService/api/v1/internal/bookings/2", f.adminToken); code != http.StatusNotFound {
		t.Errorf("GET internal booking as admin: status %d, want 404", code)
	}
	if n := f.hotel.count() + f.booking.count(); n != 0 {
		t.Fatalf("backends were called %d times, want 0", n)
	}
}

func TestWrongMethodOnListedPathIsNotFound(t *testing.T) {
	f := newFixture(t)
	// GET /hotels/search is listed, DELETE is not.
	if code := f.send(http.MethodDelete, "/hotelService/api/v1/hotels/search", f.adminToken); code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", code)
	}
	if f.hotel.count() != 0 {
		t.Fatal("backend should not be called")
	}
}

func TestAdminRoutes(t *testing.T) {
	adminRoutes := []struct{ method, path string }{
		{http.MethodPost, "/api/v1/hotels"},
		{http.MethodPut, "/api/v1/hotels/updateById/7"},
		{http.MethodDelete, "/api/v1/hotels/deleteById/7"},
		{http.MethodPost, "/api/v1/room-generation"},
		{http.MethodPost, "/api/v1/room-categories"},
		{http.MethodDelete, "/api/v1/room-categories/7"},
	}
	for _, rt := range adminRoutes {
		t.Run(rt.method+" "+rt.path, func(t *testing.T) {
			f := newFixture(t)
			if code := f.send(rt.method, "/hotelService"+rt.path, f.userToken); code != http.StatusForbidden {
				t.Fatalf("as user: status %d, want 403", code)
			}
			if f.hotel.count() != 0 {
				t.Fatal("backend was called for a forbidden request")
			}
			if code := f.send(rt.method, "/hotelService"+rt.path, f.adminToken); code != http.StatusTeapot {
				t.Fatalf("as admin: status %d, want the backend's 418", code)
			}
		})
	}
}

func TestRoomCategoriesAreReadableByAnyUser(t *testing.T) {
	for _, path := range []string{"/api/v1/room-categories/7", "/api/v1/room-categories/hotel/4"} {
		f := newFixture(t)
		if code := f.send(http.MethodGet, "/hotelService"+path, f.userToken); code != http.StatusTeapot {
			t.Errorf("GET %s as user: status %d, want the backend's 418", path, code)
		}
	}
}

func TestTrailingSlashMatchesTheSameRoute(t *testing.T) {
	f := newFixture(t)

	if code := f.send(http.MethodGet, "/hotelService/api/v1/hotels/search/?city=goa", f.userToken); code != http.StatusTeapot {
		t.Fatalf("GET search/ as user: status %d, want the backend's 418", code)
	}
	// The service gets the slashless path: not every backend accepts both.
	if got := f.hotel.last(); got.URL.Path != "/api/v1/hotels/search" || got.URL.RawQuery != "city=goa" {
		t.Fatalf("backend got %s?%s, want /api/v1/hotels/search?city=goa", got.URL.Path, got.URL.RawQuery)
	}
	// The slash form keeps the route's roles.
	if code := f.send(http.MethodPost, "/hotelService/api/v1/hotels/", f.userToken); code != http.StatusForbidden {
		t.Fatalf("POST hotels/ as user: status %d, want 403", code)
	}
	if code := f.send(http.MethodPost, "/hotelService/api/v1/hotels/", f.adminToken); code != http.StatusTeapot {
		t.Fatalf("POST hotels/ as admin: status %d, want the backend's 418", code)
	}
	if got := f.hotel.last().URL.Path; got != "/api/v1/hotels" {
		t.Fatalf("backend got %s, want /api/v1/hotels", got)
	}
	// An internal route stays hidden with a slash too.
	if code := f.send(http.MethodPost, "/hotelService/api/v1/rooms/release/", f.adminToken); code != http.StatusNotFound {
		t.Fatalf("POST rooms/release/ as admin: status %d, want 404", code)
	}
	if n := f.hotel.count(); n != 2 {
		t.Fatalf("backend was called %d times, want 2", n)
	}
}

func TestListedRouteNeedsAToken(t *testing.T) {
	f := newFixture(t)
	if code := f.send(http.MethodPost, "/bookingService/api/v1/booking", ""); code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", code)
	}
	if code := f.send(http.MethodPost, "/hotelService/api/v1/hotels", ""); code != http.StatusUnauthorized {
		t.Fatalf("admin route without a token: status = %d, want 401", code)
	}
}

// Guests browse hotels and room types without an account.
func TestGuestsCanBrowseHotels(t *testing.T) {
	f := newFixture(t)
	for _, r := range []struct{ method, path string }{
		{http.MethodGet, "/hotelService/api/v1/hotels/search?q=sea"},
		{http.MethodGet, "/hotelService/api/v1/hotels/allhotel"},
		{http.MethodGet, "/hotelService/api/v1/hotels/id/4"},
		{http.MethodGet, "/hotelService/api/v1/room-categories/hotel/4"},
		{http.MethodGet, "/hotelService/api/v1/room-categories/9"},
		{http.MethodPost, "/hotelService/api/v1/rooms/available"},
	} {
		if code := f.send(r.method, r.path, ""); code != http.StatusTeapot {
			t.Errorf("%s %s as a guest: status %d, want the backend's 418", r.method, r.path, code)
		}
	}
	if got := f.hotel.last().Header.Get("X-User-ID"); got != "" {
		t.Fatalf("a guest request reached the service with X-User-ID %q", got)
	}
}

func TestGuestsTripsNeedASignedInUser(t *testing.T) {
	f := newFixture(t)
	trips := []struct{ method, path string }{
		{http.MethodGet, "/bookingService/api/v1/booking?page=2"},
		{http.MethodGet, "/bookingService/api/v1/booking/11"},
		{http.MethodPost, "/bookingService/api/v1/booking/11/cancel"},
	}
	for _, r := range trips {
		if code := f.send(r.method, r.path, ""); code != http.StatusUnauthorized {
			t.Errorf("%s %s without a token: status %d, want 401", r.method, r.path, code)
		}
		if code := f.send(r.method, r.path, f.userToken); code != http.StatusTeapot {
			t.Errorf("%s %s as a user: status %d, want the backend's 418", r.method, r.path, code)
		}
		// BookingService scopes every trip to this header
		if got := f.booking.last().Header.Get("X-User-ID"); got != "1" {
			t.Errorf("%s %s reached BookingService with X-User-ID %q, want the token's user", r.method, r.path, got)
		}
	}
}

func TestStripeWebhookReachesBookingServiceUntouched(t *testing.T) {
	f := newFixture(t)
	payload := `{"id":"evt_1","type":"payment_intent.succeeded"}`
	req := httptest.NewRequest(http.MethodPost, "/bookingService"+StripeWebhookPattern, strings.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Stripe-Signature", "t=1,v1=abc")
	rec := httptest.NewRecorder()
	f.gateway.ServeHTTP(rec, req)

	// No token: Stripe signs the body instead
	if rec.Code != http.StatusTeapot {
		t.Fatalf("status = %d, want the backend's 418", rec.Code)
	}
	got := f.booking.last()
	if got.URL.Path != StripeWebhookPattern || got.Header.Get("Stripe-Signature") != "t=1,v1=abc" {
		t.Fatalf("backend got %s with Stripe-Signature %q", got.URL.Path, got.Header.Get("Stripe-Signature"))
	}
	// The signature covers the exact bytes, so they must arrive unchanged
	f.booking.mu.Lock()
	body := string(f.booking.bodies[len(f.booking.bodies)-1])
	f.booking.mu.Unlock()
	if body != payload {
		t.Fatalf("backend got body %q, want %q", body, payload)
	}
}

func TestPaymentRoutesNeedASignedInUser(t *testing.T) {
	f := newFixture(t)
	for _, path := range []string{"/bookingService/api/v1/booking/11/payment", "/bookingService/api/v1/booking/11/payment/sync"} {
		if code := f.send(http.MethodPost, path, ""); code != http.StatusUnauthorized {
			t.Errorf("POST %s without a token: status %d, want 401", path, code)
		}
		if code := f.send(http.MethodPost, path, f.userToken); code != http.StatusTeapot {
			t.Errorf("POST %s as a user: status %d, want the backend's 418", path, code)
		}
	}
}

func TestPublicRouteStillChecksASentToken(t *testing.T) {
	f := newFixture(t)
	if code := f.send(http.MethodGet, "/hotelService/api/v1/hotels/search", "not-a-token"); code != http.StatusUnauthorized {
		t.Fatalf("bad token on a public route: status %d, want 401", code)
	}
	if code := f.send(http.MethodGet, "/hotelService/api/v1/hotels/search", f.userToken); code != http.StatusTeapot {
		t.Fatalf("valid token on a public route: status %d, want 418", code)
	}
	if got := f.hotel.last().Header.Get("X-User-ID"); got != "1" {
		t.Fatalf("X-User-ID = %q, want the token's user", got)
	}
}

// Writes stay behind roles: only reads are public.
func TestOnlyReadsArePublic(t *testing.T) {
	for _, svc := range DefaultServices(Upstreams{Hotel: DefaultHotelURL, Booking: DefaultBookingURL, Review: DefaultReviewURL}) {
		for _, rt := range svc.Routes {
			if !slices.Contains(rt.Roles, Guest) {
				continue
			}
			// The Stripe webhook is signed instead (see TestStripeWebhookReachesBookingServiceUntouched)
			readOnly := rt.Method == http.MethodGet || rt.Pattern == "/api/v1/rooms/available" ||
				rt.Pattern == StripeWebhookPattern
			if !readOnly {
				t.Errorf("%s %s%s is public but changes data", rt.Method, svc.Prefix, rt.Pattern)
			}
		}
	}
}

func TestAmbiguousPathsAreRejected(t *testing.T) {
	f := newFixture(t)
	paths := []string{
		// {id} would match "..", and a backend that cleans paths would land on /rooms/release.
		"/hotelService/api/v1/hotels/id/../../rooms/release",
		"/hotelService/api/v1/hotels/id/..",
		"/hotelService/api/v1/./rooms/release",
		"/hotelService//api/v1/rooms/release",
		"/hotelService/api/v1/hotels/id/..%2F..%2Frooms%2Frelease",
		"/hotelService/api/v1/hotels/id/%2e%2e",
		"/hotelService/api/v1/hotels/id/..%5C..%5Crooms",
	}
	for _, p := range paths {
		if code := f.send(http.MethodGet, p, f.adminToken); code != http.StatusBadRequest {
			t.Errorf("%s: status %d, want 400", p, code)
		}
	}
	if n := f.hotel.count(); n != 0 {
		t.Fatalf("backend was called %d times for ambiguous paths, want 0", n)
	}
}

func TestEveryRouteHasRoles(t *testing.T) {
	for _, svc := range DefaultServices(Upstreams{Hotel: DefaultHotelURL, Booking: DefaultBookingURL, Review: DefaultReviewURL}) {
		for _, rt := range svc.Routes {
			if len(rt.Roles) == 0 {
				t.Errorf("%s %s%s has no roles; every forwarded route must require some", rt.Method, svc.Prefix, rt.Pattern)
			}
		}
	}
}
