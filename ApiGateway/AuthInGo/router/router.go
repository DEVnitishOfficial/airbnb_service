package router

import (
	"AuthInGo/apidocs"
	"AuthInGo/controllers"
	"AuthInGo/gateway"
	"AuthInGo/logging"
	"AuthInGo/middlewares"
	"net/http"

	"github.com/go-chi/chi/v5"
)

type Router interface {
	Register(r chi.Router)
}

// here *chi.Mux is the return type of the chi router
// cors answers browser preflights and adds CORS headers; build it with
// middlewares.CORSFromEnv. It runs before the rate limiter, so preflights do not
// use up a client's request budget, and 429 answers still carry CORS headers.
// rateLimit limits each client's requests; build it with middlewares.RateLimitsFromEnv.
// ready answers readiness probes at /ready; build it with controllers.ReadyHandler.
// /health and /ready are not rate limited.
func SetUpRouter(cors func(http.Handler) http.Handler, rateLimit func(http.Handler) http.Handler, ready http.Handler, auth *middlewares.Authenticator, internalToken string, services []gateway.Service, UserRouter Router, RoleRouter Router, PermissionRouter Router, RolePermissionRouter Router, UserRoleRouter Router) *chi.Mux {
	chiRouter := chi.NewRouter()

	// First, so every answer (preflights, 429s) has a correlation id and a log line
	chiRouter.Use(logging.Correlation)
	chiRouter.Use(cors)
	// chiRouter.Use(middlewares.UserLoginRequestValidator)

	// Liveness and readiness probes for Docker and load balancers. They sit
	// outside the rate limiter: a low client limit must never make a healthy
	// gateway look unhealthy because the probe ran out of budget.
	chiRouter.Get("/health", controllers.HealthHandler)
	chiRouter.Method(http.MethodGet, "/ready", ready)
	// The OpenAPI document, for Swagger UI and client generators
	chiRouter.Get("/openapi.yaml", apidocs.Handler)

	chiRouter.Group(func(r chi.Router) {
		r.Use(rateLimit)
		r.Get("/ping", controllers.PingHandler)

		UserRouter.Register(r)
		RoleRouter.Register(r)
		PermissionRouter.Register(r)
		RolePermissionRouter.Register(r)
		UserRoleRouter.Register(r)

		r.Mount("/", gateway.NewGatewayRouter(auth, services, internalToken))
	})

	return chiRouter
}
