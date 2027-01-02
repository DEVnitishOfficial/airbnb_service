// Now here similir to the userService which depend on the userRepository
// controller is dependent on the userService
// So we will use the similir approach(interface) to create a controller

package controllers

import (
	"AuthInGo/dto"
	"AuthInGo/requestctx"
	services "AuthInGo/services"
	"AuthInGo/utils"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
)

// this controller will be dependent on the userService
type UserController struct {
	userService services.UserService // dependency injection of UserService
}

// constructor for UserController
/**
Is all the UserService property we are putting here inside the _userService and further
inside the userService in return statement?

Yes, that is exactly what is happening.

When you call NewUserController, you are required to pass in an object that implements the
services.UserService interface.

That object is received inside the NewUserController function and is given the local
name _userService.

The return statement creates a new UserController struct.

The line userService: _userService, takes the object you passed in (the value of
the _userService parameter) and assigns it to the userService field of the new
 UserController struct.

This is the standard way to inject a dependency.
**/
func NewUserController(_userService services.UserService) *UserController {
	return &UserController{
		userService: _userService,
	}
}

func (uc *UserController) GetAllUserController(w http.ResponseWriter, r *http.Request) {

	slog.Debug("GetAllUserService called from the controller layer")
	user, err := uc.userService.GetAllUserService()

	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to fetch user", err)
		return
	}
	if user == nil {
		utils.WriteJSONErrorResponse(w, http.StatusNotFound, "User not found", err)
		return
	}
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "User fetched successfully", user)
}

// GetProfile returns the signed-in user. It ignores any id in the request, so
// it can never be used to read someone else.
func (uc *UserController) GetProfile(w http.ResponseWriter, r *http.Request) {
	userId, ok := requestctx.UserID(r.Context())
	if !ok {
		utils.WriteJSONErrorResponse(w, http.StatusUnauthorized, "Authentication required", fmt.Errorf("no user on request"))
		return
	}
	uc.writeUser(w, userId)
}

// GetUserById returns the user named by ?id=. The route only lets users read
// their own id, and admins read any id.
func (uc *UserController) GetUserById(w http.ResponseWriter, r *http.Request) {
	userId := r.URL.Query().Get("id")
	if userId == "" {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "User ID is required", fmt.Errorf("query parameter id is required"))
		return
	}
	uc.writeUser(w, userId)
}

func (uc *UserController) writeUser(w http.ResponseWriter, userId string) {
	user, err := uc.userService.GetUserById(userId)

	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to fetch user", err)
		return
	}
	if user == nil {
		utils.WriteJSONErrorResponse(w, http.StatusNotFound, "User not found", fmt.Errorf("user with ID %s not found", userId))
		return
	}
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "User fetched successfully", user)
}

func (uc *UserController) CreateUser(w http.ResponseWriter, r *http.Request) {
	slog.Debug("CreateUser is called in UserController")

	payload := r.Context().Value("payload").(dto.CreateUserRequestDto)

	user, err := uc.userService.CreateUser(&payload)

	if errors.Is(err, services.ErrEmailTaken) {
		utils.WriteJSONErrorResponse(w, http.StatusConflict, "Failed to create user", err)
		return
	}
	if errors.Is(err, services.ErrPasswordTooLong) {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Failed to create user", errors.New("password must be at most 72 bytes"))
		return
	}
	if err != nil {
		// Database details stay in the logs, not in the response
		slog.ErrorContext(r.Context(), "Failed to create user", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to create user", errors.New("internal error"))
		return
	}
	utils.WriteJSONSuccessResponse(w, http.StatusCreated, "User created successfully", user)
}

func (uc *UserController) LoginUser(w http.ResponseWriter, r *http.Request) {

	slog.Debug("LoginUser is called in UserController")

	payload := r.Context().Value("payload").(dto.LoginUserRequestDto)

	jwtToken, err := uc.userService.LoginUser(&payload)

	if errors.Is(err, services.ErrInvalidCredentials) {
		utils.WriteJSONErrorResponse(w, http.StatusUnauthorized, "Failed to login user", err)
		return
	}
	if err != nil {
		slog.ErrorContext(r.Context(), "Failed to login user", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to login user", errors.New("internal error"))
		return
	}

	// utils.WriteJSONResponse(w, http.StatusOK, response)
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "User loggedIn successfully", jwtToken)

}

func (uc *UserController) GetBulkUserInfoByIdsController(w http.ResponseWriter, r *http.Request) {
	slog.Debug("GetBulkUserInfoByIdsController is called in UserController")

	// Extract user IDs from the request body (as JSON array)
	var userIds []int64
	err := utils.ReadJSONBody(r, &userIds)

	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid request payload", err)
		return
	}

	if len(userIds) == 0 || len(userIds) > dto.MaxBulkUserIDs {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest,
			fmt.Sprintf("Send between 1 and %d user ids", dto.MaxBulkUserIDs), fmt.Errorf("got %d ids", len(userIds)))
		return
	}

	users, err := uc.userService.GetBulkUserInfoByIdsService(userIds)
	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to fetch users", err)
		return
	}

	// Any signed-in user can call this (reviews show the author name), so it
	// returns public fields only: no email.
	public := make(map[int64]dto.PublicUserDto, len(users))
	for id, user := range users {
		public[id] = dto.PublicUserDto{ID: user.ID, Username: user.Username}
	}

	utils.WriteJSONSuccessResponse(w, http.StatusOK, "Users fetched successfully", public)
}
