package service

import (
	db "AuthInGo/db/repositories"
	"AuthInGo/dto"
	"AuthInGo/models"
	"AuthInGo/utils"
	"database/sql"
	"errors"
	"testing"
)

type fakeUsers struct {
	db.UserRepository // only GetByEmail and Create are used
	user              *models.User
	err               error
}

func (f *fakeUsers) GetByEmail(string) (*models.User, error) { return f.user, f.err }

func (f *fakeUsers) Create(string, string, string) (*models.User, error) { return nil, f.err }

type fakeTokens struct{}

func (fakeTokens) Issue(int64, string) (string, error) { return "token", nil }

func TestLoginGivesTheSameErrorForUnknownEmailAndWrongPassword(t *testing.T) {
	hash, err := utils.HashedPassword("right")
	if err != nil {
		t.Fatal(err)
	}
	known := &models.User{ID: 1, Email: "a@x.com", Password: hash}

	cases := map[string]*fakeUsers{
		"unknown email":  {err: sql.ErrNoRows},
		"wrong password": {user: known},
	}
	for name, repo := range cases {
		_, err := NewUserService(repo, fakeTokens{}).LoginUser(&dto.LoginUserRequestDto{Email: "a@x.com", Password: "wrong"})
		if !errors.Is(err, ErrInvalidCredentials) {
			t.Errorf("%s: err = %v, want ErrInvalidCredentials", name, err)
		}
	}

	token, err := NewUserService(&fakeUsers{user: known}, fakeTokens{}).LoginUser(&dto.LoginUserRequestDto{Email: "a@x.com", Password: "right"})
	if err != nil || token != "token" {
		t.Fatalf("right password: token %q, err %v", token, err)
	}
}

func TestLoginDatabaseFailureIsNotReportedAsBadCredentials(t *testing.T) {
	down := errors.New("connection refused")
	_, err := NewUserService(&fakeUsers{err: down}, fakeTokens{}).LoginUser(&dto.LoginUserRequestDto{Email: "a@x.com", Password: "x"})
	if errors.Is(err, ErrInvalidCredentials) || !errors.Is(err, down) {
		t.Fatalf("err = %v, want the database error, not ErrInvalidCredentials", err)
	}
}
