// Package gateway forwards public API calls to the backend services.
//
// Only routes listed here are forwarded; everything else under a service
// prefix gets 404. Internal endpoints that services call on each other
// (releasing rooms, linking bookings to rooms, setting a hotel's rating,
// starting the scheduler) are deliberately absent: services call them
// directly on the private network, never through the public gateway.
package gateway

import (
	"AuthInGo/middlewares"
	"AuthInGo/utils"
	"net/http"
	"path"
	"slices"
	"strings"

	"github.com/go-chi/chi/v5"
)

// Route is one endpoint the gateway forwards. Pattern is the service's own
// path (after the prefix is stripped), in chi syntax.
type Route struct {
	Method  string
	Pattern string
	Roles   []string // the caller needs at least one
}

// Service is a backend reachable through the gateway under Prefix.
type Service struct {
	Prefix string
	Target string
	Routes []Route
}

// StripeWebhookPattern is BookingService's Stripe webhook: the one public
// route that changes data, because the caller proves itself with a signature
// instead of a token.
const StripeWebhookPattern = "/api/v1/payments/stripe/webhook"

// Guest is the pseudo-role of a route anyone may call, signed in or not. It
// must be listed on purpose: a route with no roles is a configuration error.
const Guest = "guest"

var (
	public    = []string{Guest}
	anyUser   = []string{"user", "admin"}
	adminOnly = []string{"admin"}
)

// DefaultServices is the public API surface of the backend services, forwarded
// to the base URLs in u.
func DefaultServices(u Upstreams) []Service {
	return []Service{
		{
			Prefix: "/hotelService",
			Target: u.Hotel,
			Routes: []Route{
				{http.MethodGet, "/api/v1/hotels/allhotel", public},
				{http.MethodGet, "/api/v1/hotels/search", public},
				{http.MethodGet, "/api/v1/hotels/id/{id}", public},
				{http.MethodPost, "/api/v1/rooms/available", public},
				{http.MethodPost, "/api/v1/hotels", adminOnly},
				{http.MethodPut, "/api/v1/hotels/updateById/{id}", adminOnly},
				{http.MethodDelete, "/api/v1/hotels/deleteById/{id}", adminOnly},
				{http.MethodPost, "/api/v1/room-generation", adminOnly},
				{http.MethodGet, "/api/v1/room-categories/hotel/{hotelId}", public},
				{http.MethodGet, "/api/v1/room-categories/{id}", public},
				{http.MethodPost, "/api/v1/room-categories", adminOnly},
				{http.MethodDelete, "/api/v1/room-categories/{id}", adminOnly},
			},
		},
		{
			Prefix: "/bookingService",
			Target: u.Booking,
			Routes: []Route{
				{http.MethodPost, "/api/v1/booking", anyUser},
				{http.MethodPost, "/api/v1/booking/confirm/{idempotencyKey}", anyUser},
				// The caller's own bookings; BookingService scopes them to X-User-ID
				{http.MethodGet, "/api/v1/booking", anyUser},
				{http.MethodGet, "/api/v1/booking/{id}", anyUser},
				{http.MethodPost, "/api/v1/booking/{id}/cancel", anyUser},
				// Card payment for the caller's hold: start or resume it, and
				// check it when the guest comes back from paying
				{http.MethodPost, "/api/v1/booking/{id}/payment", anyUser},
				{http.MethodPost, "/api/v1/booking/{id}/payment/sync", anyUser},
				// Stripe calls this with no token; BookingService trusts an
				// event only if its signature checks out against the raw body
				{http.MethodPost, StripeWebhookPattern, public},
			},
		},
		{
			Prefix: "/reviewService",
			Target: u.Review,
			Routes: []Route{
				{http.MethodGet, "/reviews", anyUser},
				{http.MethodGet, "/reviews/user", anyUser},
				{http.MethodGet, "/reviews/hotel", public},
				{http.MethodGet, "/reviews/booking", anyUser},
				{http.MethodGet, "/reviews/{id}", anyUser},
				{http.MethodPost, "/reviews", anyUser},
				{http.MethodPut, "/reviews/{id}", anyUser},
				{http.MethodDelete, "/reviews/{id}", anyUser},
			},
		},
	}
}

// NewGatewayRouter forwards each listed route to its service after checking
// the token and roles. Unlisted paths and methods get 404. internalToken is
// attached to every forwarded request, so the services can reject callers
// that did not come through the gateway.
func NewGatewayRouter(auth *middlewares.Authenticator, services []Service, internalToken string) http.Handler {
	r := chi.NewRouter()
	for _, svc := range services {
		proxy := utils.ProxyToService(svc.Target, svc.Prefix, internalToken)
		r.Route(svc.Prefix, func(sr chi.Router) {
			// The path is validated first, then one trailing slash is dropped:
			// "/hotels/" reaches the same route (and the same role check) as
			// "/hotels", and the service receives "/hotels".
			sr.Use(rejectAmbiguousPaths, stripTrailingSlash)
			sr.NotFound(notFound)
			sr.MethodNotAllowed(notFound)
			for _, rt := range svc.Routes {
				if slices.Contains(rt.Roles, Guest) {
					// Browsing needs no account. A token, if sent, is still
					// checked, so the service sees who is asking.
					sr.With(auth.AuthenticateIfPresent).Method(rt.Method, rt.Pattern, proxy)
					continue
				}
				sr.With(auth.Authenticate, auth.RequireAnyRole(rt.Roles...)).Method(rt.Method, rt.Pattern, proxy)
			}
		})
	}
	return r
}

// notFound answers every unlisted route the same way, so callers cannot tell
// an internal endpoint from one that does not exist.
func notFound(w http.ResponseWriter, _ *http.Request) {
	utils.WriteError(w, http.StatusNotFound, "Not found")
}

// rejectAmbiguousPaths refuses paths that a backend might resolve to a
// different route than the one the gateway checked, such as
// /hotels/id/../../rooms/release or an encoded slash (%2F).
func rejectAmbiguousPaths(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		raw := strings.ToLower(r.URL.RawPath)
		cleaned := path.Clean(p)
		if strings.HasSuffix(p, "/") && cleaned != "/" {
			cleaned += "/"
		}
		// The decoded path is checked for "\" because some servers treat it
		// as "/", and %5C does not always leave a trace in RawPath.
		if cleaned != p || strings.ContainsRune(p, '\\') ||
			strings.Contains(raw, "%2f") || strings.Contains(raw, "%2e") {
			utils.WriteError(w, http.StatusBadRequest, "Bad request path")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// stripTrailingSlash drops one trailing slash from the path used for route
// matching and from the URL that is forwarded, so both agree. The services
// differ here: Express accepts "/booking/", but chi in ReviewService does not.
func stripTrailingSlash(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if len(r.URL.Path) <= 1 || !strings.HasSuffix(r.URL.Path, "/") {
			next.ServeHTTP(w, r)
			return
		}
		u := *r.URL
		u.Path = strings.TrimSuffix(u.Path, "/")
		u.RawPath = strings.TrimSuffix(u.RawPath, "/")
		r2 := new(http.Request)
		*r2 = *r
		r2.URL = &u
		if rctx := chi.RouteContext(r.Context()); rctx != nil && len(rctx.RoutePath) > 1 {
			rctx.RoutePath = strings.TrimSuffix(rctx.RoutePath, "/")
		}
		next.ServeHTTP(w, r2)
	})
}
