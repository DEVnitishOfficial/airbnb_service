package router

import (
	controllers "AuthInGo/controllers"
	"AuthInGo/middlewares"

	"github.com/go-chi/chi/v5"
)

type userRoleRouter struct {
	UserRoleController controllers.UserRoleController
	auth               *middlewares.Authenticator
}

func NewUserRoleRouter(_userRoleController controllers.UserRoleController, auth *middlewares.Authenticator) Router {
	return &userRoleRouter{
		UserRoleController: _userRoleController,
		auth:               auth,
	}
}

func (urr *userRoleRouter) Register(r chi.Router) {
	r.With(urr.auth.Authenticate, urr.auth.RequireSelfOrAnyRole(middlewares.URLParam("id"), "admin")).Get("/userrole/getbyuserid/{id}", urr.UserRoleController.GetUserRolesController)
	r.With(urr.auth.Authenticate, urr.auth.RequireAllRoles("admin")).Get("/userrole/getallusersandtheirroles", urr.UserRoleController.GetAllUserAndTheirRolesController)
	r.With(urr.auth.Authenticate, urr.auth.RequireAllRoles("admin")).Post("/userrole/{userId}/assignrole/{roleId}", urr.UserRoleController.AssignRoleToUserController)
	r.With(urr.auth.Authenticate, urr.auth.RequireAllRoles("admin")).Post("/userrole/{userId}/removerole/{roleId}", urr.UserRoleController.RemoveRoleFromUserController)
	r.With(urr.auth.Authenticate, urr.auth.RequireSelfOrAnyRole(middlewares.URLParam("userId"), "admin")).Get("/userrole/{userId}/hasrole/{roleName}", urr.UserRoleController.HasRoleController)
	r.With(urr.auth.Authenticate, urr.auth.RequireSelfOrAnyRole(middlewares.URLParam("userId"), "admin")).Get("/userrole/{userId}/hasallroles", urr.UserRoleController.HasAllRolesController)
	r.With(urr.auth.Authenticate, urr.auth.RequireSelfOrAnyRole(middlewares.URLParam("userId"), "admin")).Get("/userrole/{userId}/hasanyrole", urr.UserRoleController.HasAnyRoleController)

}
