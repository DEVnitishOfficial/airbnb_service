package utils

import (
	"log/slog"

	"golang.org/x/crypto/bcrypt"
)

func HashedPassword(plainPassword string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(plainPassword), bcrypt.DefaultCost)

	if err != nil {
		slog.Error("Error in hashing password", "err", err)
		return "", err
	}
	return string(hash), nil
}

func CheckPasswordHash(plainPassword string, hashedPassword string) bool {
	err := bcrypt.CompareHashAndPassword([]byte(hashedPassword), []byte(plainPassword))
	if err != nil {
		slog.Error("Error in comparing password", "err", err)
		return false
	}
	return true
}
