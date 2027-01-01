package db

// These tests need a real MySQL server, because the behaviour under test is a
// transaction rollback. Set GATEWAY_TEST_MYSQL_DSN to a server DSN without a
// database name, for example "root:test@tcp(127.0.0.1:3306)/". Each run creates
// a throwaway database and drops it afterwards. Without the variable the tests
// are skipped.

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
)

// The parts of the real schema that signup touches.
var signupSchema = []string{
	`CREATE TABLE users (
		id SERIAL PRIMARY KEY,
		username VARCHAR(255) NOT NULL,
		email VARCHAR(255) NOT NULL,
		password VARCHAR(255) NOT NULL,
		UNIQUE INDEX uq_users_email (email)
	)`,
	`CREATE TABLE roles (
		id INT AUTO_INCREMENT PRIMARY KEY,
		name VARCHAR(100) NOT NULL UNIQUE,
		description TEXT,
		created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
	)`,
	`CREATE TABLE user_roles (
		id INT PRIMARY KEY AUTO_INCREMENT,
		user_id BIGINT UNSIGNED NOT NULL,
		role_id INT NOT NULL,
		FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
		FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
	)`,
}

func openSignupDB(t *testing.T) *sql.DB {
	t.Helper()
	dsn := os.Getenv("GATEWAY_TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("GATEWAY_TEST_MYSQL_DSN not set; skipping MySQL tests")
	}
	admin, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = admin.Close() })

	name := fmt.Sprintf("gateway_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec("CREATE DATABASE " + name); err != nil {
		t.Fatalf("create database: %v", err)
	}
	t.Cleanup(func() {
		if _, err := admin.Exec("DROP DATABASE " + name); err != nil {
			t.Errorf("drop test database %s (drop it by hand): %v", name, err)
		}
	})

	cfg, err := mysql.ParseDSN(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.DBName = name
	db, err := sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	for _, stmt := range signupSchema {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatalf("create schema: %v", err)
		}
	}
	return db
}

func countRows(t *testing.T, db *sql.DB, table string) int {
	t.Helper()
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// A signup that fails after the user insert must keep nothing, so the unique
// email index does not block the retry with a half-created account.
func TestCreateRollsBackWhenTheRoleCannotBeAssigned(t *testing.T) {
	db := openSignupDB(t)
	users := NewUserRepository(db)

	// No "user" role yet: the role lookup fails after the user row is inserted.
	if _, err := users.Create("ann", "ann@example.com", "hash"); err == nil {
		t.Fatal("Create succeeded without a default role")
	}
	if n := countRows(t, db, "users"); n != 0 {
		t.Fatalf("%d user rows left after a failed signup, want 0", n)
	}

	if _, err := db.Exec("INSERT INTO roles (name) VALUES ('user')"); err != nil {
		t.Fatal(err)
	}
	created, err := users.Create("ann", "ann@example.com", "hash")
	if err != nil {
		t.Fatalf("retry after the failure: %v", err)
	}
	var roles int
	if err := db.QueryRow("SELECT COUNT(*) FROM user_roles WHERE user_id = ?", created.ID).Scan(&roles); err != nil {
		t.Fatal(err)
	}
	if roles != 1 {
		t.Fatalf("new user has %d roles, want 1", roles)
	}

	if _, err := users.Create("ann2", "ANN@example.com", "hash"); !errors.Is(err, ErrEmailTaken) {
		t.Fatalf("duplicate email: got %v, want ErrEmailTaken", err)
	}
}

func TestPromoteToAdmin(t *testing.T) {
	db := openSignupDB(t)
	if _, err := db.Exec("INSERT INTO roles (name) VALUES ('user')"); err != nil {
		t.Fatal(err)
	}
	if _, err := NewUserRepository(db).Create("ann", "ann@example.com", "hash"); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	// Without an admin role, the command must fail, not say "already an admin".
	if _, err := PromoteToAdmin(ctx, db, "ann@example.com"); !errors.Is(err, ErrNoAdminRole) {
		t.Fatalf("missing admin role: got %v, want ErrNoAdminRole", err)
	}
	if _, err := db.Exec("INSERT INTO roles (name) VALUES ('admin')"); err != nil {
		t.Fatal(err)
	}

	if _, err := PromoteToAdmin(ctx, db, "nobody@example.com"); !errors.Is(err, ErrUserNotFound) {
		t.Fatalf("unknown email: got %v, want ErrUserNotFound", err)
	}
	for i, want := range []bool{true, false} { // the second run is a no-op
		promoted, err := PromoteToAdmin(ctx, db, "ann@example.com")
		if err != nil || promoted != want {
			t.Fatalf("run %d: promoted=%v err=%v, want promoted=%v", i+1, promoted, err, want)
		}
	}
	var admins int
	if err := db.QueryRow(`SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = 'admin'`).Scan(&admins); err != nil {
		t.Fatal(err)
	}
	if admins != 1 {
		t.Fatalf("%d admin role rows, want 1", admins)
	}
}
