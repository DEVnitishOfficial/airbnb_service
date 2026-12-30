package config

import (
	"strings"
	"testing"
)

const testKey = "SOME_SERVICE_URL"

func TestGetBaseURLFallsBackWhenUnsetOrEmpty(t *testing.T) {
	t.Setenv(testKey, "")
	got, err := GetBaseURL(testKey, "http://localhost:3001/api/v1")
	if err != nil || got != "http://localhost:3001/api/v1" {
		t.Fatalf("got %q, %v", got, err)
	}
}

func TestGetBaseURLReadsAndTrimsTheValue(t *testing.T) {
	t.Setenv(testKey, "https://hotel-service:3001/api/v1/")
	got, err := GetBaseURL(testKey, "http://localhost:3001/api/v1")
	if err != nil || got != "https://hotel-service:3001/api/v1" {
		t.Fatalf("got %q, %v", got, err)
	}
}

func TestGetBaseURLAllowsPlaintextToThisMachine(t *testing.T) {
	t.Setenv(AllowPlaintextEnv, "")
	for _, value := range []string{"http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"} {
		t.Setenv(testKey, value)
		if _, err := GetBaseURL(testKey, "http://localhost:3000"); err != nil {
			t.Fatalf("%q: unexpected error: %v", value, err)
		}
	}
}

func TestGetBaseURLNeedsAnOptInForPlaintextToARemoteHost(t *testing.T) {
	t.Setenv(testKey, "http://gateway:3000")

	t.Setenv(AllowPlaintextEnv, "")
	_, err := GetBaseURL(testKey, "http://localhost:3000")
	if err == nil || !strings.Contains(err.Error(), AllowPlaintextEnv) {
		t.Fatalf("http:// to a remote host was accepted without %s (err: %v)", AllowPlaintextEnv, err)
	}

	t.Setenv(AllowPlaintextEnv, "true")
	got, err := GetBaseURL(testKey, "http://localhost:3000")
	if err != nil || got != "http://gateway:3000" {
		t.Fatalf("with %s=true: got %q, %v", AllowPlaintextEnv, got, err)
	}

	t.Setenv(AllowPlaintextEnv, "yes please")
	if _, err := GetBaseURL(testKey, "http://localhost:3000"); err == nil {
		t.Fatal("a non-boolean opt-in was accepted")
	}
}

func TestGetBaseURLRejectsBadValues(t *testing.T) {
	t.Setenv(AllowPlaintextEnv, "")
	cases := map[string]string{
		"no scheme":    "hotel-service:3001",
		"wrong scheme": "ftp://hotel-service",
		"no host":      "http://",
		"userinfo":     "https://someone@hotel-service",
		"query":        "https://hotel-service?x=1",
		"unparseable":  "http://[::1",
	}
	for name, value := range cases {
		t.Run(name, func(t *testing.T) {
			t.Setenv(testKey, value)
			_, err := GetBaseURL(testKey, "http://localhost:3001")
			if err == nil {
				t.Fatalf("%q was accepted", value)
			}
			if !strings.Contains(err.Error(), testKey) {
				t.Fatalf("error %q does not name %s", err, testKey)
			}
		})
	}
}
