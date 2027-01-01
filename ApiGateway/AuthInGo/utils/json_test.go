package utils

import (
	"errors"
	"io"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

// captureStdout runs fn and returns everything it printed.
func captureStdout(t *testing.T, fn func()) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	orig := os.Stdout
	os.Stdout = w
	defer func() { os.Stdout = orig }()

	fn()

	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	out, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func TestReadJSONBodyDoesNotLogTheBody(t *testing.T) {
	const secret = "hunter2-plaintext"
	req := httptest.NewRequest("POST", "/login",
		strings.NewReader(`{"email":"a@example.com","password":"`+secret+`"}`))

	var got struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	var err error
	out := captureStdout(t, func() { err = ReadJSONBody(req, &got) })

	if err != nil {
		t.Fatalf("ReadJSONBody: %v", err)
	}
	if got.Email != "a@example.com" || got.Password != secret {
		t.Errorf("decoded %+v", got)
	}
	if strings.Contains(out, secret) {
		t.Errorf("the password reached stdout: %q", out)
	}
}

func TestReadJSONBodyRejectsUnknownFields(t *testing.T) {
	req := httptest.NewRequest("POST", "/login", strings.NewReader(`{"email":"a@example.com","role":"admin"}`))
	var got struct {
		Email string `json:"email"`
	}
	if err := ReadJSONBody(req, &got); err == nil {
		t.Error("expected an error for an unknown field")
	}
}

func TestErrorEnvelope(t *testing.T) {
	rec := httptest.NewRecorder()
	_ = WriteJSONErrorResponse(rec, 409, "Email taken", errors.New("an account with this email already exists"))
	want := `{"success":false,"message":"Email taken","error":{"code":"CONFLICT","details":"an account with this email already exists"}}`
	if got := strings.TrimSpace(rec.Body.String()); got != want {
		t.Fatalf("body = %s\nwant   %s", got, want)
	}
}

func TestServerErrorsDoNotLeakDetails(t *testing.T) {
	rec := httptest.NewRecorder()
	_ = WriteJSONErrorResponse(rec, 500, "internal error", errors.New("dial tcp 10.0.0.5:3306: refused"))
	if body := rec.Body.String(); strings.Contains(body, "10.0.0.5") || !strings.Contains(body, `"code":"INTERNAL_ERROR"`) {
		t.Fatalf("body = %s", body)
	}
}

func TestSuccessEnvelope(t *testing.T) {
	rec := httptest.NewRecorder()
	_ = WriteJSONSuccessResponse(rec, 200, "ok", map[string]int{"id": 1})
	want := `{"success":true,"message":"ok","data":{"id":1}}`
	if got := strings.TrimSpace(rec.Body.String()); got != want {
		t.Fatalf("body = %s\nwant   %s", got, want)
	}
}
