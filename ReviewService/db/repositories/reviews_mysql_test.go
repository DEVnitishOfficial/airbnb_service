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

// newTestDB creates a database with every migration applied and returns a
// pool configured like production.
func newTestDB(t *testing.T) *sql.DB {
	t.Helper()
	db := newEmptyDB(t)
	for _, file := range migrationFiles(t) {
		applyMigration(t, db, file)
	}
	return db
}

// newEmptyDB creates a throwaway database with no tables.
func newEmptyDB(t *testing.T) *sql.DB {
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

	return db
}

// migrationFiles lists the migrations in the order goose applies them.
func migrationFiles(t *testing.T) []string {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(migrationsDir, "*.sql"))
	if err != nil || len(files) == 0 {
		t.Fatalf("find migrations: %v (found %d)", err, len(files))
	}
	sort.Strings(files)
	return files
}

// applyMigration runs a migration's Up statements one by one, as goose does,
// so the test schema is the real one.
func applyMigration(t *testing.T, db *sql.DB, file string) {
	t.Helper()
	for _, stmt := range upStatements(t, file) {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatalf("apply migration %s: %v", file, err)
		}
	}
}

// upStatements returns the statements of a migration's goose Up section: each
// StatementBegin/End block is one statement.
func upStatements(t *testing.T, file string) []string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Clean(file)) // a file from migrationsDir
	if err != nil {
		t.Fatal(err)
	}
	up, _, found := strings.Cut(string(raw), "-- +goose Down")
	if !found {
		t.Fatal("migration has no Down section")
	}
	var stmts []string
	var current []string
	inBlock := false
	for _, line := range strings.Split(up, "\n") {
		switch strings.TrimSpace(line) {
		case "-- +goose StatementBegin":
			inBlock, current = true, nil
		case "-- +goose StatementEnd":
			inBlock = false
			stmts = append(stmts, strings.TrimSpace(strings.Join(current, "\n")))
		default:
			if inBlock {
				current = append(current, line)
			}
		}
	}
	if len(stmts) == 0 {
		t.Fatalf("migration %s has no StatementBegin/End blocks", file)
	}
	return stmts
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
	app := router.SetupRouter(internalToken, controllers.ReadyHandler(db), router.NewReviewRouter(controllers.NewReviewController(services.NewReviewService(r, nil))))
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

// An existing database may hold several reviews of one booking, live and
// deleted. The migration keeps one per booking, archives the rest, and adds the
// unique index; the review service can then start.
func TestUniqueReviewMigrationReconcilesExistingDuplicates(t *testing.T) {
	db := newEmptyDB(t)
	files := migrationFiles(t)
	applyMigration(t, db, files[0]) // the schema before the unique index

	seed := []struct {
		id, booking int64
		deleted     bool
	}{
		{1, 3, true},  // booking 3: deleted first review...
		{2, 3, false}, // ...then a live one, which is kept
		{3, 3, false},
		{4, 5, true}, // booking 5: all deleted, the earliest is kept
		{5, 5, true},
		{6, 9, false}, // booking 9: one review, untouched
	}
	for _, r := range seed {
		deleted := sql.NullTime{Time: time.Now(), Valid: r.deleted}
		if _, err := db.Exec("INSERT INTO reviews (id, user_id, booking_id, hotel_id, comment, rating, deleted_at) VALUES (?, 7, ?, 4, 'x', 4, ?)",
			r.id, r.booking, deleted); err != nil {
			t.Fatal(err)
		}
	}

	for _, file := range files[1:] {
		applyMigration(t, db, file)
	}

	ids := func(query string) []int64 {
		rows, err := db.Query(query)
		if err != nil {
			t.Fatal(err)
		}
		defer func() {
			if err := rows.Close(); err != nil {
				t.Errorf("close rows: %v", err)
			}
		}()
		var out []int64
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				t.Fatal(err)
			}
			out = append(out, id)
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		return out
	}
	if got := fmt.Sprint(ids("SELECT id FROM reviews ORDER BY id")); got != "[2 4 6]" {
		t.Fatalf("kept reviews %s, want [2 4 6]", got)
	}
	if got := fmt.Sprint(ids("SELECT id FROM reviews_duplicate_archive ORDER BY id")); got != "[1 3 5]" {
		t.Fatalf("archived reviews %s, want [1 3 5]", got)
	}
	if _, err := repo.NewReviewRepository(db).Create(author, 3, 4, "again", 5); !errors.Is(err, repo.ErrBookingAlreadyReviewed) {
		t.Fatalf("new review of booking 3 after the migration: err = %v, want ErrBookingAlreadyReviewed", err)
	}
}
