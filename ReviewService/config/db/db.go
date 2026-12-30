package config

import (
	env "ReviewService/config/env"
	"database/sql"
	"fmt"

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
	fmt.Printf("Connecting to database: user=%s addr=%s db=%s tls=%s\n", cfg.User, cfg.Addr, cfg.DBName, tlsMode)

	db, err := sql.Open("mysql", cfg.FormatDSN())

	if err != nil {
		fmt.Println("Error connecting to database:", err)
		return nil, err
	}

	fmt.Println(("Trying to connect to database..."))
	pingErr := db.Ping()
	if pingErr != nil {
		fmt.Println("Error pinging database:", pingErr)
		return nil, pingErr
	}
	fmt.Println("Connected to database successfully:", cfg.DBName)

	return db, nil
}
