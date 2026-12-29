// Package servicetoken holds the shared secret that proves a request to a
// backend service came from inside the system (the gateway or another
// service), not from a client that reached the service's port directly.
package servicetoken

import (
	"errors"
	"fmt"
	"os"
)

const (
	// Header carries the token on every request the gateway forwards.
	Header = "X-Internal-Token"

	// EnvVar names the environment variable that holds the token.
	EnvVar = "INTERNAL_SERVICE_TOKEN"

	// MinLength matches JWT_SECRET: long enough that guessing is hopeless.
	MinLength = 32
)

var (
	ErrMissing = errors.New(EnvVar + " is not set")
	ErrWeak    = fmt.Errorf("%s must be at least %d bytes", EnvVar, MinLength)
)

// Validate rejects a missing or short token.
func Validate(token string) error {
	if token == "" {
		return ErrMissing
	}
	if len(token) < MinLength {
		return ErrWeak
	}
	return nil
}

// FromEnv reads and validates the token. The gateway refuses to start
// without one, so it can never forward requests the services would reject.
func FromEnv() (string, error) {
	token := os.Getenv(EnvVar)
	if err := Validate(token); err != nil {
		return "", err
	}
	return token, nil
}
