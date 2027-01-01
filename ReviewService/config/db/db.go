package config

import (
	env "ReviewService/config/env"
	"database/sql"
	"fmt"
	"log/slog"

	"github.com/go-sql-driver/mysql"
)

// ApplyRequiredOptions sets the driver options the repositories rely on.
//
// ClientFoundRows makes RowsAffected count matched rows, not changed rows.
// Without it, an UPDATE that writes the values a row already has reports 0,
// and the repository would treat an unchanged edit as "review not found".
func ApplyRequiredOptions(cfg *mysql.Config) {
	cfg.ClientFoundRows = true
}

func SetupDB() (*sql.DB, error) {

	cfg := mysql.NewConfig()

	cfg.User = env.GetString("DB_USER", "root")
	cfg.Passwd = env.GetString("DB_PASSWORD", "Maclocal12345")
	cfg.Net = env.GetString("DB_NET", "tcp")
	cfg.Addr = env.GetString("DB_ADDR", "127.0.0.1:3306")
	cfg.DBName = env.GetString("DBName", "airbnb_reviews")
	ApplyRequiredOptions(cfg)

	tlsMode, err := TLSModeFromEnv()
	if err != nil {
		return nil, fmt.Errorf("configure database TLS: %w", err)
	}
	cfg.TLSConfig = tlsMode

	// The DSN contains the password, so log only the parts that are safe to show
	slog.Info("connecting to database", "user", cfg.User, "addr", cfg.Addr, "db", cfg.DBName, "tls", tlsMode)

	db, err := sql.Open("mysql", cfg.FormatDSN())

	if err != nil {
		slog.Error("Error connecting to database", "err", err)
		return nil, err
	}

	slog.Debug("Trying to connect to database...")
	pingErr := db.Ping()
	if pingErr != nil {
		slog.Error("Error pinging database", "err", pingErr)
		return nil, pingErr
	}
	slog.Debug("Connected to database successfully", "value", cfg.DBName)

	return db, nil
}
