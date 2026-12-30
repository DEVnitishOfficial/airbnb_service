package dto

import "fmt"

// Marshalling with validator
// Generally we define struct property first capital letter so that it is publically abailable
// and can access inside any package
// But when we send the jsone we write it in small like {"email":"nkum@62@gmail.com"}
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

const redacted = "[REDACTED]"
