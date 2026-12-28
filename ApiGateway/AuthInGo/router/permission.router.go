package router

import (
	"AuthInGo/controllers"
	"AuthInGo/middlewares"

	"github.com/go-chi/chi/v5"
)

type PermissionRouter struct {
	PermissionController controllers.PermissionController
	auth                 *middlewares.Authenticator
}

func NewPermissionRouter(_permissionController controllers.PermissionController, auth *middlewares.Authenticator) Router {
	return &PermissionRouter{
		PermissionController: _permissionController,
		auth:                 auth,
	}
}

// Register mounts the permission routes. Permissions decide what every role
// can do, so every route, reads included, is admin-only.
func (pr *PermissionRouter) Register(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(pr.auth.Authenticate, pr.auth.RequireAnyRole("admin"))
		pr.registerRoutes(r)
	})
}

func (pr *PermissionRouter) registerRoutes(r chi.Router) {
	r.Get("/permission/getbyid/{id}", pr.PermissionController.GetPermissionByIdController)
	r.Get("/permission/getbyname/{name}", pr.PermissionController.GetPermissionByNameController)
	r.Get("/permission/getall", pr.PermissionController.GetAllPermissionController)
	r.With(middlewares.PermissionCreateRequestValidator).Post("/permission/create", pr.PermissionController.CreatePermissionController)
	r.Delete("/permission/deletebyid/{id}", pr.PermissionController.DeletePermissionByIdController)
	r.With(middlewares.PermissionUpdateRequestValidator).Put("/permission/updatebyid/{id}", pr.PermissionController.UpdatePermissionByIdController)
}
