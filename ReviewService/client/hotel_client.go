package clients

import (
	"ReviewService/logging"
	"ReviewService/servicetoken"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"
)

// RequestTimeout bounds every call to HotelService. Without it, a HotelService
// that accepts the connection but never answers would hang the rating job,
// which holds a database transaction and the aggregation lock meanwhile.
const RequestTimeout = 10 * time.Second

type HotelClient struct {
	BaseURL       string
	HttpClient    *http.Client
	internalToken string // HotelService rejects calls without it
}

func NewHotelClient(baseURL string, internalToken string) *HotelClient {
	return &HotelClient{
		BaseURL:       baseURL,
		HttpClient:    &http.Client{Timeout: RequestTimeout},
		internalToken: internalToken,
	}
}

// ErrHotelNotFound is HotelService answering 404: the hotel does not exist or
// was deleted, so retrying will not help.
var ErrHotelNotFound = errors.New("hotel not found")

type HotelRating struct {
	Rating      json.Number `json:"rating"`
	RatingCount int64       `json:"ratingCount"`
}

// GetHotelRating fetches the current rating and rating_count for a given hotel ID.
// The request also ends when ctx is cancelled.
func (c *HotelClient) GetHotelRating(ctx context.Context, hotelID int64) (*HotelRating, error) {

	url := fmt.Sprintf("%s/hotels/id/%d", c.BaseURL, hotelID)

	slog.Debug("Fetching hotel rating from URL", "value", url)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, fmt.Errorf("build hotel rating request: %w", err)
	}
	logging.Forward(req)
	req.Header.Set(servicetoken.Header, c.internalToken)

	resp, err := c.HttpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("get hotel rating: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("hotel service returned %d", resp.StatusCode)
	}

	var res struct {
		Data HotelRating `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&res); err != nil {
		return nil, fmt.Errorf("decode response: %w", err)
	}

	// print fetched data
	slog.Debug("Fetched hotel rating data", "value", res.Data)

	return &res.Data, nil
}

// UpdateHotelRating sets the hotel's average rating and rating count through
// HotelService's internal rating route. The public hotel update no longer
// accepts rating fields, and the gateway does not expose this route. The
// request also ends when ctx is cancelled.
func (c *HotelClient) UpdateHotelRating(ctx context.Context, hotelID int64, rating float64, count int64) error {
	url := fmt.Sprintf("%s/hotels/%d/rating", c.BaseURL, hotelID)

	slog.Debug("Updating hotel rating at URL", "value", url)

	payload := map[string]interface{}{
		"rating":      rating,
		"ratingCount": count,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encode hotel rating: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPut, url, bytes.NewBuffer(body))
	if err != nil {
		return fmt.Errorf("build hotel rating request: %w", err)
	}
	logging.Forward(req)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(servicetoken.Header, c.internalToken)

	resp, err := c.HttpClient.Do(req)
	if err != nil {
		return fmt.Errorf("patch hotel rating: %w", err)
	}
	defer resp.Body.Close()

	slog.Debug("hotel service answered a rating update", "status", resp.Status)
	_, _ = io.Copy(io.Discard, resp.Body) // lets the connection be reused

	if resp.StatusCode == http.StatusNotFound {
		return fmt.Errorf("update rating of hotel %d: %w", hotelID, ErrHotelNotFound)
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("hotel update failed: %d", resp.StatusCode)
	}
	return nil
}
