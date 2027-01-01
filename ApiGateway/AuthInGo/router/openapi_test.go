package router

import (
	"AuthInGo/apidocs"
	"net/http"
	"regexp"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

// documentedRoutes reads "METHOD /path" for every operation in the spec. The
// spec's layout is fixed: paths at two spaces, methods at four.
func documentedRoutes(t *testing.T) map[string]bool {
	t.Helper()
	pathLine := regexp.MustCompile(`^  (/\S*):\s*$`)
	methodLine := regexp.MustCompile(`^    (get|post|put|patch|delete):\s*$`)
	routes := map[string]bool{}
	current := ""
	for _, line := range strings.Split(strings.ReplaceAll(string(apidocs.Spec), "\r\n", "\n"), "\n") {
		if m := pathLine.FindStringSubmatch(line); m != nil {
			current = m[1]
		} else if m := methodLine.FindStringSubmatch(line); m != nil && current != "" {
			routes[strings.ToUpper(m[1])+" "+current] = true
		} else if line != "" && !strings.HasPrefix(line, " ") {
			current = "" // left the paths section
		}
	}
	if len(routes) < 40 {
		t.Fatalf("read only %d operations from openapi.yaml; did its layout change?", len(routes))
	}
	return routes
}

// The spec and the router must list the same routes, so the document a
// frontend is built from is never missing an endpoint or describing a gone one.
func TestOpenAPISpecListsExactlyTheServedRoutes(t *testing.T) {
	mux, _ := newTestRouter(t)
	documented := documentedRoutes(t)
	served := map[string]bool{}
	err := chi.Walk(mux, func(method, route string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		served[method+" "+route] = true
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for r := range served {
		if !documented[r] {
			t.Errorf("%s is served but not in apidocs/openapi.yaml", r)
		}
	}
	for r := range documented {
		if !served[r] {
			t.Errorf("%s is in apidocs/openapi.yaml but not served", r)
		}
	}
}
