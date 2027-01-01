package models

// Role is a row of the roles table.
type Role struct {
	RoleId      int64  `json:"roleId"`
	RoleName    string `json:"roleName"`
	Description string `json:"description"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
}

type Permission struct {
	ID             int64  `json:"id"`
	PermissionName string `json:"permissionName"`
	Description    string `json:"description"`
	Resource       string `json:"resource"`
	Action         string `json:"action"`
	CreatedAt      string `json:"createdAt"`
	UpdatedAt      string `json:"updatedAt"`
}

type RolePermission struct {
	ID           int64  `json:"id"`
	RoleId       int64  `json:"roleId"`
	PermissionId int64  `json:"permissionId"`
	CreatedAt    string `json:"createdAt"`
	UpdatedAt    string `json:"updatedAt"`
}

// UserRole is a role a user holds, with the user's name and email.
type UserRole struct {
	UserId      int64  `json:"userId"`
	UserName    string `json:"userName"`
	Email       string `json:"email"`
	RoleId      int64  `json:"roleId"`
	RoleName    string `json:"roleName"`
	Description string `json:"description"`
}
