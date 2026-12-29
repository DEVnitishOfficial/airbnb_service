package clients

import (
	"ReviewService/servicetoken"
	"net/http"
	"net/http/httptest"
	"testing"
)

// Both calls to HotelService must carry the internal token, or HotelService
// rejects them with 401 and ratings never update.
func TestHotelClientSendsTheInternalToken(t *testing.T) {
	const token = "internal-token-for-tests"
	var got []string
	hotel := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = append(got, r.Method+" "+r.URL.Path+" "+r.Header.Get(servicetoken.Header))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data": {"rating": 4.5, "ratingCount": 2}}`))
	}))
	t.Cleanup(hotel.Close)

	c := NewHotelClient(hotel.URL, token)
	if _, err := c.GetHotelRating(4); err != nil {
		t.Fatalf("GetHotelRating: %v", err)
	}
	if err := c.UpdateHotelRating(4, 4.5, 2); err != nil {
		t.Fatalf("UpdateHotelRating: %v", err)
	}

	// The rating is written through the internal route, not the admin update
	want := []string{"GET /hotels/id/4 " + token, "PUT /hotels/4/rating " + token}
	if len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("HotelService received %v, want %v", got, want)
	}
}
