package middlewares

import (
	"ReviewService/requestctx"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
)

func TestRequireGatewayUserBounds(t *testing.T) {
	cases := []struct {
		header string
		want   int
	}{
		{"1", http.StatusOK},
		{strconv.FormatInt(MaxUserID, 10), http.StatusOK}, // 9007199254740991
		{"9007199254740992", http.StatusUnauthorized},     // MaxUserID + 1
		{"9223372036854775807", http.StatusUnauthorized},  // int64 max
		{"9223372036854775808", http.StatusUnauthorized},  // overflows int64
		{"0", http.StatusUnauthorized},
		{"", http.StatusUnauthorized},
	}
	for _, tc := range cases {
		var seen int64
		h := RequireGatewayUser(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			seen, _ = requestctx.UserID(r.Context())
		}))
		req := httptest.NewRequest(http.MethodPost, "/reviews", nil)
		req.Header.Set(UserIDHeader, tc.header)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)

		if rec.Code != tc.want {
			t.Errorf("X-User-ID %q: status %d, want %d", tc.header, rec.Code, tc.want)
		}
		if tc.want == http.StatusOK && strconv.FormatInt(seen, 10) != tc.header {
			t.Errorf("X-User-ID %q: handler saw %d", tc.header, seen)
		}
	}
}
