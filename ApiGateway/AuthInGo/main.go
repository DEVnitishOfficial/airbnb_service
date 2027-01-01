package main

import (
	"AuthInGo/app"
	dbConfig "AuthInGo/config/db"
	config "AuthInGo/config/env"
	repo "AuthInGo/db/repositories"
	"AuthInGo/logging"
	"context"
	"fmt"
	"log"
	"os"
	"time"
)

func main() {
	config.Load()   // Load environment variables from .env file
	logging.Setup() // JSON logs; after Load, so a LOG_LEVEL in .env counts

	// creating a config object
	cfg := app.NewConfig(":3000") // default port; PORT in .env overrides it

	// Docker's healthcheck: the runtime image has no shell or curl
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		if err := app.ProbeReady(cfg.Addr); err != nil {
			log.Fatal(err)
		}
		return
	}

	// Makes the first admin: docker compose exec gateway /gateway promote-admin you@example.com
	if len(os.Args) > 1 && os.Args[1] == "promote-admin" {
		if len(os.Args) != 3 {
			log.Fatal("usage: gateway promote-admin <email>")
		}
		if err := promoteAdmin(os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}

	// created an object of Application struct
	app := app.NewApplication(cfg)

	// Exit non-zero on a startup error (bad config, no database) so the
	// failure is visible to the shell, Docker or the process manager.
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

func promoteAdmin(email string) error {
	db, err := dbConfig.SetupDB()
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	promoted, err := repo.PromoteToAdmin(ctx, db, email)
	if err != nil {
		return err
	}
	if promoted {
		fmt.Println("admin role granted")
	} else {
		fmt.Println("already an admin")
	}
	return nil
}
