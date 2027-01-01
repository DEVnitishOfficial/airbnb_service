package service

import (
	db "AuthInGo/db/repositories"
	"AuthInGo/models"
	"log/slog"
)

// ErrRoleNameTaken means another role already has the name.
var ErrRoleNameTaken = db.ErrRoleNameTaken

// ErrRoleNotFound means no role has the id.
var ErrRoleNotFound = db.ErrRoleNotFound

type RoleService interface {
	GetRoleByIdService(id int64) (*models.Role, error)
	GetRoleByNameService(name string) (*models.Role, error)
	GetAllRolesService() ([]*models.Role, error)
	CreateRoleService(name string, description string) (*models.Role, error)
	DeleteRoleByIdService(id int64) error
	UpdateRoleByIdService(id int64, name string, description string) (*models.Role, error)
}

type RoleServiceImpl struct {
	roleRepository db.RoleRepository
}

func NewRoleService(_roleRepository db.RoleRepository) RoleService {
	return &RoleServiceImpl{
		roleRepository: _roleRepository,
	}
}

func (r *RoleServiceImpl) GetRoleByIdService(id int64) (*models.Role, error) {
	slog.Debug("Fetching user role from service layer")

	role, error := r.roleRepository.GetById(id)

	if error != nil {
		slog.Error("Got error while fetching role from service layer", "err", error)
		return nil, error
	}
	return role, nil
}

func (r *RoleServiceImpl) GetRoleByNameService(name string) (*models.Role, error) {
	slog.Debug("Fetching role by name from service layer")
	role, err := r.roleRepository.GetRoleByName(name)
	if err != nil {
		slog.Error("Got error while fetching role by name from service layer", "err", err)
		return nil, err
	}
	slog.Debug("Role fetched successfully", "value", role)
	return role, nil
}

func (r *RoleServiceImpl) GetAllRolesService() ([]*models.Role, error) {
	slog.Debug("Fetching all roles from service layer")
	roles, err := r.roleRepository.GetAllRoles()
	if err != nil {
		slog.Error("Got error while fetching all roles from service layer", "err", err)
		return nil, err
	}
	slog.Debug("All roles fetched successfully", "value", roles)
	return roles, nil
}

func (r *RoleServiceImpl) CreateRoleService(name string, description string) (*models.Role, error) {
	slog.Debug("Creating role in service layer")
	role, err := r.roleRepository.CreateRole(name, description)
	if err != nil {
		slog.Error("Got error while creating role in service layer", "err", err)
		return nil, err
	}
	slog.Debug("Role created successfully", "value", role)
	return role, nil
}

func (r *RoleServiceImpl) DeleteRoleByIdService(id int64) error {
	slog.Debug("Deleting role in service layer")
	err := r.roleRepository.DeleteRoleById(id)
	if err != nil {
		slog.Error("Got error while deleting role in service layer", "err", err)
		return err
	}
	return nil
}

func (r *RoleServiceImpl) UpdateRoleByIdService(id int64, name string, description string) (*models.Role, error) {
	slog.Debug("Updating role in service layer")
	role, err := r.roleRepository.UpdateRoleById(id, name, description)
	if err != nil {
		slog.Error("Got error while updating role in service layer", "err", err)
		return nil, err
	}
	slog.Debug("Role updated successfully", "value", role)
	return role, nil
}
