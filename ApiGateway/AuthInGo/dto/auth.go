package dto

import (
	"fmt"
	"log/slog"
)

// Marshalling with validator
// Generally we define struct property first capital letter so that it is publically abailable
// and can access inside any package
// But when we send the jsone we write it in small like {"email":"user@example.com"}
// so simply we can tell our decoder whenever anyone send data like ({"email","password"}) then
// you have to map with sturct property like Email, Password etc.
// and this is done using the concept of json Marshalling.
type LoginUserRequestDto struct {
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required,min=8"`
}

type CreateUserRequestDto struct {
	Username string `json:"username" validate:"required,min=3,max=20"`
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required,min=8"`
}

// String and GoString hide the password, so printing a request with fmt or a
// logger can never write it to the logs.
func (p LoginUserRequestDto) String() string {
	return fmt.Sprintf("{Email:%s Password:%s}", p.Email, redacted)
}

func (p LoginUserRequestDto) GoString() string { return p.String() }

func (p CreateUserRequestDto) String() string {
	return fmt.Sprintf("{Username:%s Email:%s Password:%s}", p.Username, p.Email, redacted)
}

func (p CreateUserRequestDto) GoString() string { return p.String() }

// LogValue keeps the password out of structured logs too: slog's JSON handler
// would otherwise marshal the struct, password field included.
func (p LoginUserRequestDto) LogValue() slog.Value {
	return slog.GroupValue(slog.String("email", p.Email), slog.String("password", redacted))
}

func (p CreateUserRequestDto) LogValue() slog.Value {
	return slog.GroupValue(slog.String("username", p.Username), slog.String("email", p.Email), slog.String("password", redacted))
}

const redacted = "[REDACTED]"
