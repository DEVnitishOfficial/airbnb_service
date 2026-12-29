package servicetoken

import (
	"errors"
	"strings"
	"testing"
)

func TestValidate(t *testing.T) {
	cases := []struct {
		name  string
		token string
		want  error
	}{
		{"missing", "", ErrMissing},
		{"one byte short", strings.Repeat("a", MinLength-1), ErrWeak},
		{"exactly the minimum", strings.Repeat("a", MinLength), nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if err := Validate(tc.token); !errors.Is(err, tc.want) {
				t.Fatalf("Validate() = %v, want %v", err, tc.want)
			}
		})
	}
}

func TestFromEnv(t *testing.T) {
	t.Setenv(EnvVar, "")
	if _, err := FromEnv(); !errors.Is(err, ErrMissing) {
		t.Fatalf("FromEnv() with no token = %v, want ErrMissing", err)
	}

	want := strings.Repeat("s", MinLength)
	t.Setenv(EnvVar, want)
	got, err := FromEnv()
	if err != nil || got != want {
		t.Fatalf("FromEnv() = %q, %v; want the token and no error", got, err)
	}
}
