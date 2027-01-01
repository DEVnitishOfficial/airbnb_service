package dto

import (
	"bytes"
	"fmt"
	"log/slog"
	"strings"
	"testing"
)

func TestAuthRequestsHidePassword(t *testing.T) {
	const secret = "hunter2-plaintext"
	login := LoginUserRequestDto{Email: "a@example.com", Password: secret}
	create := CreateUserRequestDto{Username: "alice", Email: "a@example.com", Password: secret}

	for _, v := range []any{login, &login, create, &create} {
		for _, verb := range []string{"%v", "%+v", "%#v", "%s"} {
			out := fmt.Sprintf(verb, v)
			if strings.Contains(out, secret) {
				t.Errorf("%s of %T leaks the password: %s", verb, v, out)
			}
			if !strings.Contains(out, "a@example.com") {
				t.Errorf("%s of %T lost the email: %s", verb, v, out)
			}
		}
		if out := fmt.Sprintln(v); strings.Contains(out, secret) {
			t.Errorf("Println of %T leaks the password: %s", v, out)
		}
	}
}

func TestAuthRequestsHidePasswordInJSONLogs(t *testing.T) {
	const secret = "hunter2-plaintext"
	var buf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&buf, nil))
	logger.Info("signin", "value", LoginUserRequestDto{Email: "a@example.com", Password: secret})
	logger.Info("signup", "value", CreateUserRequestDto{Username: "alice", Email: "a@example.com", Password: secret})
	if strings.Contains(buf.String(), secret) {
		t.Fatalf("a JSON log line leaks the password: %s", buf.String())
	}
	if !strings.Contains(buf.String(), "a@example.com") {
		t.Fatalf("the email was lost: %s", buf.String())
	}
}
