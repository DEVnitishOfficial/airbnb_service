package middlewares

import (
	"AuthInGo/requestctx"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
)

// fakeRoles records every call so tests can check the middleware asks the
// injected checker (the shared pool) and nothing else.
type fakeRoles struct {
	allowed bool
	err     error
	calls   []string
	userID  int64
	roles   []string
}

func (f *fakeRoles) HasAllRoles(userID int64, roles []string) (bool, error) {
	f.calls, f.userID, f.roles = append(f.calls, "all"), userID, roles
	return f.allowed, f.err
}

func (f *fakeRoles) HasAnyRole(userID int64, roles []string) (bool, error) {
	f.calls, f.userID, f.roles = append(f.calls, "any"), userID, roles
	return f.allowed, f.err
}

var okHandler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
	_, _ = w.Write([]byte("ok"))
})

// callAs sends a request with userID already on the context, as Authenticate
// would leave it. An empty userID means "not authenticated".
func callAs(h http.Handler, userID string) *httptest.ResponseRecorder {
	return callWith(h, httptest.NewRequest(http.MethodGet, "/admin", nil), userID)
}

// callWith is callAs for a request the test built itself.
func callWith(h http.Handler, req *http.Request, userID string) *httptest.ResponseRecorder {
	if userID != "" {
		req = req.WithContext(requestctx.WithUser(req.Context(), userID, "u@example.com"))
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestRequireAnyRole(t *testing.T) {
	t.Run("allowed", func(t *testing.T) {
		roles := &fakeRoles{allowed: true}
		h := NewAuthenticator(nil, roles).RequireAnyRole("user", "admin")(okHandler)

		rec := callAs(h, "42")

		if rec.Code != http.StatusOK || rec.Body.String() != "ok" {
			t.Fatalf("status = %d, body %q", rec.Code, rec.Body.String())
		}
		if !reflect.DeepEqual(roles.calls, []string{"any"}) || roles.userID != 42 ||
			!reflect.DeepEqual(roles.roles, []string{"user", "admin"}) {
			t.Fatalf("checker called with %+v", roles)
		}
	})
	t.Run("missing role is 403", func(t *testing.T) {
		h := NewAuthenticator(nil, &fakeRoles{allowed: false}).RequireAnyRole("admin")(okHandler)
		if rec := callAs(h, "42"); rec.Code != http.StatusForbidden {
			t.Fatalf("status = %d, want 403", rec.Code)
		}
	})
}

func TestRequireAllRoles(t *testing.T) {
	roles := &fakeRoles{allowed: true}
	h := NewAuthenticator(nil, roles).RequireAllRoles("admin")(okHandler)

	rec := callAs(h, "7")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if !reflect.DeepEqual(roles.calls, []string{"all"}) || roles.userID != 7 {
		t.Fatalf("checker called with %+v", roles)
	}

	roles.allowed = false
	if rec := callAs(h, "7"); rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", rec.Code)
	}
}

func TestRoleCheckWithoutUserIs401(t *testing.T) {
	roles := &fakeRoles{allowed: true}
	h := NewAuthenticator(nil, roles).RequireAnyRole("user")(okHandler)

	for _, userID := range []string{"", "not-a-number"} {
		if rec := callAs(h, userID); rec.Code != http.StatusUnauthorized {
			t.Fatalf("userID %q: status = %d, want 401", userID, rec.Code)
		}
	}
	if len(roles.calls) != 0 {
		t.Fatalf("checker should not run without a user, got %v", roles.calls)
	}
}

func TestRoleCheckErrorDoesNotLeakDetails(t *testing.T) {
	dbErr := errors.New("Error 1040: Too many connections")
	h := NewAuthenticator(nil, &fakeRoles{err: dbErr}).RequireAnyRole("user")(okHandler)

	rec := callAs(h, "42")

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", rec.Code)
	}
	if body := rec.Body.String(); strings.Contains(body, "1040") || strings.Contains(body, "connections") {
		t.Fatalf("database error leaked to client: %q", body)
	}
}
