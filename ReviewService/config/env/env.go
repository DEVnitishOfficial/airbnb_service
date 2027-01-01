package config

import (
	"log/slog"
	"os"
	"strconv"

	"github.com/joho/godotenv"
)

func Load() {

	err := godotenv.Load()
	if err != nil {
		// Log the error if the .env file is not found or cannot be loaded
		slog.Debug("Error loading .env file")
	}
}

func GetString(key string, fallback string) string {
	value, ok := os.LookupEnv(key)

	if !ok {
		return fallback
	}

	return value

}

func GetInt(key string, fallback int) int {
	value, ok := os.LookupEnv(key)

	if !ok {
		return fallback
	}

	intValue, err := strconv.Atoi(value)

	if err != nil {
		slog.Warn("env value is not an integer; using the default", "key", key, "err", err)
		return fallback
	}

	return intValue

}

func GetBool(key string, fallback bool) bool {
	value, ok := os.LookupEnv(key)

	if !ok {
		return fallback
	}

	boolValue, err := strconv.ParseBool(value)

	if err != nil {
		slog.Warn("env value is not a boolean; using the default", "key", key, "err", err)
		return fallback
	}

	return boolValue
}
