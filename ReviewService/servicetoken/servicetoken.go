// Package servicetoken holds the shared secret that proves a request to this
// service came from inside the system (the gateway or another service), not
// from a client that reached its port directly.
package servicetoken

import (
	"errors"
	"fmt"
	"os"
)

const (
	// Header carries the token on requests from the gateway and other services.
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

// FromEnv reads and validates the token. The service refuses to start
// without one rather than run with its routes unprotected.
func FromEnv() (string, error) {
	token := os.Getenv(EnvVar)
	if err := Validate(token); err != nil {
		return "", err
	}
	return token, nil
}
