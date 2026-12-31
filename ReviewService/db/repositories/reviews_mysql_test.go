package db_test

// These tests run the production repository against a real MySQL server, so
// the SQL itself (the user_id predicate, matched-row counting) is what gets
// tested. Set REVIEW_TEST_MYSQL_DSN to a server DSN without a database name,
// for example "root:test@tcp(127.0.0.1:3306)/". Each run creates a throwaway
// database and drops it afterwards. Without the variable the tests are skipped.

import (
	dbconfig "ReviewService/config/db"
	"ReviewService/controllers"
	repo "ReviewService/db/repositories"
	"ReviewService/router"
	"ReviewService/services"
	"ReviewService/servicetoken"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"
)

const migrationsDir = "../migrations"

// newTestDB creates an empty database with the reviews table and returns a
// pool configured like production.
func newTestDB(t *testing.T) *sql.DB {
	t.Helper()
	dsn := os.Getenv("REVIEW_TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("REVIEW_TEST_MYSQL_DSN not set; skipping MySQL tests")
	}

	admin, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := admin.Close(); err != nil {
			t.Errorf("close admin connection: %v", err)
		}
	})

	name := fmt.Sprintf("review_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec("CREATE DATABASE " + name); err != nil {
		t.Fatalf("create database: %v", err)
	}
	// Cleanups run last-in first-out: this drop runs before the admin pool closes.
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
	dbconfig.ApplyRequiredOptions(cfg)
	db, err := sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Errorf("close test database %s: %v", name, err)
		}
	})

	files, err := filepath.Glob(filepath.Join(migrationsDir, "*.sql"))
	if err != nil || len(files) == 0 {
		t.Fatalf("find migrations: %v (found %d)", err, len(files))
	}
	sort.Strings(files) // goose applies them in version order
	for _, file := range files {
		if _, err := db.Exec(upMigration(t, file)); err != nil {
			t.Fatalf("apply migration %s: %v", file, err)
		}
	}
	return db
}

// upMigration returns the goose "Up" statement of a migration, so the test
// schema is the real one.
func upMigration(t *testing.T, file string) string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Clean(file)) // a file from migrationsDir
	if err != nil {
		t.Fatal(err)
	}
	up, _, found := strings.Cut(string(raw), "-- +goose Down")
	if !found {
		t.Fatal("migration has no Down section")
	}
	var lines []string
	for _, line := range strings.Split(up, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(line), "-- +goose") {
			lines = append(lines, line)
		}
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

const (
	author   int64 = 7
	stranger int64 = 8
)

func TestRepositoryOwnerPredicate(t *testing.T) {
	ctx := context.Background()
	r := repo.NewReviewRepository(newTestDB(t))
	review, err := r.Create(author, 3, 4, "nice", 4)
	if err != nil {
		t.Fatal(err)
	}

	// Called directly, past the service's ownership check: the SQL alone
	// must refuse another user's review.
	if _, err := r.Update(ctx, review.Id, stranger, "spam", 1); !errors.Is(err, repo.ErrReviewNotFound) {
		t.Fatalf("stranger update: err = %v, want ErrReviewNotFound", err)
	}
	if err := r.Delete(ctx, review.Id, stranger); !errors.Is(err, repo.ErrReviewNotFound) {
		t.Fatalf("stranger delete: err = %v, want ErrReviewNotFound", err)
	}

	stored, err := r.GetByID(ctx, review.Id)
	if err != nil {
		t.Fatalf("review gone after stranger delete: %v", err)
	}
	if stored.Comment != "nice" || stored.Rating != 4 {
		t.Fatalf("stored review = %q/%d, want nice/4", stored.Comment, stored.Rating)
	}
}

func TestRepositoryUnchangedUpdateSucceeds(t *testing.T) {
	ctx := context.Background()
	r := repo.NewReviewRepository(newTestDB(t))
	review, err := r.Create(author, 3, 4, "nice", 4)
	if err != nil {
		t.Fatal(err)
	}

	// Writing the values the row already has changes 0 rows; it still matched.
	for i := 0; i < 2; i++ {
		got, err := r.Update(ctx, review.Id, author, "nice", 4)
		if err != nil {
			t.Fatalf("update %d with unchanged values: %v", i+1, err)
		}
		if got.Comment != "nice" || got.Rating != 4 {
			t.Fatalf("update %d returned %q/%d", i+1, got.Comment, got.Rating)
		}
	}
}

func TestRoutesAgainstMySQL(t *testing.T) {
	db := newTestDB(t)
	r := repo.NewReviewRepository(db)
	review, err := r.Create(author, 3, 4, "nice", 4)
	if err != nil {
		t.Fatal(err)
	}
	internalToken := strings.Repeat("i", servicetoken.MinLength)
	app := router.SetupRouter(internalToken, router.NewReviewRouter(controllers.NewReviewController(services.NewReviewService(r, nil))))
	target := fmt.Sprintf("/reviews/%d", review.Id)

	send := func(method string, user int64, body string) int {
		req := httptest.NewRequest(method, target, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-User-ID", fmt.Sprint(user))
		req.Header.Set(servicetoken.Header, internalToken)
		rec := httptest.NewRecorder()
		app.ServeHTTP(rec, req)
		return rec.Code
	}

	if code := send(http.MethodPut, stranger, `{"comment": "spam", "rating": 1}`); code != http.StatusForbidden {
		t.Fatalf("stranger PUT: %d, want 403", code)
	}
	if code := send(http.MethodDelete, stranger, ""); code != http.StatusForbidden {
		t.Fatalf("stranger DELETE: %d, want 403", code)
	}
	for i := 0; i < 2; i++ {
		if code := send(http.MethodPut, author, `{"comment": "nice", "rating": 4}`); code != http.StatusOK {
			t.Fatalf("author PUT %d with unchanged values: %d, want 200", i+1, code)
		}
	}
	if code := send(http.MethodDelete, author, ""); code != http.StatusOK {
		t.Fatalf("author DELETE: %d, want 200", code)
	}
	if code := send(http.MethodDelete, author, ""); code != http.StatusNotFound {
		t.Fatalf("second DELETE: %d, want 404", code)
	}
}

func TestRepositoryAllowsOneReviewPerBooking(t *testing.T) {
	db := newTestDB(t)
	r := repo.NewReviewRepository(db)
	if _, err := r.Create(author, 3, 4, "nice", 4); err != nil {
		t.Fatal(err)
	}

	_, err := r.Create(author, 3, 4, "again", 5)
	if !errors.Is(err, repo.ErrBookingAlreadyReviewed) {
		t.Fatalf("second review of booking 3: err = %v, want ErrBookingAlreadyReviewed", err)
	}
	if _, err := r.Create(author, 9, 4, "another stay", 5); err != nil {
		t.Fatalf("review of a different booking: %v", err)
	}
}
