package main

import (
	"ReviewService/app"
	config "ReviewService/config/env"
	"ReviewService/logging"
	"log"
	"os"

	_ "github.com/go-sql-driver/mysql"
)

func main() {
	config.Load()
	logging.Setup() // JSON logs; after Load, so a LOG_LEVEL in .env counts
	cfg := app.NewConfig()

	// Docker's healthcheck: the runtime image has no shell or curl
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		if err := app.ProbeReady(cfg.Addr); err != nil {
			log.Fatal(err)
		}
		return
	}
	application := app.NewApplication(cfg)

	// A startup failure (bad config, no database) must exit non-zero, not silently
	if err := application.Run(); err != nil {
		log.Fatal(err)
	}
}
