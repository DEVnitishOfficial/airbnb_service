package models

import (
	"encoding/json"
	"strings"
	"testing"
)

// Hotel reviews are listed to anyone signed in: the reviewer's email stays out.
func TestReviewWithUserHidesTheEmail(t *testing.T) {
	body, err := json.Marshal(ReviewWithUser{UserId: 7, Username: "alice", Email: "alice@example.com", Rating: 5})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), "alice@example.com") {
		t.Fatalf("JSON leaks the email: %s", body)
	}
	if !strings.Contains(string(body), `"username":"alice"`) {
		t.Fatalf("JSON lost the username: %s", body)
	}
}
