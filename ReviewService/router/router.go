package router

import (
	"ReviewService/controllers"
	"ReviewService/middlewares"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

type Router interface {
	Register(r chi.Router)
}

// SetupRouter serves /ping openly and every other route only to callers that
// present internalToken: the gateway, or another service.
func SetupRouter(internalToken string, ReviewRouter Router) *chi.Mux {

	chiRouter := chi.NewRouter()

	// chiRouter.Use(middlewares.RequestLogger) // Middleware for logging requests
	chiRouter.Use(middleware.Logger) // Built-in Chi middleware for logging requests

	// chiRouter.Use(middlewares.RateLimitMiddleware)

	chiRouter.Get("/ping", controllers.PingHandler)

	chiRouter.Group(func(r chi.Router) {
		r.Use(middlewares.RequireInternalToken(internalToken))
		ReviewRouter.Register(r)
	})

	return chiRouter

}
