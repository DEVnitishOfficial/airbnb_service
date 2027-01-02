package router

import (
	"AuthInGo/controllers"
	"AuthInGo/middlewares"
	"net/http"

	"github.com/go-chi/chi/v5"
)

type UserRouter struct {
	UserController controllers.UserController
	auth           *middlewares.Authenticator
	internalToken  string
}

// NewUserRouter registers the user routes. internalToken lets backend services
// call /getbulkinfobyids on their own behalf.
func NewUserRouter(_userController controllers.UserController, auth *middlewares.Authenticator, internalToken string) Router {
	return &UserRouter{
		UserController: _userController,
		auth:           auth,
		internalToken:  internalToken,
	}
}

func (ur *UserRouter) Register(r chi.Router) {
	r.With(ur.auth.Authenticate, ur.auth.RequireAnyRole("admin")).Get("/alluser", ur.UserController.GetAllUserController)
	r.With(ur.auth.Authenticate, ur.auth.RequireAnyRole("user", "admin")).Get("/profile", ur.UserController.GetProfile)
	r.With(middlewares.UserCreateRequestValidator).Post("/signup", ur.UserController.CreateUser)
	r.With(middlewares.UserLoginRequestValidator).Post("/signin", ur.UserController.LoginUser)
	// GET /getbyid?id=1: your own record, or anyone if you are an admin.
	r.With(ur.auth.Authenticate, ur.auth.RequireSelfOrAnyRole(middlewares.QueryParam("id"), "admin")).Get("/getbyid", ur.UserController.GetUserById)
	// Used by ReviewService to show author names, including to guests, so it
	// also accepts the internal service token. Returns id and username only.
	bulk := http.HandlerFunc(ur.UserController.GetBulkUserInfoByIdsController)
	asUser := ur.auth.Authenticate(ur.auth.RequireAnyRole("user", "admin")(bulk))
	r.Post("/getbulkinfobyids", middlewares.ServiceOr(ur.internalToken, bulk, asUser).ServeHTTP)
}
