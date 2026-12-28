package router

import (
	"AuthInGo/controllers"
	"AuthInGo/middlewares"

	"github.com/go-chi/chi/v5"
)

type RolePermissionRouter struct {
	RolePermissionController controllers.RolePermissionController
	auth                     *middlewares.Authenticator
}

func NewRolePermissionRouter(_rolePermissionController controllers.RolePermissionController, auth *middlewares.Authenticator) Router {
	return &RolePermissionRouter{
		RolePermissionController: _rolePermissionController,
		auth:                     auth,
	}
}

func (rpr *RolePermissionRouter) Register(r chi.Router) {
	r.With(rpr.auth.Authenticate, middlewares.RequireAnyRole("admin")).Get("/rolepermission/getbyid/{id}", rpr.RolePermissionController.GetRolePermissionByIdController)
	r.With(rpr.auth.Authenticate, middlewares.RequireAnyRole("admin")).Get("/rolepermission/getbyroleid/{id}", rpr.RolePermissionController.GetRolePermissionByRoleIdController)
	r.With(rpr.auth.Authenticate, middlewares.RequireAnyRole("admin")).Get("/rolepermission/getall", rpr.RolePermissionController.GetAllRolePermissionsController)
	r.With(rpr.auth.Authenticate, middlewares.RequireAnyRole("admin"), middlewares.AssignPermissionRequestValidator).Post("/rolepermission/addbyroleid/{id}", rpr.RolePermissionController.AddPermissionToRoleController)
	r.With(rpr.auth.Authenticate, middlewares.RequireAllRoles("admin"), middlewares.RemovePermissionRequestValidator).Post("/rolepermission/removebyroleid/{id}", rpr.RolePermissionController.RemovePermissionFromRoleController)
}
