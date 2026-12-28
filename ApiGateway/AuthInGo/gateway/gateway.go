package gateway

import (
	"AuthInGo/middlewares"
	"AuthInGo/utils"
	"net/http"

	"github.com/go-chi/chi/v5"
)

func NewGatewayRouter(auth *middlewares.Authenticator) http.Handler {
	r := chi.NewRouter()

	// Forward requests to HotelService
	r.With(auth.Authenticate, middlewares.RequireAnyRole("user", "admin")).HandleFunc("/hotelService/*", utils.ProxyToService(
		"http://localhost:3001", // Target service
		"/hotelService",         // Prefix to strip
	))

	// Forward requests to BookingService
	r.With(auth.Authenticate, middlewares.RequireAnyRole("user", "admin")).HandleFunc("/bookingService/*", utils.ProxyToService(
		"http://localhost:3005",
		"/bookingService",
	))

	// Forward requests to ReviewService
	r.With(auth.Authenticate, middlewares.RequireAnyRole("user", "admin")).HandleFunc("/reviewService/*", utils.ProxyToService(
		"http://localhost:8081",
		"/reviewService",
	))

	return r
}
