package router

import (
	"net/http"

	"ReviewService/controllers"
	"ReviewService/middlewares"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

type Router interface {
	Register(r chi.Router)
}

// SetupRouter serves /ping, /health and ready (at /ready) openly and every other route only to callers that
// present internalToken: the gateway, or another service.
func SetupRouter(internalToken string, ready http.Handler, ReviewRouter Router) *chi.Mux {

	chiRouter := chi.NewRouter()

	// chiRouter.Use(middlewares.RequestLogger) // Middleware for logging requests
	chiRouter.Use(middleware.Logger) // Built-in Chi middleware for logging requests

	// chiRouter.Use(middlewares.RateLimitMiddleware)

	chiRouter.Get("/ping", controllers.PingHandler)
	// Liveness and readiness probes for Docker and load balancers; they carry no token
	chiRouter.Get("/health", controllers.HealthHandler)
	chiRouter.Method(http.MethodGet, "/ready", ready)

	chiRouter.Group(func(r chi.Router) {
		r.Use(middlewares.RequireInternalToken(internalToken))
		ReviewRouter.Register(r)
	})

	return chiRouter

}
