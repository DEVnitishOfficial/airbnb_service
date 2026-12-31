package controllers

import (
	services "AuthInGo/services"
	"AuthInGo/utils"
	"fmt"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

type UserRoleController struct {
	UserRoleService services.UserRolesService
}

func NewUserRoleController(_userRoleService services.UserRolesService) *UserRoleController {
	return &UserRoleController{
		UserRoleService: _userRoleService,
	}
}

func (urc *UserRoleController) GetUserRolesController(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Fetching user roles from controller layer")

	userRoleId := chi.URLParam(r, "id")

	fmt.Println("userRoleId from URL param:", userRoleId)

	if userRoleId == "" {
		fmt.Println("User Role ID is required")
		utils.WriteError(w, http.StatusBadRequest, "User Role ID is required")
		return
	}

	userRoleIdInt, err := strconv.ParseInt(userRoleId, 10, 64)
	if err != nil {
		fmt.Println("Invalid user role ID:", err)
		utils.WriteError(w, http.StatusBadRequest, "Invalid user role ID")
		return
	}

	userRoles, err := urc.UserRoleService.GetUserRoleService(userRoleIdInt)
	if err != nil {
		fmt.Println("Got error while fetching user roles from controller layer", err)
		utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch user roles")
		return
	}

	if userRoles == nil {
		fmt.Println("User roles not found")
		utils.WriteError(w, http.StatusNotFound, "User roles not found")
		return
	}

	fmt.Println("User roles fetched successfully:", userRoles)
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "User roles fetched successfully", userRoles)
}

func (urc *UserRoleController) GetAllUserAndTheirRolesController(w http.ResponseWriter, r *http.Request) {
	fmt.Println("Fetching all users and their roles from controller layer")

	userRoles, err := urc.UserRoleService.GetAllUserAndTheirRolesService()
	if err != nil {
		fmt.Println("Got error while fetching all users and their roles from controller layer", err)
		utils.WriteError(w, http.StatusInternalServerError, "Failed to fetch all users and their roles")
		return
	}

	if userRoles == nil {
		fmt.Println("No users found")
		utils.WriteError(w, http.StatusNotFound, "No users found")
		return
	}

	fmt.Println("All users and their roles fetched successfully:", userRoles)
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "All users and their roles fetched successfully", userRoles)
}

func (urc *UserRoleController) AssignRoleToUserController(w http.ResponseWriter, r *http.Request) {
	fmt.Println("AssignRoleToUserController called in controller layer")
	userId := chi.URLParam(r, "userId")
	roleId := chi.URLParam(r, "roleId")
	if userId == "" {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "User ID is required", fmt.Errorf("missing user ID"))
		return
	}
	if roleId == "" {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Role ID is required", fmt.Errorf("missing role ID"))
		return
	}

	roleIdInt, err := strconv.ParseInt(roleId, 10, 64)
	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid role ID", err)
		return
	}

	userIdInt, err := strconv.ParseInt(userId, 10, 64)
	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid user ID", err)
		return
	}

	assignedRole, err := urc.UserRoleService.AssignRoleToUserService(userIdInt, roleIdInt)
	if err != nil {
		fmt.Println("Got error while assigning role to user from controller layer", err)
		utils.WriteError(w, http.StatusInternalServerError, "Failed to assign role to user")
		return
	}

	if assignedRole == nil {
		fmt.Println("Role assignment failed")
		utils.WriteError(w, http.StatusInternalServerError, "Role assignment failed")
		return
	}

	fmt.Println("Role assigned to user successfully")
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "Role assigned to user successfully", assignedRole)
}

func (urc *UserRoleController) RemoveRoleFromUserController(w http.ResponseWriter, r *http.Request) {
	fmt.Println("RemoveRoleFromUserController called in controller layer")
	userId := chi.URLParam(r, "userId")
	roleId := chi.URLParam(r, "roleId")
	if userId == "" {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "User ID is required", fmt.Errorf("missing user ID"))
		return
	}
	if roleId == "" {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Role ID is required", fmt.Errorf("missing role ID"))
		return
	}

	roleIdInt, err := strconv.ParseInt(roleId, 10, 64)
	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid role ID", err)
		return
	}

	userIdInt, err := strconv.ParseInt(userId, 10, 64)
	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid user ID", err)
		return
	}

	err = urc.UserRoleService.RemoveRoleFromUserService(userIdInt, roleIdInt)
	if err != nil {
		fmt.Println("Got error while removing role from user from controller layer", err)
		utils.WriteError(w, http.StatusInternalServerError, "Failed to remove role from user")
		return
	}

	fmt.Println("Role removed from user successfully")
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "Role removed from user successfully", nil)
}

func (urc *UserRoleController) HasRoleController(w http.ResponseWriter, r *http.Request) {
	fmt.Println("HasRoleController called in controller layer")
	userId := chi.URLParam(r, "userId")

	fmt.Println("userId from URL param:", userId)

	if userId == "" {
		fmt.Println("User ID is required")
		utils.WriteError(w, http.StatusBadRequest, "User ID is required")
		return
	}

	userIdInt, err := strconv.ParseInt(userId, 10, 64)
	if err != nil {
		fmt.Println("Invalid user ID:", err)
		utils.WriteError(w, http.StatusBadRequest, "Invalid user ID")
		return
	}

	roleName := chi.URLParam(r, "roleName")

	fmt.Println("roleName from URL param:", roleName)

	if roleName == "" {
		fmt.Println("Role name is required")
		utils.WriteError(w, http.StatusBadRequest, "Role name is required")
		return
	}

	hasRole, err := urc.UserRoleService.HasRoleService(userIdInt, roleName)
	if err != nil {
		fmt.Println("Got error while checking user role from controller layer", err)
		utils.WriteError(w, http.StatusInternalServerError, "Failed to check user role")
		return
	}

	if !hasRole {
		fmt.Println("User does not have role")
		utils.WriteError(w, http.StatusNotFound, "User does not have role")
		return
	}

	fmt.Println("User has role")
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "User has role of ----> "+roleName, nil)
}

func (urc *UserRoleController) HasAllRolesController(w http.ResponseWriter, r *http.Request) {
	fmt.Println("HasAllRolesController called in controller layer")
	userId := chi.URLParam(r, "userId")

	fmt.Println("userId from URL param:", userId)

	if userId == "" {
		fmt.Println("User ID is required")
		utils.WriteError(w, http.StatusBadRequest, "User ID is required")
		return
	}

	userIdInt, err := strconv.ParseInt(userId, 10, 64)
	if err != nil {
		fmt.Println("Invalid user ID:", err)
		utils.WriteError(w, http.StatusBadRequest, "Invalid user ID")
		return
	}

	roleNames := r.URL.Query()["roleName"]

	fmt.Println("roleNames from query param:", roleNames)

	if len(roleNames) == 0 {
		fmt.Println("Role names are required")
		utils.WriteError(w, http.StatusBadRequest, "Role names are required")
		return
	}

	hasAllRoles, err := urc.UserRoleService.HasAllRolesService(userIdInt, roleNames)
	if err != nil {
		fmt.Println("Got error while checking user roles from controller layer", err)
		utils.WriteError(w, http.StatusInternalServerError, "Failed to check user roles")
		return
	}

	if !hasAllRoles {
		fmt.Println("User does not have all roles")
		utils.WriteError(w, http.StatusNotFound, "User does not have all roles")
		return
	}

	fmt.Println("User has all roles")
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "User has all roles", nil)
}

func (urc *UserRoleController) HasAnyRoleController(w http.ResponseWriter, r *http.Request) {
	fmt.Println("HasAnyRoleController called in controller layer")
	userIdStr := chi.URLParam(r, "userId")

	fmt.Println("userId from URL param:", userIdStr)

	if userIdStr == "" {
		fmt.Println("User ID is required")
		utils.WriteError(w, http.StatusBadRequest, "User ID is required")
		return
	}

	userIdInt, err := strconv.ParseInt(userIdStr, 10, 64)
	if err != nil {
		fmt.Println("Invalid user ID:", err)
		utils.WriteError(w, http.StatusBadRequest, "Invalid user ID")
		return
	}

	roleNames := r.URL.Query()["roleName"]

	fmt.Println("roleNames from query param:", roleNames)

	if len(roleNames) == 0 {
		fmt.Println("Role names are required")
		utils.WriteError(w, http.StatusBadRequest, "Role names are required")
		return
	}

	hasAnyRole, err := urc.UserRoleService.HasAnyRoleService(userIdInt, roleNames)
	if err != nil {
		fmt.Println("Got error while checking user roles from controller layer", err)
		utils.WriteError(w, http.StatusInternalServerError, "Failed to check user roles")
		return
	}

	if !hasAnyRole {
		fmt.Println("User does not have any role")
		utils.WriteError(w, http.StatusNotFound, "User does not have any role")
		return
	}

	fmt.Println("User has at least one role")
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "User has at least one role", nil)
}
