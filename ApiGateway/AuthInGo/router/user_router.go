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
	r.With(ur.auth.Authenticate, middlewares.RequireAnyRole("user", "admin")).Get("/alluser", ur.UserController.GetAllUserController)
	r.With(ur.auth.Authenticate, middlewares.RequireAnyRole("user", "admin")).Get("/profile", ur.UserController.GetUserById)
	r.With(middlewares.UserCreateRequestValidator).Post("/signup", ur.UserController.CreateUser)
	r.With(middlewares.UserLoginRequestValidator).Post("/signin", ur.UserController.LoginUser)
	r.With(ur.auth.Authenticate, middlewares.RequireAnyRole("user", "admin")).Get("/getbyid", ur.UserController.GetUserById) // make query like this http://localhost:3002/getbyid?id=1
	r.With(ur.auth.Authenticate, middlewares.RequireAnyRole("user", "admin")).Post("/getbulkinfobyids", ur.UserController.GetBulkUserInfoByIdsController)
}
