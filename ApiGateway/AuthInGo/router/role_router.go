package router

import (
	"AuthInGo/controllers"
	"AuthInGo/middlewares"

	"github.com/go-chi/chi/v5"
)

type RoleRouter struct {
	RoleController controllers.RoleController
	auth           *middlewares.Authenticator
}

func NewRoleRouter(_roleController controllers.RoleController, auth *middlewares.Authenticator) Router {
	return &RoleRouter{
		RoleController: _roleController,
		auth:           auth,
	}
}

func (rr *RoleRouter) Register(r chi.Router) {
	r.With(rr.auth.Authenticate, rr.auth.RequireAnyRole("admin")).Get("/role/getbyid/{id}", rr.RoleController.GetRoleByIdController)
	r.With(rr.auth.Authenticate, rr.auth.RequireAnyRole("admin")).Get("/role/getbyname/{name}", rr.RoleController.GetRoleByNameController)
	r.With(rr.auth.Authenticate, rr.auth.RequireAnyRole("admin")).Get("/role/getall", rr.RoleController.GetAllRolesController)
	r.With(rr.auth.Authenticate, rr.auth.RequireAnyRole("admin"), middlewares.RoleCreateRequestValidator).Post("/role/create", rr.RoleController.CreateRoleController)
	r.With(rr.auth.Authenticate, rr.auth.RequireAnyRole("admin")).Delete("/role/deletebyid/{id}", rr.RoleController.DeleteRoleByIdController)
	r.With(rr.auth.Authenticate, rr.auth.RequireAnyRole("admin"), middlewares.RoleUpdateRequestValidator).Put("/role/updatebyid/{id}", rr.RoleController.UpdateRoleByIdController)
}
