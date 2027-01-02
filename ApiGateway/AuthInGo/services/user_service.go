package service

import (
	db "AuthInGo/db/repositories"
	"AuthInGo/dto"
	"AuthInGo/models"
	"AuthInGo/utils"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"strconv"

	"golang.org/x/crypto/bcrypt"
)

// ErrInvalidCredentials is returned for an unknown email and for a wrong
// password alike, so a failed login does not reveal which emails have accounts.
var ErrInvalidCredentials = errors.New("invalid email or password")

// ErrEmailTaken means the email already has an account.
var ErrEmailTaken = db.ErrEmailTaken

// ErrPasswordTooLong means the password is over bcrypt's 72-byte limit. The
// limit is bytes, not characters: 40 accented letters are already 80 bytes.
var ErrPasswordTooLong = bcrypt.ErrPasswordTooLong

// A bcrypt hash of a random value, compared against when the email is unknown,
// so that answer takes as long as a wrong password and timing gives nothing away.
var dummyHash = func() string {
	h, err := utils.HashedPassword("not the password of any account")
	if err != nil {
		panic(fmt.Sprintf("hash dummy password: %v", err))
	}
	return h
}()

// WelcomeMailer emails a new user; *notify.Client implements it. It must not
// block: signup has already succeeded.
type WelcomeMailer interface {
	SendWelcome(email, name string)
}

// TokenIssuer signs an access token for a user who has just signed in.
type TokenIssuer interface {
	Issue(userID int64, email string) (string, error)
}

// interface for user service
type UserService interface {
	GetAllUserService() ([]*models.User, error)
	GetUserById(id string) (*models.User, error)
	CreateUser(payload *dto.CreateUserRequestDto) (*models.User, error)
	LoginUser(payload *dto.LoginUserRequestDto) (string, error)
	GetBulkUserInfoByIdsService(ids []int64) (map[int64]*models.User, error)
}

// The UserServiceImpl struct has a field named userRepository.
//
//	This field can hold any object that satisfies the db.UserRepository interface
type UserServiceImpl struct {
	userRepository db.UserRepository // dependency injection of UserRepository
	tokens         TokenIssuer
	mailer         WelcomeMailer // nil sends no welcome mail
}

// constructor for UserService
func NewUserService(_userRepository db.UserRepository, tokens TokenIssuer, mailer WelcomeMailer) UserService {
	return &UserServiceImpl{
		userRepository: _userRepository,
		tokens:         tokens,
		mailer:         mailer,
	}
}

// service layer of getAll user

func (u *UserServiceImpl) GetAllUserService() ([]*models.User, error) {
	slog.Debug("Fetching all users from service layer")
	user, err := u.userRepository.GetAll()
	if err != nil {
		slog.Error("Got error while fetching user from service layer", "err", err)
		return nil, err
	}
	return user, nil
}

// GetUserById is a method that fetches a user by ID using the userRepository
func (u *UserServiceImpl) GetUserById(id string) (*models.User, error) {
	slog.Debug("Fetching user in UserService")
	user, err := u.userRepository.GetById(id)
	if err != nil {
		slog.Error("Got error while fetching user from service layer", "err", err)
		return nil, err
	}
	return user, nil
}

func (u *UserServiceImpl) CreateUser(payload *dto.CreateUserRequestDto) (*models.User, error) {
	slog.Debug("Creating user from userService")

	// hashing password using utils.HashPassword
	hashedPassword, err := utils.HashedPassword(payload.Password)

	if err != nil {
		slog.Debug("Unable to hash password")
		return nil, err
	}

	// call repository layer to create the user
	createdUser, err := u.userRepository.Create(payload.Username, payload.Email, hashedPassword)
	if err != nil {
		slog.Error("Error while creating user", "err", err)
		return nil, err
	}

	if u.mailer != nil {
		u.mailer.SendWelcome(createdUser.Email, createdUser.Username)
	}
	return createdUser, nil
}

func (u *UserServiceImpl) LoginUser(payload *dto.LoginUserRequestDto) (string, error) {
	email := payload.Email
	password := payload.Password
	// step:1 Make a repository call to get the user by email
	slog.Debug("Getting user by email")
	user, err := u.userRepository.GetByEmail(email)

	// step:2 an unknown email gets the same answer, after the same bcrypt work,
	// as a wrong password
	if errors.Is(err, sql.ErrNoRows) {
		utils.CheckPasswordHash(password, dummyHash)
		return "", ErrInvalidCredentials
	}
	if err != nil {
		return "", fmt.Errorf("load user for login: %w", err)
	}

	// step:3 if user exist, check password using utils.checkPasswordHash
	if !utils.CheckPasswordHash(password, user.Password) {
		return "", ErrInvalidCredentials
	}

	// step:4 if password matches, print a JWT token else return error saying password not match

	tokenString, err := u.tokens.Issue(user.ID, user.Email)
	if err != nil {
		slog.Error("Got error while generating token", "err", err)
		return "", err
	}

	return tokenString, nil

}

func (u *UserServiceImpl) GetBulkUserInfoByIdsService(ids []int64) (map[int64]*models.User, error) {
	slog.Debug("Fetching bulk user info by IDs in UserService")

	users := make(map[int64]*models.User)
	for _, id := range ids {
		user, err := u.userRepository.GetById(strconv.FormatInt(id, 10))
		if err != nil {
			slog.Error("Error fetching user by ID", "err", err)
			return nil, err
		}
		users[id] = user
	}
	return users, nil
}
