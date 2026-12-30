package config

import "testing"

func TestTLSModeFromEnv(t *testing.T) {
	for value, want := range map[string]string{"": "false", "false": "false", "skip-verify": "skip-verify", "true": "true"} {
		t.Setenv(TLSModeEnv, value)
		got, err := TLSModeFromEnv()
		if err != nil || got != want {
			t.Errorf("%s=%q: got %q, %v; want %q", TLSModeEnv, value, got, err, want)
		}
	}
	for _, value := range []string{"yes", "preferred", "custom-name"} {
		t.Setenv(TLSModeEnv, value)
		if _, err := TLSModeFromEnv(); err == nil {
			t.Errorf("%s=%q was accepted", TLSModeEnv, value)
		}
	}
}
