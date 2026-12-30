package models

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestUserHidesPasswordHash(t *testing.T) {
	const hash = "$2a$10$abcdefghijklmnopqrstuv"
	u := User{ID: 7, Username: "alice", Email: "a@example.com", Password: hash}

	for _, v := range []any{u, &u} {
		for _, verb := range []string{"%v", "%+v", "%#v", "%s"} {
			if out := fmt.Sprintf(verb, v); strings.Contains(out, hash) {
				t.Errorf("%s of %T leaks the hash: %s", verb, v, out)
			}
		}
	}

	body, err := json.Marshal(u)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), hash) {
		t.Errorf("JSON leaks the hash: %s", body)
	}
	if !strings.Contains(string(body), `"Username":"alice"`) {
		t.Errorf("String() must not change the JSON shape: %s", body)
	}
}
