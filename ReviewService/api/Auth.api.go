package api

import (
	"ReviewService/dto"
	"ReviewService/logging"
	"ReviewService/servicetoken"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// AuthRequestTimeout bounds each user lookup: a gateway that accepts the
// connection but never answers must not hold the reviews request open. It is
// well under the gateway's 8s limit for the whole reviews call, so a slow
// lookup fails here, with a logged cause, before the gateway gives up.
const AuthRequestTimeout = 5 * time.Second

// MaxIdsPerLookup is the most user ids the auth service accepts in one call
// (the gateway's dto.MaxBulkUserIDs).
const MaxIdsPerLookup = 100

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

// internalToken is set once at startup from INTERNAL_SERVICE_TOKEN.
var internalToken string

// SetInternalToken sets the service token user lookups are sent with. The
// lookup runs for guests too (hotel reviews are public), so it authenticates
// as this service, never with the caller's token.
func SetInternalToken(token string) {
	internalToken = token
}

// FetchUsersByIds asks the auth service for the given users, at most
// MaxIdsPerLookup per call. No ids means no users and no call: the auth
// service rejects an empty list. Each call ends when ctx is cancelled (for
// example, the client disconnects) or after AuthRequestTimeout, whichever
// comes first.
func FetchUsersByIds(ctx context.Context, userIds []int64) ([]dto.UserDTO, error) {
	var users []dto.UserDTO
	for start := 0; start < len(userIds); start += MaxIdsPerLookup {
		end := min(start+MaxIdsPerLookup, len(userIds))
		batch, err := fetchUsersBatch(ctx, userIds[start:end])
		if err != nil {
			return nil, err
		}
		users = append(users, batch...)
	}
	return users, nil
}

func fetchUsersBatch(ctx context.Context, userIds []int64) ([]dto.UserDTO, error) {
	url := authServiceURL + "/getbulkinfobyids"

	jsonData, err := json.Marshal(userIds)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal userIds: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewBuffer(jsonData))
	if err != nil {
		return nil, fmt.Errorf("failed to create request: %w", err)
	}
	logging.Forward(req)
	req.Header.Set("Content-Type", "application/json")

	// Never logged: it is the key every service trusts.
	req.Header.Set(servicetoken.Header, internalToken)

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
