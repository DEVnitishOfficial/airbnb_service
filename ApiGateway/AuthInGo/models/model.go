package models

import "fmt"

type User struct {
	ID        int64
	Username  string
	Email     string
	Password  string `json:"-"` // never serialized into a response
	CreatedAt string
	UpdatedAt string
}

// String and GoString hide the password hash: json:"-" keeps it out of
// responses, but fmt ignores struct tags and would print it.
func (u User) String() string {
	return fmt.Sprintf("{ID:%d Username:%s Email:%s Password:[REDACTED] CreatedAt:%s UpdatedAt:%s}",
		u.ID, u.Username, u.Email, u.CreatedAt, u.UpdatedAt)
}

func (u User) GoString() string { return u.String() }
