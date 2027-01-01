package clients

import (
	"ReviewService/logging"
	"ReviewService/servicetoken"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"
)

// ErrBookingNotFound means BookingService has no booking with that id.
var ErrBookingNotFound = errors.New("booking not found")

// BookingLookupTimeout bounds a booking lookup. It runs inside a request, so it
// is shorter than the server's 10s WriteTimeout: a slow BookingService still
// leaves time to send the error response.
const BookingLookupTimeout = 5 * time.Second

// Booking is what BookingService tells other services about a booking.
type Booking struct {
	ID           int64     `json:"id"`
	UserID       int64     `json:"userId"`
	HotelID      int64     `json:"hotelId"`
	Status       string    `json:"status"`
	CheckInDate  time.Time `json:"checkInDate"`
	CheckOutDate time.Time `json:"checkOutDate"`
}

type BookingClient struct {
	BaseURL       string
	HttpClient    *http.Client
	internalToken string // BookingService rejects calls without it
}

// NewBookingClient calls BookingService at baseURL (scheme://host[:port]).
func NewBookingClient(baseURL string, internalToken string) *BookingClient {
	return &BookingClient{
		BaseURL:       baseURL,
		HttpClient:    &http.Client{Timeout: BookingLookupTimeout},
		internalToken: internalToken,
	}
}

// GetBooking fetches a booking through BookingService's internal route, which
// the gateway does not expose. It returns ErrBookingNotFound on a 404.
func (c *BookingClient) GetBooking(ctx context.Context, bookingID int64) (_ *Booking, err error) {
	url := fmt.Sprintf("%s/api/v1/internal/bookings/%d", c.BaseURL, bookingID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, fmt.Errorf("build booking request: %w", err)
	}
	logging.Forward(req)
	req.Header.Set(servicetoken.Header, c.internalToken)

	resp, err := c.HttpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("get booking %d: %w", bookingID, err)
	}
	defer func() {
		if cerr := resp.Body.Close(); cerr != nil {
			err = errors.Join(err, fmt.Errorf("close booking %d response: %w", bookingID, cerr))
		}
	}()

	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound:
		return nil, ErrBookingNotFound
	default:
		return nil, fmt.Errorf("get booking %d: booking service returned %d", bookingID, resp.StatusCode)
	}

	var res struct {
		Data Booking `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&res); err != nil {
		return nil, fmt.Errorf("decode booking %d: %w", bookingID, err)
	}
	return &res.Data, nil
}
