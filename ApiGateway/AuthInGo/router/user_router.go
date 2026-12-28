package router

import (
	"AuthInGo/controllers"
	"AuthInGo/middlewares"

	"github.com/go-chi/chi/v5"
)

type UserRouter struct {
	UserController controllers.UserController
	auth           *middlewares.Authenticator
}

func NewUserRouter(_userController controllers.UserController, auth *middlewares.Authenticator) Router {
	return &UserRouter{
		UserController: _userController,
		auth:           auth,
	}
}

func (ur *UserRouter) Register(r chi.Router) {
	r.With(ur.auth.Authenticate, ur.auth.RequireAnyRole("admin")).Get("/alluser", ur.UserController.GetAllUserController)
	r.With(ur.auth.Authenticate, ur.auth.RequireAnyRole("user", "admin")).Get("/profile", ur.UserController.GetProfile)
	r.With(middlewares.UserCreateRequestValidator).Post("/signup", ur.UserController.CreateUser)
	r.With(middlewares.UserLoginRequestValidator).Post("/signin", ur.UserController.LoginUser)
	// GET /getbyid?id=1: your own record, or anyone if you are an admin.
	r.With(ur.auth.Authenticate, ur.auth.RequireSelfOrAnyRole(middlewares.QueryParam("id"), "admin")).Get("/getbyid", ur.UserController.GetUserById)
	// Used by ReviewService to show author names; returns id and username only.
	r.With(ur.auth.Authenticate, ur.auth.RequireAnyRole("user", "admin")).Post("/getbulkinfobyids", ur.UserController.GetBulkUserInfoByIdsController)
}
