package middlewares

import (
	"AuthInGo/servicetoken"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestServiceOr(t *testing.T) {
	const secret = "the-internal-service-token-value-0123456789"
	for _, tc := range []struct {
		name, configured, sent, want string
	}{
		{"right token", secret, secret, "service"},
		{"wrong token", secret, secret + "x", "user checks"},
		{"no token sent", secret, "", "user checks"},
		{"none configured", "", "", "user checks"},
	} {
		var got string
		h := ServiceOr(tc.configured,
			http.HandlerFunc(func(http.ResponseWriter, *http.Request) { got = "service" }),
			http.HandlerFunc(func(http.ResponseWriter, *http.Request) { got = "user checks" }))
		req := httptest.NewRequest(http.MethodPost, "/getbulkinfobyids", nil)
		if tc.sent != "" {
			req.Header.Set(servicetoken.Header, tc.sent)
		}
		h.ServeHTTP(httptest.NewRecorder(), req)
		if got != tc.want {
			t.Errorf("%s: went to %q, want %q", tc.name, got, tc.want)
		}
	}
}
