package router

import (
	"AuthInGo/controllers"
	"AuthInGo/gateway"
	"AuthInGo/middlewares"
	"AuthInGo/utils"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

type Router interface {
	Register(r chi.Router)
}

// here *chi.Mux is the return type of the chi router
// cors answers browser preflights and adds CORS headers; build it with
// middlewares.CORSFromEnv. It runs before the rate limiter, so preflights do not
// use up a client's request budget, and 429 answers still carry CORS headers.
func SetUpRouter(cors func(http.Handler) http.Handler, auth *middlewares.Authenticator, internalToken string, services []gateway.Service, UserRouter Router, RoleRouter Router, PermissionRouter Router, RolePermissionRouter Router, UserRoleRouter Router) *chi.Mux {
	chiRouter := chi.NewRouter()

	chiRouter.Use(middleware.Logger)
	chiRouter.Use(cors)
	// chiRouter.Use(middlewares.UserLoginRequestValidator)

	chiRouter.Use(middlewares.RateLimitMiddleware)
	chiRouter.Use(middlewares.RequestLogger)
	// A third-party API: proxied without the internal token, which must stay inside the system
	chiRouter.HandleFunc("/fakestoreService/*", utils.ProxyToService("http://fakestoreapi.in/", "/fakestoreService", ""))
	chiRouter.Get("/ping", controllers.PingHandler)

	UserRouter.Register(chiRouter)
	RoleRouter.Register(chiRouter)
	PermissionRouter.Register(chiRouter)
	RolePermissionRouter.Register(chiRouter)
	UserRoleRouter.Register(chiRouter)

	chiRouter.Mount("/", gateway.NewGatewayRouter(auth, services, internalToken))

	return chiRouter
}

// http://localhost:3000/fakestoreService/products/categories
