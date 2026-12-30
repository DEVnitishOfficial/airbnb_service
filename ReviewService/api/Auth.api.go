package api

import (
	"ReviewService/dto"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// AuthRequestTimeout bounds each user lookup, matching the HotelService client:
// a gateway that accepts the connection but never answers must not hold the
// reviews request open indefinitely.
const AuthRequestTimeout = 10 * time.Second

var authClient = &http.Client{Timeout: AuthRequestTimeout}

// DefaultAuthServiceURL is where the auth service (the gateway, which owns the
// users) listens in local development.
const DefaultAuthServiceURL = "http://localhost:3000"

// authServiceURL is set once at startup from AUTH_SERVICE_URL.
var authServiceURL = DefaultAuthServiceURL

// SetAuthServiceURL sets the auth service base URL used by FetchUsersByIds.
func SetAuthServiceURL(baseURL string) {
	authServiceURL = baseURL
}

// FetchUsersByIds asks the auth service for the given users. The call ends
// when ctx is cancelled (for example, the client disconnects) or after
// AuthRequestTimeout, whichever comes first.
func FetchUsersByIds(ctx context.Context, userIds []int64, authHeader string) ([]dto.UserDTO, error) {
	url := authServiceURL + "/getbulkinfobyids"

	jsonData, err := json.Marshal(userIds)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal userIds: %w", err)
	}

	fmt.Println("Request payload for user service:", string(jsonData))
	fmt.Println("Auth Header being sent to user service:", authHeader)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewBuffer(jsonData))
	if err != nil {
		return nil, fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")

	if authHeader != "" {
		req.Header.Set("Authorization", authHeader)
		fmt.Println("Authorization header added:", authHeader)
	} else {
		fmt.Println("No Authorization header provided")
	}

	resp, err := authClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to call user service: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		bodyBytes, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("non-200 response: %s", string(bodyBytes))
	}

	var respData struct {
		Data map[string]dto.UserDTO `json:"data"`
	}
	err = json.NewDecoder(resp.Body).Decode(&respData)
	if err != nil {
		return nil, fmt.Errorf("failed to decode response: %w", err)
	}

	var users []dto.UserDTO
	for _, user := range respData.Data {
		users = append(users, user)
	}

	return users, nil
}
