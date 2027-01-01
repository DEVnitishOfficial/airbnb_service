package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// ErrUserNotFound means no account has the given email.
var ErrUserNotFound = errors.New("no account with this email")

// ErrNoAdminRole means the roles table has no role named admin (deleted or
// renamed), so nobody can be promoted until it is back.
var ErrNoAdminRole = errors.New("no role named admin; run the migrations or recreate it")

// PromoteToAdmin gives the account with this email the admin role. It is how
// the first admin is made: run "gateway promote-admin <email>" after that
// person has signed up. Running it again changes nothing; promoted reports
// whether this call added the role.
func PromoteToAdmin(ctx context.Context, db *sql.DB, email string) (promoted bool, err error) {
	res, err := db.ExecContext(ctx, `INSERT INTO user_roles (user_id, role_id)
		SELECT u.id, r.id FROM users u JOIN roles r ON r.name = 'admin'
		WHERE u.email = ?
		  AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = r.id)`, email)
	if err != nil {
		return false, fmt.Errorf("grant admin role: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("grant admin role: %w", err)
	}
	if n > 0 {
		return true, nil
	}
	// Nothing was inserted: say "already an admin" only if the account really
	// has the role, not when the account or the role is missing.
	var userExists, roleExists, isAdmin bool
	err = db.QueryRowContext(ctx, `SELECT
		EXISTS (SELECT 1 FROM users WHERE email = ?),
		EXISTS (SELECT 1 FROM roles WHERE name = 'admin'),
		EXISTS (SELECT 1 FROM user_roles ur
			JOIN users u ON u.id = ur.user_id
			JOIN roles r ON r.id = ur.role_id
			WHERE u.email = ? AND r.name = 'admin')`, email, email).Scan(&userExists, &roleExists, &isAdmin)
	if err != nil {
		return false, fmt.Errorf("look up account: %w", err)
	}
	switch {
	case !userExists:
		return false, ErrUserNotFound
	case !roleExists:
		return false, ErrNoAdminRole
	case !isAdmin:
		return false, errors.New("admin role was not granted; try again")
	}
	return false, nil // already an admin
}
