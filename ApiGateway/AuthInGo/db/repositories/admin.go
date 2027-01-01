package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// ErrUserNotFound means no account has the given email.
var ErrUserNotFound = errors.New("no account with this email")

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
	var exists bool
	if err := db.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM users WHERE email = ?)", email).Scan(&exists); err != nil {
		return false, fmt.Errorf("look up account: %w", err)
	}
	if !exists {
		return false, ErrUserNotFound
	}
	return false, nil // already an admin
}
