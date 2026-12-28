package middlewares

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestRequireSelfOrAnyRole(t *testing.T) {
	cases := []struct {
		name      string
		caller    string
		target    string
		isAdmin   bool
		want      int
		roleCheck bool
	}{
		{"own record, no role check", "5", "5", false, http.StatusOK, false},
		{"own record, leading zeros", "5", "005", false, http.StatusOK, false},
		{"someone else, not admin", "5", "6", false, http.StatusForbidden, true},
		{"someone else, admin", "5", "6", true, http.StatusOK, true},
		{"no target, not admin", "5", "", false, http.StatusForbidden, true},
		{"garbage target, not admin", "5", "5abc", false, http.StatusForbidden, true},
		{"not signed in", "", "5", true, http.StatusUnauthorized, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			roles := &fakeRoles{allowed: tc.isAdmin}
			h := NewAuthenticator(nil, roles).RequireSelfOrAnyRole(QueryParam("id"), "admin")(okHandler)

			req := httptest.NewRequest(http.MethodGet, "/getbyid?id="+tc.target, nil)
			rec := callWith(h, req, tc.caller)

			if rec.Code != tc.want {
				t.Fatalf("status = %d, want %d", rec.Code, tc.want)
			}
			if ran := len(roles.calls) > 0; ran != tc.roleCheck {
				t.Fatalf("role check ran = %v, want %v", ran, tc.roleCheck)
			}
		})
	}
}

func TestURLParamReadsChiRouteParams(t *testing.T) {
	r := chi.NewRouter()
	var got string
	r.Get("/users/{userId}", func(w http.ResponseWriter, req *http.Request) {
		got = URLParam("userId")(req)
	})
	r.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/users/42", nil))
	if got != "42" {
		t.Fatalf("URLParam = %q, want 42", got)
	}
}
