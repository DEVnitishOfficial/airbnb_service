package config

import (
	env "AuthInGo/config/env"
	"database/sql"
	"fmt"
	"log/slog"
	"time"

	"github.com/go-sql-driver/mysql"
)

// PoolSettings bounds the connection pool. Without a limit, database/sql
// opens as many connections as there are concurrent queries, so one traffic
// spike can use up MySQL max_connections (151 by default) for every client.
type PoolSettings struct {
	MaxOpenConns    int
	MaxIdleConns    int
	ConnMaxLifetime time.Duration
}

// PoolSettingsFromEnv reads DB_MAX_OPEN_CONNS, DB_MAX_IDLE_CONNS and
// DB_CONN_MAX_LIFETIME (a Go duration). Defaults: 25, 25, 5m. Invalid values
// fall back to the defaults, and idle connections never exceed open ones.
func PoolSettingsFromEnv() PoolSettings {
	maxOpen := env.GetInt("DB_MAX_OPEN_CONNS", 25)
	if maxOpen <= 0 {
		maxOpen = 25
	}
	maxIdle := env.GetInt("DB_MAX_IDLE_CONNS", maxOpen)
	if maxIdle < 0 || maxIdle > maxOpen {
		maxIdle = maxOpen
	}
	lifetime, err := time.ParseDuration(env.GetString("DB_CONN_MAX_LIFETIME", "5m"))
	if err != nil || lifetime <= 0 {
		lifetime = 5 * time.Minute
	}
	return PoolSettings{MaxOpenConns: maxOpen, MaxIdleConns: maxIdle, ConnMaxLifetime: lifetime}
}

// SetupDB opens the single connection pool for the app. Call it once at
// startup and share the *sql.DB; never call it per request.
func SetupDB() (*sql.DB, error) {
	cfg := mysql.NewConfig()
	cfg.User = env.GetString("DB_USER", "root")
	cfg.Passwd = env.GetString("DB_PASSWORD", "root")
	cfg.Net = env.GetString("DB_NET", "tcp")
	cfg.Addr = env.GetString("DB_ADDR", "localhost:3306")
	cfg.DBName = env.GetString("DBName", "test_db")

	tlsMode, err := TLSModeFromEnv()
	if err != nil {
		return nil, fmt.Errorf("configure database TLS: %w", err)
	}
	cfg.TLSConfig = tlsMode

	// The DSN contains the password, so log only the parts that are safe to show
	slog.Info("connecting to database", "user", cfg.User, "addr", cfg.Addr, "db", cfg.DBName, "tls", tlsMode)

	// here FormatDSN() is used to format the DSN (Data Source Name) string
	// which is used to connect to the database.
	db, err := sql.Open("mysql", cfg.FormatDSN())

	if err != nil {
		slog.Error("Error connecting to the database", "err", err)
		return nil, err
	}
	pool := PoolSettingsFromEnv()
	db.SetMaxOpenConns(pool.MaxOpenConns)
	db.SetMaxIdleConns(pool.MaxIdleConns)
	// Recycle connections before MySQL or a proxy drops them as idle.
	db.SetConnMaxLifetime(pool.ConnMaxLifetime)

	slog.Debug("Trying to ping the database...")
	pingErr := db.Ping()
	if pingErr != nil {
		slog.Error("Error pinging the database", "err", pingErr)
		_ = db.Close()
		return nil, pingErr
	}
	slog.Debug("Successfully connected to the database!", "value", cfg.DBName)

	return db, nil
}
