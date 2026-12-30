package config

import (
	env "ReviewService/config/env"
	"fmt"
)

// TLSModeEnv selects how the connection to MySQL is encrypted:
//   - "false" (default): no TLS, for a local MySQL
//   - "skip-verify": TLS without checking the server certificate, for a MySQL
//     on a private network that uses its auto-generated self-signed certificate
//   - "true": TLS with the certificate checked against the system CAs
//
// MySQL 8.4 signs users in with caching_sha2_password, which needs either TLS
// or an insecure key exchange the first time a user connects; TLS is the safe one.
const TLSModeEnv = "DB_TLS"

// TLSModeFromEnv reads DB_TLS and rejects values the driver would misread.
func TLSModeFromEnv() (string, error) {
	mode := env.GetString(TLSModeEnv, "false")
	if mode == "" {
		mode = "false"
	}
	switch mode {
	case "false", "skip-verify", "true":
		return mode, nil
	default:
		return "", fmt.Errorf("%s must be false, skip-verify or true, got %q", TLSModeEnv, mode)
	}
}
