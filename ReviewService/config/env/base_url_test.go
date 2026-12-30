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
	t.Setenv(testKey, "http://hotel-service:3001/api/v1/")
	got, err := GetBaseURL(testKey, "http://localhost:3001/api/v1")
	if err != nil || got != "http://hotel-service:3001/api/v1" {
		t.Fatalf("got %q, %v", got, err)
	}
}

func TestGetBaseURLRejectsBadValues(t *testing.T) {
	cases := map[string]string{
		"no scheme":    "hotel-service:3001",
		"wrong scheme": "ftp://hotel-service",
		"no host":      "http://",
		"userinfo":     "http://someone@hotel-service",
		"query":        "http://hotel-service?x=1",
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
