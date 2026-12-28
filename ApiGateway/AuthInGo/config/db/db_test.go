package config

import (
	"os"
	"testing"
	"time"
)

func TestPoolSettingsFromEnv(t *testing.T) {
	cases := []struct {
		name                       string
		maxOpen, maxIdle, lifetime string
		want                       PoolSettings
	}{
		{"defaults", "", "", "", PoolSettings{25, 25, 5 * time.Minute}},
		{"custom", "10", "5", "1m", PoolSettings{10, 5, time.Minute}},
		{"idle capped at open", "10", "50", "", PoolSettings{10, 10, 5 * time.Minute}},
		{"idle follows open when unset", "8", "", "", PoolSettings{8, 8, 5 * time.Minute}},
		{"invalid values fall back", "zero", "-1", "forever", PoolSettings{25, 25, 5 * time.Minute}},
		{"non-positive open falls back", "0", "", "-5m", PoolSettings{25, 25, 5 * time.Minute}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			setOrUnset(t, "DB_MAX_OPEN_CONNS", tc.maxOpen)
			setOrUnset(t, "DB_MAX_IDLE_CONNS", tc.maxIdle)
			setOrUnset(t, "DB_CONN_MAX_LIFETIME", tc.lifetime)
			if got := PoolSettingsFromEnv(); got != tc.want {
				t.Fatalf("got %+v, want %+v", got, tc.want)
			}
		})
	}
}

// setOrUnset sets key for this test, or makes sure it is unset when value is
// empty. t.Setenv restores the original value when the test ends.
func setOrUnset(t *testing.T, key, value string) {
	t.Helper()
	t.Setenv(key, value)
	if value == "" {
		if err := os.Unsetenv(key); err != nil {
			t.Fatal(err)
		}
	}
}
