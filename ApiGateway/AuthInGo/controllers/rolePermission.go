package controllers

import (
	"AuthInGo/dto"
	services "AuthInGo/services"
	"AuthInGo/utils"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

type RolePermissionController struct {
	rolePermissionService services.RolePermissionService
}

func NewRolePermissionController(_rolePermissionService services.RolePermissionService) *RolePermissionController {
	return &RolePermissionController{
		rolePermissionService: _rolePermissionService,
	}
}

func (rpc *RolePermissionController) GetRolePermissionByIdController(w http.ResponseWriter, r *http.Request) {
	slog.Debug("GetRolePermissionById is called in the controller layer")

	rolePermissionId := chi.URLParam(r, "id")

	slog.Debug("rolePermissionId from URL param", "value", rolePermissionId)

	if rolePermissionId == "" {
		slog.Debug("Role Permission ID is required")
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Role Permission ID is required", fmt.Errorf("role permission ID is required"))
	}

	rolePermissionIdInt, err := strconv.ParseInt(rolePermissionId, 10, 64)
	if err != nil {
		slog.Error("Invalid role permission ID", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid role permission ID", err)
		return
	}

	rolePermission, err := rpc.rolePermissionService.GetRolePermissionByIdService(rolePermissionIdInt)
	if err != nil {
		slog.Error("Failed to fetch role permission", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to fetch role permission", err)
		return
	}
	if rolePermission == nil {
		slog.Debug("Role permission not found")
		utils.WriteJSONErrorResponse(w, http.StatusNotFound, "Role permission not found", fmt.Errorf("role permission with ID %d not found", rolePermissionIdInt))
		return
	}
	slog.Debug("Role permission fetched successfully", "value", rolePermission)
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "Role permission fetched successfully", rolePermission)
}

func (rpc *RolePermissionController) GetRolePermissionByRoleIdController(w http.ResponseWriter, r *http.Request) {
	slog.Debug("GetRolePermissionByRoleId called in controller layer")

	roleIdStr := chi.URLParam(r, "id")

	slog.Debug("rolePermissionId from URL param", "value", roleIdStr)

	if roleIdStr == "" {
		slog.Debug("Role Permission ID is required")
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Role Permission ID is required", fmt.Errorf("role permission ID is required"))
	}

	roleIdInt, err := strconv.ParseInt(roleIdStr, 10, 64)
	if err != nil {
		slog.Error("Invalid role permission ID", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid role permission ID", err)
		return
	}

	rolePermissions, err := rpc.rolePermissionService.GetRolePermissionByRoleIdService(roleIdInt)
	if err != nil {
		slog.Error("Failed to fetch role permissions by role ID", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to fetch role permissions by role ID", err)
		return
	}
	if rolePermissions == nil {
		slog.Debug("No role permissions found for the given role ID")
		utils.WriteJSONErrorResponse(w, http.StatusNotFound, "No role permissions found for the given role ID", fmt.Errorf("no role permissions found for role ID %d", roleIdInt))
		return
	}
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "Role permissions fetched successfully", rolePermissions)
	slog.Debug("Role permissions fetched successfully", "value", rolePermissions)
}

func (rpc *RolePermissionController) AddPermissionToRoleController(w http.ResponseWriter, r *http.Request) {
	slog.Debug("AddPermissionToRole called in controller layer")

	roleIdStr := chi.URLParam(r, "id")
	if roleIdStr == "" {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Role ID is required", fmt.Errorf("missing role ID"))
		return
	}

	roleIdInt, err := strconv.ParseInt(roleIdStr, 10, 64)
	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid role ID", err)
		return
	}

	payload := r.Context().Value("payload").(dto.AssignPermissionRequestDTO)

	rolePermission, err := rpc.rolePermissionService.AddPermissionToRoleService(roleIdInt, payload.PermissionId)
	if err != nil {
		slog.Error("Failed to add permission to role", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to add permission to role", err)
		return
	}
	if rolePermission == nil {
		slog.Debug("Failed to add permission to role: returned nil")
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to add permission to role", fmt.Errorf("failed to add permission to role"))
		return
	}
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "Permission added to role successfully", rolePermission)
	slog.Debug("Permission added to role successfully", "value", rolePermission)
}

func (rpc *RolePermissionController) RemovePermissionFromRoleController(w http.ResponseWriter, r *http.Request) {
	slog.Debug("RemovePermissionFromRole called from controller layer")

	roleIdStr := chi.URLParam(r, "id")
	if roleIdStr == "" {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Role ID is required", fmt.Errorf("missing role ID"))
		return
	}

	roleIdInt, err := strconv.ParseInt(roleIdStr, 10, 64)
	if err != nil {
		utils.WriteJSONErrorResponse(w, http.StatusBadRequest, "Invalid role ID", err)
		return
	}

	payload := r.Context().Value("payload").(dto.RemovePermissionRequestDTO)

	err = rpc.rolePermissionService.RemovePermissionFromRoleService(roleIdInt, payload.PermissionId)

	if err != nil {
		slog.Error("Failed to remove permission from role", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to remove permission from role", err)
		return
	}
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "Permission removed from role successfully", nil)
	slog.Debug("Permission removed from role successfully")
}

func (rpc *RolePermissionController) GetAllRolePermissionsController(w http.ResponseWriter, r *http.Request) {
	slog.Debug("GetAllRolePermissions called inside the controller layer")

	rolePermissions, err := rpc.rolePermissionService.GetAllRolePermissionsService()

	if err != nil {
		slog.Error("Failed to fetch all role permissions", "err", err)
		utils.WriteJSONErrorResponse(w, http.StatusInternalServerError, "Failed to fetch all role permissions", err)
		return
	}
	utils.WriteJSONSuccessResponse(w, http.StatusOK, "Role permissions fetched successfully", rolePermissions)
	slog.Debug("Role permissions fetched successfully", "value", rolePermissions)
}
