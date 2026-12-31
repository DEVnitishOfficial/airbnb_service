package clients

import (
	"ReviewService/servicetoken"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Both calls to HotelService must carry the internal token, or HotelService
// rejects them with 401 and ratings never update.
func TestHotelClientSendsTheInternalToken(t *testing.T) {
	const token = "internal-token-for-tests"
	var got []string
	var putBody []byte
	hotel := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = append(got, r.Method+" "+r.URL.Path+" "+r.Header.Get(servicetoken.Header))
		if r.Method == http.MethodPut {
			putBody, _ = io.ReadAll(r.Body)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data": {"rating": 4.5, "ratingCount": 2}}`))
	}))
	t.Cleanup(hotel.Close)

	c := NewHotelClient(hotel.URL, token)
	if _, err := c.GetHotelRating(context.Background(), 4); err != nil {
		t.Fatalf("GetHotelRating: %v", err)
	}
	if err := c.UpdateHotelRating(context.Background(), 4, 4.5, 2); err != nil {
		t.Fatalf("UpdateHotelRating: %v", err)
	}

	// The rating is written through the internal route, not the admin update
	want := []string{"GET /hotels/id/4 " + token, "PUT /hotels/4/rating " + token}
	if len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("HotelService received %v, want %v", got, want)
	}

	// The rating route is strict: any extra field would be rejected with 400,
	// so the body must hold exactly these two fields.
	var body map[string]any
	if err := json.Unmarshal(putBody, &body); err != nil {
		t.Fatalf("PUT body is not JSON: %v (%s)", err, putBody)
	}
	if len(body) != 2 || body["rating"] != 4.5 || body["ratingCount"] != float64(2) {
		t.Fatalf("PUT body = %s, want exactly {\"rating\":4.5,\"ratingCount\":2}", putBody)
	}
}

// stalledHotel accepts requests but never answers until the test ends, like a
// HotelService that is hung.
func stalledHotel(t *testing.T) string {
	t.Helper()
	release := make(chan struct{})
	hotel := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	t.Cleanup(func() {
		close(release)
		hotel.Close()
	})
	return hotel.URL
}

func TestHotelClientHasATimeout(t *testing.T) {
	if c := NewHotelClient("http://unused", "t"); c.HttpClient.Timeout != RequestTimeout || RequestTimeout <= 0 {
		t.Fatalf("client timeout = %v, want %v", c.HttpClient.Timeout, RequestTimeout)
	}
}

func TestHotelClientGivesUpOnAStalledHotelService(t *testing.T) {
	c := NewHotelClient(stalledHotel(t), "t")
	c.HttpClient.Timeout = 100 * time.Millisecond // short, so the test is fast

	calls := map[string]func() error{
		"GetHotelRating": func() error {
			_, err := c.GetHotelRating(context.Background(), 4)
			return err
		},
		"UpdateHotelRating": func() error { return c.UpdateHotelRating(context.Background(), 4, 4.5, 2) },
	}
	for name, call := range calls {
		start := time.Now()
		if err := call(); err == nil {
			t.Errorf("%s: no error from a HotelService that never answered", name)
		}
		if took := time.Since(start); took > 2*time.Second {
			t.Errorf("%s took %v, want it to stop at the timeout", name, took)
		}
	}
}

func TestHotelClientStopsWhenTheCallerCancels(t *testing.T) {
	c := NewHotelClient(stalledHotel(t), "t") // default timeout: only ctx can stop it quickly

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	start := time.Now()
	if err := c.UpdateHotelRating(ctx, 4, 4.5, 2); err == nil {
		t.Fatal("no error after the caller's context ended")
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Fatalf("took %v, want it to stop when the context ends", took)
	}
}

func TestHotelClientReportsAMissingHotel(t *testing.T) {
	hotel := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	}))
	t.Cleanup(hotel.Close)

	err := NewHotelClient(hotel.URL, "t").UpdateHotelRating(context.Background(), 4, 4.5, 2)
	if !errors.Is(err, ErrHotelNotFound) {
		t.Fatalf("err = %v, want ErrHotelNotFound", err)
	}
}
