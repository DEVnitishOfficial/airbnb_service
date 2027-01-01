package db

// Needs GATEWAY_TEST_MYSQL_DSN, like users_mysql_test.go: duplicate keys and
// RowsAffected are MySQL behaviour a fake would only imitate.

import (
	"errors"
	"testing"
)

func TestCreateRoleReturnsTheStoredRole(t *testing.T) {
	roles := NewRoleRepository(openSignupDB(t))

	role, err := roles.CreateRole("support", "answers guests")
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if role.RoleId == 0 || role.RoleName != "support" || role.Description != "answers guests" || role.CreatedAt == "" {
		t.Fatalf("created role = %+v, want the stored row with its id and timestamps", role)
	}
}

func TestDuplicateRoleNameIsErrRoleNameTaken(t *testing.T) {
	roles := NewRoleRepository(openSignupDB(t))
	if _, err := roles.CreateRole("support", "answers guests"); err != nil {
		t.Fatal(err)
	}
	if _, err := roles.CreateRole("support", "again"); !errors.Is(err, ErrRoleNameTaken) {
		t.Fatalf("create duplicate: got %v, want ErrRoleNameTaken", err)
	}

	other, err := roles.CreateRole("billing", "handles refunds")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := roles.UpdateRoleById(other.RoleId, "support", "x"); !errors.Is(err, ErrRoleNameTaken) {
		t.Fatalf("rename to a taken name: got %v, want ErrRoleNameTaken", err)
	}
}

func TestUpdateRoleWithTheSameValuesSucceeds(t *testing.T) {
	roles := NewRoleRepository(openSignupDB(t))
	role, err := roles.CreateRole("support", "answers guests")
	if err != nil {
		t.Fatal(err)
	}
	// MySQL reports 0 affected rows when nothing changes; that is not "missing".
	if _, err := roles.UpdateRoleById(role.RoleId, "support", "answers guests"); err != nil {
		t.Fatalf("unchanged update: %v", err)
	}
}

func TestMissingRoleIsNotFound(t *testing.T) {
	roles := NewRoleRepository(openSignupDB(t))

	if role, err := roles.GetById(999); role != nil || err != nil {
		t.Fatalf("GetById(999) = %v, %v; want nil, nil", role, err)
	}
	if role, err := roles.GetRoleByName("nobody"); role != nil || err != nil {
		t.Fatalf("GetRoleByName = %v, %v; want nil, nil", role, err)
	}
	if _, err := roles.UpdateRoleById(999, "ghost", "x"); !errors.Is(err, ErrRoleNotFound) {
		t.Fatalf("update missing: got %v, want ErrRoleNotFound", err)
	}
	if err := roles.DeleteRoleById(999); !errors.Is(err, ErrRoleNotFound) {
		t.Fatalf("delete missing: got %v, want ErrRoleNotFound", err)
	}
}
