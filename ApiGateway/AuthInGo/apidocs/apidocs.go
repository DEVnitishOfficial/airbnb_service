// Package apidocs serves the gateway's OpenAPI document.
package apidocs

import (
	_ "embed"
	"net/http"
)

// Spec is the OpenAPI 3 description of every route the gateway serves. A test
// in the router package fails when a route is missing from it, or it lists one
// the gateway does not serve.
//
//go:embed openapi.yaml
var Spec []byte

// Handler answers GET /openapi.yaml, so Swagger UI or a client generator can
// load the document from the running gateway.
func Handler(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/yaml; charset=utf-8")
	_, _ = w.Write(Spec)
}
